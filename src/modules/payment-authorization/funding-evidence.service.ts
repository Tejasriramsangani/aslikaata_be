import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { Model, type ClientSession } from 'mongoose';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { FundReservation, type FundReservationDocument } from '../fund-authorization/schemas/fund-authorization.schema.js';
import {
  FundingEvidence,
  type FundingEvidenceDocument,
  FundingPolicy,
  type FundingPolicyDocument,
  type FundingCapabilityMode,
} from './funding-evidence.schema.js';

export interface UpsertFundingPolicyInput {
  fundingConnectivityProviderId: string;
  payoutProviderId: string;
  providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  fundingSourceId: string;
  merchantContext: string;
  capabilityMode: FundingCapabilityMode;
  supportsExternalReservation: boolean;
  maxEvidenceAgeMs: number;
  maxSinglePayoutPaise?: number | null;
  maxTotalCommittedPaise?: number | null;
}

export interface RecordFundingObservationInput {
  fundingConnectivityProviderId: string;
  payoutProviderId: string;
  providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  fundingSourceId: string;
  merchantContext: string;
  currency: 'INR';
  reportedAvailableBalancePaise: number;
  observedAt: Date;
  providerResponseReference?: string | null;
  externalReservationReference?: string | null;
  correlationMetadata?: Record<string, string>;
}

export interface ValidateFundingDispatchInput {
  payoutProviderId: string;
  providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  fundingSourceId: string;
  merchantContext: string;
  currency: 'INR';
  requiredAmountPaise: number;
  instructionId: string;
}

@Injectable()
export class FundingEvidenceService {
  constructor(
    @InjectModel(FundingPolicy.name) private readonly policies: Model<FundingPolicyDocument>,
    @InjectModel(FundingEvidence.name) private readonly evidences: Model<FundingEvidenceDocument>,
    @InjectModel(FundReservation.name) private readonly reservations: Model<FundReservationDocument>,
  ) {}

  async createApprovedPolicy(actor: CurrentUserPayload, input: UpsertFundingPolicyInput): Promise<FundingPolicyDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required to manage funding policies.');
    }
    if (!input.fundingConnectivityProviderId?.trim() || !input.payoutProviderId?.trim() || !input.fundingSourceId?.trim()) {
      throw new BadRequestException('Funding connectivity provider, payout provider, and funding source are required.');
    }
    if (input.capabilityMode === 'EXTERNAL_RESERVATION' && !input.supportsExternalReservation) {
      throw new BadRequestException('EXTERNAL_RESERVATION mode requires supportsExternalReservation = true.');
    }
    const latest = await this.policies
      .findOne({
        fundingConnectivityProviderId: input.fundingConnectivityProviderId.trim(),
        payoutProviderId: input.payoutProviderId.trim(),
        providerEnvironment: input.providerEnvironment,
        fundingSourceId: input.fundingSourceId.trim(),
      })
      .sort({ policyVersion: -1 })
      .exec();
    const nextVersion = (latest?.policyVersion ?? 0) + 1;
    return this.policies.create({
      policyVersion: nextVersion,
      fundingConnectivityProviderId: input.fundingConnectivityProviderId.trim(),
      payoutProviderId: input.payoutProviderId.trim(),
      providerEnvironment: input.providerEnvironment,
      fundingSourceId: input.fundingSourceId.trim(),
      merchantContext: input.merchantContext.trim(),
      currency: 'INR',
      capabilityMode: input.capabilityMode,
      supportsExternalReservation: input.supportsExternalReservation,
      maxEvidenceAgeMs: input.maxEvidenceAgeMs,
      maxSinglePayoutPaise: input.maxSinglePayoutPaise ?? null,
      maxTotalCommittedPaise: input.maxTotalCommittedPaise ?? null,
      suspended: false,
      status: 'APPROVED',
      approvedBy: actor.userId,
      approvedAt: new Date(),
    });
  }

  async getActivePolicy(
    params: {
      fundingConnectivityProviderId?: string;
      payoutProviderId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      fundingSourceId: string;
      merchantContext: string;
    },
    session?: ClientSession,
  ): Promise<FundingPolicyDocument> {
    const query: Record<string, unknown> = {
      payoutProviderId: params.payoutProviderId,
      providerEnvironment: params.providerEnvironment,
      fundingSourceId: params.fundingSourceId,
      merchantContext: params.merchantContext,
      status: 'APPROVED',
      suspended: false,
    };
    if (params.fundingConnectivityProviderId) {
      query.fundingConnectivityProviderId = params.fundingConnectivityProviderId;
    }
    const policy = await this.policies.findOne(query).sort({ policyVersion: -1 }).session(session ?? null);
    if (!policy) {
      throw new ServiceUnavailableException('Approved funding policy is missing or suspended.');
    }
    return policy;
  }

  async recordObservation(input: RecordFundingObservationInput): Promise<FundingEvidenceDocument> {
    if (input.currency !== 'INR') {
      throw new ServiceUnavailableException('Unsupported funding currency.');
    }
    if (!Number.isSafeInteger(input.reportedAvailableBalancePaise) || input.reportedAvailableBalancePaise < 0) {
      throw new ServiceUnavailableException('Invalid funding balance reported by provider.');
    }
    if (!(input.observedAt instanceof Date) || !Number.isFinite(input.observedAt.getTime())) {
      throw new ServiceUnavailableException('Invalid funding observation timestamp.');
    }

    const policy = await this.getActivePolicy({
      fundingConnectivityProviderId: input.fundingConnectivityProviderId,
      payoutProviderId: input.payoutProviderId,
      providerEnvironment: input.providerEnvironment,
      fundingSourceId: input.fundingSourceId,
      merchantContext: input.merchantContext,
    });

    const retrievedAt = new Date();
    const validUntil = new Date(input.observedAt.getTime() + policy.maxEvidenceAgeMs);
    const evidenceId = `fev_${randomUUID()}`;
    const auditReference = `FUND_OBS:${randomUUID()}`;
    const externalReservationReference =
      policy.supportsExternalReservation && input.externalReservationReference?.trim()
        ? input.externalReservationReference.trim()
        : null;

    if (policy.capabilityMode === 'EXTERNAL_RESERVATION' && !externalReservationReference) {
      throw new ServiceUnavailableException('Required external funds reservation reference is missing.');
    }

    // Never persist raw provider payloads or full bank account numbers; hash sanitized fields.
    const evidenceFingerprint = createHash('sha256')
      .update(
        [
          evidenceId,
          input.fundingConnectivityProviderId,
          input.payoutProviderId,
          input.providerEnvironment,
          input.fundingSourceId,
          input.merchantContext,
          input.currency,
          String(input.reportedAvailableBalancePaise),
          input.observedAt.toISOString(),
          input.providerResponseReference || '',
          externalReservationReference || '',
        ].join('|'),
      )
      .digest('hex');

    return this.evidences.create({
      evidenceId,
      fundingConnectivityProviderId: input.fundingConnectivityProviderId,
      payoutProviderId: input.payoutProviderId,
      providerEnvironment: input.providerEnvironment,
      fundingSourceId: input.fundingSourceId,
      merchantContext: input.merchantContext,
      currency: input.currency,
      reportedAvailableBalancePaise: input.reportedAvailableBalancePaise,
      observedAt: input.observedAt,
      retrievedAt,
      validUntil,
      providerResponseReference: input.providerResponseReference?.trim() || null,
      evidenceFingerprint,
      correlationMetadata: input.correlationMetadata || {},
      fundingPolicyVersion: policy.policyVersion,
      capabilityMode: policy.capabilityMode,
      externalReservationReference,
      status: validUntil.getTime() > Date.now() ? 'VALID' : 'STALE',
      auditReference,
    });
  }

  async validateForDispatch(
    evidenceId: string,
    params: ValidateFundingDispatchInput,
    session: ClientSession,
  ): Promise<{
    evidenceId: string;
    fundingPolicyVersion: number;
    capabilityMode: FundingCapabilityMode;
    observedAt: Date;
    validUntil: Date;
    reportedAvailableBalancePaise: number;
  }> {
    if (!evidenceId?.trim()) {
      throw new ServiceUnavailableException('Durable funding evidence is required before payout dispatch.');
    }
    const evidence = await this.evidences.findOne({ evidenceId }).session(session);
    if (!evidence) {
      throw new ServiceUnavailableException('Funding evidence record was not found.');
    }
    if (evidence.providerEnvironment !== params.providerEnvironment) {
      throw new ConflictException('Funding evidence environment does not match payout execution environment.');
    }
    if (
      evidence.payoutProviderId !== params.payoutProviderId ||
      evidence.fundingSourceId !== params.fundingSourceId ||
      evidence.merchantContext !== params.merchantContext ||
      evidence.currency !== params.currency ||
      evidence.currency !== 'INR'
    ) {
      throw new ConflictException('Funding evidence does not match the payout provider, source, merchant, or currency.');
    }

    const policy = await this.getActivePolicy(
      {
        fundingConnectivityProviderId: evidence.fundingConnectivityProviderId,
        payoutProviderId: params.payoutProviderId,
        providerEnvironment: params.providerEnvironment,
        fundingSourceId: params.fundingSourceId,
        merchantContext: params.merchantContext,
      },
      session,
    );
    if (policy.policyVersion !== evidence.fundingPolicyVersion) {
      throw new ConflictException('Funding policy version changed since observation.');
    }

    const now = Date.now();
    if (evidence.status !== 'VALID' || evidence.validUntil.getTime() <= now || evidence.observedAt.getTime() > now + 30_000) {
      if (evidence.status === 'VALID' && evidence.validUntil.getTime() <= now) {
        await this.evidences.updateOne({ _id: evidence._id, status: 'VALID' }, { $set: { status: 'STALE' } }, { session });
      }
      throw new ServiceUnavailableException('Funding evidence is stale or invalid.');
    }

    if (policy.maxSinglePayoutPaise != null && params.requiredAmountPaise > policy.maxSinglePayoutPaise) {
      throw new ConflictException('Payout amount exceeds approved funding policy single-transaction limit.');
    }

    if (evidence.reportedAvailableBalancePaise < params.requiredAmountPaise) {
      throw new ServiceUnavailableException('Company payout funding is insufficient.');
    }

    if (policy.maxTotalCommittedPaise != null) {
      const committedRows = await this.reservations
        .find({ state: 'COMMITTED' })
        .select('committedPaise')
        .session(session)
        .lean()
        .exec();
      const totalCommittedPaise = committedRows.reduce((sum, r) => sum + (Number(r.committedPaise) || 0), 0);
      if (totalCommittedPaise > policy.maxTotalCommittedPaise) {
        throw new ServiceUnavailableException('Internal funding commitments exceed approved company funding limit.');
      }
    }

    if (policy.capabilityMode === 'EXTERNAL_RESERVATION' && !evidence.externalReservationReference) {
      throw new ServiceUnavailableException('External funds reservation evidence is required by policy.');
    }

    return {
      evidenceId: evidence.evidenceId,
      fundingPolicyVersion: policy.policyVersion,
      capabilityMode: policy.capabilityMode,
      observedAt: evidence.observedAt,
      validUntil: evidence.validUntil,
      reportedAvailableBalancePaise: evidence.reportedAvailableBalancePaise,
    };
  }

  async listLatestEvidence(actor: CurrentUserPayload, limit = 50) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Finance or Super Admin authorization is required.');
    }
    return this.evidences.find().sort({ observedAt: -1 }).limit(Math.min(100, limit)).lean().exec();
  }

  async listPolicies(actor: CurrentUserPayload) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Finance or Super Admin authorization is required.');
    }
    return this.policies.find().sort({ createdAt: -1 }).limit(100).lean().exec();
  }
}
