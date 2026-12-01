import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model, type ClientSession } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import {
  VerificationChargeAuthorization,
  type VerificationChargeAuthorizationDocument,
  type VerificationChargeStatus,
  VerificationEntitlementPolicy,
  type VerificationEntitlementPolicyDocument,
  type VerificationFeeArrangement,
  VerificationPolicyEvent,
  type VerificationPolicyEventDocument,
} from './verification-entitlement.schema.js';

export interface CreateVerificationEntitlementPolicyInput {
  providerId: string;
  providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  method: 'UPI' | 'BANK_TRANSFER';
  verificationMethod: string;
  merchantContext: string;
  entitled: boolean;
  capabilitySupported: boolean;
  chargeable: boolean;
  feeArrangement: VerificationFeeArrangement;
  maxApprovedChargePaise?: number | null;
  effectiveFrom: Date;
  effectiveUntil?: Date | null;
  maxPerCustomer24h?: number | null;
  maxPerBeneficiary?: number | null;
  maxPerProvider24h?: number | null;
}

export interface AuthorizeVerificationChargeInput {
  operationId: string;
  customerId: string;
  beneficiaryId: string;
  beneficiaryVersion: number;
  destinationFingerprint: string;
  providerId: string;
  providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  method: 'UPI' | 'BANK_TRANSFER';
  merchantContext: string;
  chargeApproval?: {
    approvalReference: string;
    maxApprovedChargePaise: number;
    authorizedBy: string;
    authorizedByRole: string;
    chargePolicyVersion?: number;
  };
}

@Injectable()
export class VerificationEntitlementService {
  constructor(
    @InjectModel(VerificationEntitlementPolicy.name)
    private readonly policies: Model<VerificationEntitlementPolicyDocument>,
    @InjectModel(VerificationChargeAuthorization.name)
    private readonly charges: Model<VerificationChargeAuthorizationDocument>,
    @InjectModel(VerificationPolicyEvent.name)
    private readonly events: Model<VerificationPolicyEventDocument>,
    private readonly transactions: TransactionRunner,
  ) {}

  private assertSuperAdmin(actor: CurrentUserPayload): void {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required for verification policy management.');
    }
  }

  private async audit(
    input: {
      action: string;
      actorId: string;
      actorRole: string;
      policyId?: string | null;
      operationId?: string | null;
      providerId?: string | null;
      providerEnvironment?: string | null;
      reason: string;
    },
    session?: ClientSession,
  ): Promise<void> {
    const doc = {
      correlationKey: `${input.action}:${randomUUID()}`,
      action: input.action,
      actorId: input.actorId,
      actorRole: input.actorRole,
      policyId: input.policyId ?? null,
      operationId: input.operationId ?? null,
      providerId: input.providerId ?? null,
      providerEnvironment: input.providerEnvironment ?? null,
      reason: input.reason,
    };
    await this.events.create([doc], session ? { session, ordered: true } : { ordered: true });
  }

  async createPolicy(
    actor: CurrentUserPayload,
    input: CreateVerificationEntitlementPolicyInput,
  ): Promise<VerificationEntitlementPolicyDocument> {
    this.assertSuperAdmin(actor);
    if (!input.providerId?.trim() || !input.merchantContext?.trim() || !input.verificationMethod?.trim()) {
      throw new BadRequestException('Provider, merchant context, and verification method are required.');
    }
    if (!['SANDBOX', 'PRODUCTION'].includes(input.providerEnvironment)) {
      throw new BadRequestException('Invalid verification provider environment.');
    }
    if (input.chargeable && input.feeArrangement === 'NON_CHARGEABLE') {
      throw new BadRequestException('Chargeable policy cannot use NON_CHARGEABLE fee arrangement.');
    }
    if (!input.chargeable && input.feeArrangement !== 'NON_CHARGEABLE') {
      throw new BadRequestException('Non-chargeable policy must specify NON_CHARGEABLE fee arrangement.');
    }
    if (
      input.chargeable &&
      input.feeArrangement !== 'UNKNOWN' &&
      (!Number.isSafeInteger(input.maxApprovedChargePaise) || (input.maxApprovedChargePaise ?? 0) <= 0)
    ) {
      throw new BadRequestException('Chargeable policy requires a positive integer maxApprovedChargePaise.');
    }
    if (input.effectiveUntil && input.effectiveUntil <= input.effectiveFrom) {
      throw new BadRequestException('Policy effectiveUntil must be after effectiveFrom.');
    }

    return this.transactions.runInTransaction(async (session) => {
      const latest = await this.policies
        .findOne({
          providerId: input.providerId.trim(),
          providerEnvironment: input.providerEnvironment,
          method: input.method,
          merchantContext: input.merchantContext.trim(),
        })
        .sort({ policyVersion: -1 })
        .session(session);
      const nextVersion = (latest?.policyVersion ?? 0) + 1;
      const [created] = await this.policies.create(
        [
          {
            policyVersion: nextVersion,
            providerId: input.providerId.trim(),
            providerEnvironment: input.providerEnvironment,
            method: input.method,
            verificationMethod: input.verificationMethod.trim(),
            merchantContext: input.merchantContext.trim(),
            entitled: input.entitled,
            capabilitySupported: input.capabilitySupported,
            chargeable: input.chargeable,
            feeArrangement: input.feeArrangement,
            maxApprovedChargePaise: input.maxApprovedChargePaise ?? null,
            currency: 'INR',
            effectiveFrom: input.effectiveFrom,
            effectiveUntil: input.effectiveUntil ?? null,
            status: 'DRAFT',
            createdBy: actor.userId,
            maxPerCustomer24h: input.maxPerCustomer24h ?? null,
            maxPerBeneficiary: input.maxPerBeneficiary ?? null,
            maxPerProvider24h: input.maxPerProvider24h ?? null,
          },
        ],
        { session, ordered: true },
      );
      await this.audit(
        {
          action: 'VERIFICATION_POLICY_CREATED',
          actorId: actor.userId,
          actorRole: actor.staffRole || 'SUPER_ADMIN',
          policyId: String(created._id),
          providerId: created.providerId,
          providerEnvironment: created.providerEnvironment,
          reason: `Created verification entitlement policy v${nextVersion} (${created.feeArrangement})`,
        },
        session,
      );
      return created;
    });
  }

  async approvePolicy(
    actor: CurrentUserPayload,
    policyId: string,
    approvalReference: string,
  ): Promise<VerificationEntitlementPolicyDocument> {
    this.assertSuperAdmin(actor);
    const ref = approvalReference?.trim();
    if (!ref || ref.length < 4) {
      throw new BadRequestException('An approval reference is required.');
    }
    return this.transactions.runInTransaction(async (session) => {
      const policy = await this.policies.findById(policyId).session(session);
      if (!policy) throw new NotFoundException('Verification entitlement policy not found.');
      if (policy.status !== 'DRAFT') {
        throw new ConflictException('Only DRAFT verification policies can be approved.');
      }
      if (process.env.VERIFICATION_POLICY_MAKER_CHECKER !== 'false' && String(policy.createdBy) === actor.userId) {
        throw new ForbiddenException('Maker-checker separation requires a different Super Admin to approve the policy.');
      }
      if (policy.feeArrangement === 'UNKNOWN') {
        throw new ConflictException('Policies with UNKNOWN fee arrangements cannot be approved for execution.');
      }
      policy.status = 'APPROVED';
      policy.approvedBy = actor.userId;
      policy.approvedAt = new Date();
      policy.approvalReference = ref;
      await policy.save({ session });
      await this.audit(
        {
          action: 'VERIFICATION_POLICY_APPROVED',
          actorId: actor.userId,
          actorRole: actor.staffRole || 'SUPER_ADMIN',
          policyId: String(policy._id),
          providerId: policy.providerId,
          providerEnvironment: policy.providerEnvironment,
          reason: `Approved verification entitlement policy v${policy.policyVersion} (ref: ${ref})`,
        },
        session,
      );
      return policy;
    });
  }

  async suspendPolicy(
    actor: CurrentUserPayload,
    policyId: string,
    reason: string,
  ): Promise<VerificationEntitlementPolicyDocument> {
    return this.transitionPolicyStatus(actor, policyId, 'SUSPENDED', reason);
  }

  async revokePolicy(
    actor: CurrentUserPayload,
    policyId: string,
    reason: string,
  ): Promise<VerificationEntitlementPolicyDocument> {
    return this.transitionPolicyStatus(actor, policyId, 'REVOKED', reason);
  }

  private async transitionPolicyStatus(
    actor: CurrentUserPayload,
    policyId: string,
    target: 'SUSPENDED' | 'REVOKED',
    reason: string,
  ): Promise<VerificationEntitlementPolicyDocument> {
    this.assertSuperAdmin(actor);
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('A policy status reason of at least 10 characters is required.');
    }
    return this.transactions.runInTransaction(async (session) => {
      const policy = await this.policies.findById(policyId).session(session);
      if (!policy) throw new NotFoundException('Verification entitlement policy not found.');
      if (policy.status === 'REVOKED') {
        throw new ConflictException('Revoked verification policies cannot be modified.');
      }
      policy.status = target;
      policy.statusReason = note;
      if (target === 'SUSPENDED') {
        policy.suspendedBy = actor.userId;
        policy.suspendedAt = new Date();
      } else {
        policy.revokedBy = actor.userId;
        policy.revokedAt = new Date();
      }
      await policy.save({ session });
      await this.audit(
        {
          action: `VERIFICATION_POLICY_${target}`,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'SUPER_ADMIN',
          policyId: String(policy._id),
          providerId: policy.providerId,
          providerEnvironment: policy.providerEnvironment,
          reason: note,
        },
        session,
      );
      return policy;
    });
  }

  async getActiveEntitlement(
    providerId: string,
    providerEnvironment: 'SANDBOX' | 'PRODUCTION',
    method: 'UPI' | 'BANK_TRANSFER',
    merchantContext: string,
    session?: ClientSession,
  ): Promise<VerificationEntitlementPolicyDocument> {
    const now = new Date();
    const policy = await this.policies
      .findOne({
        providerId,
        providerEnvironment,
        method,
        merchantContext,
        status: 'APPROVED',
        effectiveFrom: { $lte: now },
        $or: [{ effectiveUntil: null }, { effectiveUntil: { $gt: now } }],
      })
      .sort({ policyVersion: -1 })
      .session(session ?? null);

    if (!policy || !policy.entitled || !policy.capabilitySupported) {
      throw new ServiceUnavailableException('Approved merchant verification entitlement is missing or inactive.');
    }
    if (policy.feeArrangement === 'UNKNOWN') {
      throw new ServiceUnavailableException('Verification fee arrangement is unknown; execution is blocked.');
    }
    return policy;
  }

  async enforceAbuseLimits(
    policy: VerificationEntitlementPolicyDocument,
    customerId: string,
    beneficiaryId: string,
    beneficiaryVersion: number,
    session: ClientSession,
  ): Promise<void> {
    const unresolved = await this.charges
      .findOne({
        beneficiaryId,
        beneficiaryVersion,
        status: { $in: ['COMMITTED', 'SUBMITTED', 'CHARGE_OUTCOME_UNKNOWN', 'RECONCILIATION_REQUIRED'] },
      })
      .session(session);
    if (unresolved) {
      throw new ConflictException(
        'An unresolved or in-flight verification charge authorization exists for this destination; reconciliation is required.',
      );
    }

    const since24h = new Date(Date.now() - 86_400_000);
    const maxCust24h =
      policy.maxPerCustomer24h ??
      (Number.isSafeInteger(Number(process.env.VERIFICATION_MAX_PER_CUSTOMER_24H))
        ? Number(process.env.VERIFICATION_MAX_PER_CUSTOMER_24H)
        : null);
    if (maxCust24h && maxCust24h > 0) {
      const count = await this.charges
        .countDocuments({ customerId, createdAt: { $gte: since24h } })
        .session(session);
      if (count >= maxCust24h) {
        throw new ConflictException('Customer verification frequency limit exceeded.');
      }
    }

    const maxBeneficiary =
      policy.maxPerBeneficiary ??
      (Number.isSafeInteger(Number(process.env.VERIFICATION_MAX_PER_BENEFICIARY))
        ? Number(process.env.VERIFICATION_MAX_PER_BENEFICIARY)
        : null);
    if (maxBeneficiary && maxBeneficiary > 0) {
      const count = await this.charges.countDocuments({ beneficiaryId }).session(session);
      if (count >= maxBeneficiary) {
        throw new ConflictException('Beneficiary verification attempt limit exceeded.');
      }
    }

    const maxProvider24h = policy.maxPerProvider24h ?? null;
    if (maxProvider24h && maxProvider24h > 0) {
      const count = await this.charges
        .countDocuments({
          providerId: policy.providerId,
          providerEnvironment: policy.providerEnvironment,
          createdAt: { $gte: since24h },
        })
        .session(session);
      if (count >= maxProvider24h) {
        throw new ConflictException('Provider verification frequency limit exceeded.');
      }
    }
  }

  async authorizeAndCommitCharge(
    input: AuthorizeVerificationChargeInput,
    session: ClientSession,
  ): Promise<VerificationChargeAuthorizationDocument> {
    const policy = await this.getActiveEntitlement(
      input.providerId,
      input.providerEnvironment,
      input.method,
      input.merchantContext,
      session,
    );

    await this.enforceAbuseLimits(
      policy,
      input.customerId,
      input.beneficiaryId,
      input.beneficiaryVersion,
      session,
    );

    let approvalReference: string;
    let maxApprovedChargePaise: number;
    let authorizedBy: string;
    let chargePolicyVersion: number;

    if (!policy.chargeable && policy.feeArrangement === 'NON_CHARGEABLE') {
      approvalReference = policy.approvalReference || `NON_CHARGEABLE_POLICY:v${policy.policyVersion}`;
      maxApprovedChargePaise = 0;
      authorizedBy = String(policy.approvedBy || policy.createdBy);
      chargePolicyVersion = policy.policyVersion;
    } else {
      const approval = input.chargeApproval;
      if (!approval || !approval.approvalReference?.trim()) {
        throw new ForbiddenException('Approved verification charge authorization is required for chargeable verification.');
      }
      if (!['ADMIN', 'SUPER_ADMIN', 'SYSTEM'].includes(approval.authorizedByRole)) {
        throw new ForbiddenException('Customers and field employees cannot approve company verification charges.');
      }
      if (!Number.isSafeInteger(approval.maxApprovedChargePaise) || approval.maxApprovedChargePaise <= 0) {
        throw new BadRequestException('A positive integer maxApprovedChargePaise is required.');
      }
      if (
        policy.maxApprovedChargePaise != null &&
        approval.maxApprovedChargePaise > policy.maxApprovedChargePaise
      ) {
        throw new ForbiddenException('Requested verification charge exceeds approved entitlement policy maximum.');
      }
      approvalReference = approval.approvalReference.trim();
      maxApprovedChargePaise = approval.maxApprovedChargePaise;
      authorizedBy = approval.authorizedBy;
      chargePolicyVersion = approval.chargePolicyVersion ?? policy.policyVersion;
    }

    const now = new Date();
    const [created] = await this.charges.create(
      [
        {
          operationId: input.operationId,
          customerId: input.customerId,
          beneficiaryId: input.beneficiaryId,
          beneficiaryVersion: input.beneficiaryVersion,
          destinationFingerprint: input.destinationFingerprint,
          providerId: input.providerId,
          providerEnvironment: input.providerEnvironment,
          method: input.method,
          entitlementPolicyId: String(policy._id),
          entitlementPolicyVersion: policy.policyVersion,
          chargePolicyVersion,
          chargeable: policy.chargeable,
          feeArrangement: policy.feeArrangement,
          maxApprovedChargePaise,
          currency: 'INR',
          approvalReference,
          authorizedBy,
          authorizedAt: now,
          status: 'COMMITTED',
          consumedAt: now,
        },
      ],
      { session, ordered: true },
    );

    await this.audit(
      {
        action: 'VERIFICATION_CHARGE_COMMITTED',
        actorId: authorizedBy,
        actorRole: input.chargeApproval?.authorizedByRole || 'SYSTEM',
        policyId: String(policy._id),
        operationId: input.operationId,
        providerId: input.providerId,
        providerEnvironment: input.providerEnvironment,
        reason: `Committed ${policy.feeArrangement} charge authorization (max ${maxApprovedChargePaise} paise, ref: ${approvalReference})`,
      },
      session,
    );

    return created;
  }

  /**
   * Transitions a pre-issued AUTHORIZED charge authorization to COMMITTED atomically,
   * ensuring it cannot be consumed twice or reused for another destination/version.
   */
  async consumePreAuthorizedCharge(
    operationId: string,
    beneficiaryId: string,
    beneficiaryVersion: number,
    destinationFingerprint: string,
    session: ClientSession,
  ): Promise<VerificationChargeAuthorizationDocument> {
    const now = new Date();
    const updated = await this.charges
      .findOneAndUpdate(
        {
          operationId,
          beneficiaryId,
          beneficiaryVersion,
          destinationFingerprint,
          status: 'AUTHORIZED',
        },
        { $set: { status: 'COMMITTED', consumedAt: now } },
        { new: true, session },
      )
      .exec();

    if (!updated) {
      throw new ConflictException(
        'Charge authorization is missing, already consumed, or does not match the beneficiary version and destination.',
      );
    }
    return updated;
  }

  async markSubmitted(operationId: string, session?: ClientSession): Promise<void> {
    await this.charges
      .updateOne(
        { operationId, status: 'COMMITTED' },
        { $set: { status: 'SUBMITTED' } },
        session ? { session } : undefined,
      )
      .exec();
  }

  async markChargeOutcomeUnknown(operationId: string, reason: string, session?: ClientSession): Promise<void> {
    await this.charges
      .updateOne(
        { operationId, status: { $in: ['COMMITTED', 'SUBMITTED'] } },
        { $set: { status: 'CHARGE_OUTCOME_UNKNOWN', reason } },
        session ? { session } : undefined,
      )
      .exec();
  }

  async recordChargeOutcome(
    operationId: string,
    outcome: Extract<
      VerificationChargeStatus,
      'CONFIRMED_CHARGED' | 'DEFINITIVELY_NOT_CHARGED' | 'RECONCILIATION_REQUIRED'
    >,
    evidence: { confirmedChargePaise?: number; evidenceReference?: string; reason: string },
    actor: { userId: string; role: string },
    session?: ClientSession,
  ): Promise<void> {
    if (outcome === 'CONFIRMED_CHARGED') {
      if (!evidence.evidenceReference?.trim() || !Number.isSafeInteger(evidence.confirmedChargePaise)) {
        throw new BadRequestException('Authoritative evidenceReference and integer confirmedChargePaise are required.');
      }
    }
    const update: Record<string, unknown> = {
      status: outcome,
      reason: evidence.reason,
      ...(evidence.evidenceReference ? { evidenceReference: evidence.evidenceReference.trim() } : {}),
      ...(outcome === 'CONFIRMED_CHARGED' ? { confirmedChargePaise: evidence.confirmedChargePaise } : {}),
    };
    const res = await this.charges
      .updateOne(
        {
          operationId,
          status: { $in: ['COMMITTED', 'SUBMITTED', 'CHARGE_OUTCOME_UNKNOWN', 'RECONCILIATION_REQUIRED'] },
        },
        { $set: update },
        session ? { session } : undefined,
      )
      .exec();
    if (res.modifiedCount === 1) {
      await this.audit(
        {
          action: `VERIFICATION_CHARGE_${outcome}`,
          actorId: actor.userId,
          actorRole: actor.role,
          operationId,
          reason: evidence.reason,
        },
        session,
      );
    }
  }

  async listPolicies(actor: CurrentUserPayload) {
    this.assertSuperAdmin(actor);
    return this.policies.find().sort({ createdAt: -1 }).limit(100).lean().exec();
  }

  async listChargeAuthorizations(actor: CurrentUserPayload, status?: VerificationChargeStatus) {
    this.assertSuperAdmin(actor);
    const filter = status ? { status } : {};
    return this.charges.find(filter).sort({ createdAt: -1 }).limit(100).lean().exec();
  }
}
