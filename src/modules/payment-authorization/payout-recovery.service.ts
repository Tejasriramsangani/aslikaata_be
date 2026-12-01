import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model, type ClientSession } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { PayoutStatus, Settlement, type SettlementDocument } from '../settlements/schemas/settlement.schema.js';
import {
  PaymentInstruction,
  type PaymentInstructionDocument,
  PayoutEvidenceInbox,
  type PayoutEvidenceInboxDocument,
} from './payment-authorization.schema.js';
import {
  type PayoutFailureCategory,
  PayoutRecoveryEvent,
  type PayoutRecoveryEventDocument,
  PayoutRecoveryRecord,
  type PayoutRecoveryRecordDocument,
  type PayoutRecoveryState,
  PayoutRetryPolicy,
  type PayoutRetryPolicyDocument,
  PayoutSuspensionScope,
  type PayoutSuspensionScopeDocument,
  type SuspensionScopeType,
} from './payout-recovery.schema.js';

export interface ClassifyFailureInput {
  code:
    | 'RATE_LIMITED'
    | 'TEMPORARILY_UNAVAILABLE'
    | 'DEFINITIVELY_REJECTED'
    | 'TIMEOUT'
    | 'LOST_RESPONSE'
    | 'WORKER_CRASH'
    | 'INSUFFICIENT_FUNDING'
    | 'PROVIDER_OUTAGE'
    | 'INTERNAL_POSTING_FAILURE'
    | 'EVIDENCE_CONFLICT'
    | 'UNKNOWN';
  submissionMayHaveOccurred: boolean;
  retryAfterMs?: number;
}

export interface FailureDecision {
  failureCategory: PayoutFailureCategory;
  recoveryState: PayoutRecoveryState;
  submissionMayHaveOccurred: boolean;
  allowSameOperationRetry: boolean;
}

@Injectable()
export class PayoutRecoveryService {
  constructor(
    @InjectModel(PayoutRetryPolicy.name) private readonly retryPolicies: Model<PayoutRetryPolicyDocument>,
    @InjectModel(PayoutRecoveryRecord.name) private readonly records: Model<PayoutRecoveryRecordDocument>,
    @InjectModel(PayoutSuspensionScope.name) private readonly suspensions: Model<PayoutSuspensionScopeDocument>,
    @InjectModel(PayoutRecoveryEvent.name) private readonly events: Model<PayoutRecoveryEventDocument>,
    @InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>,
    @InjectModel(Settlement.name) private readonly settlements: Model<SettlementDocument>,
    private readonly transactions: TransactionRunner,
    @Optional() private readonly outbox?: OutboxService,
    @Optional() @InjectModel(PayoutEvidenceInbox.name) private readonly inbox?: Model<PayoutEvidenceInboxDocument>,
    @Optional() @InjectModel('SecurityOperationalAlert') private readonly alerts?: Model<any>,
  ) {}

  private async raiseRecoveryAlert(alertKey: string, category: string, severity: 'HIGH' | 'CRITICAL', divisionId: string, safeSummary: string) {
    if (!this.alerts) return;
    await this.alerts
      .findOneAndUpdate(
        { alertKey },
        {
          $setOnInsert: { alertKey, category, severity, divisionId, status: 'OPEN', safeSummary: safeSummary.slice(0, 240) },
          $set: { lastOccurredAt: new Date() },
          $inc: { occurrenceCount: 1 },
        },
        { upsert: true, new: true },
      )
      .exec();
  }

  private assertSuperAdmin(actor: CurrentUserPayload): void {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required for payout recovery operations.');
    }
  }

  private async audit(
    input: {
      instructionId: string;
      action: string;
      priorState: string;
      resultingState: string;
      actorId: string;
      actorRole: string;
      reason: string;
    },
    session?: ClientSession,
  ): Promise<void> {
    await this.events.create(
      [
        {
          correlationKey: `${input.action}:${randomUUID()}`,
          instructionId: input.instructionId,
          action: input.action,
          priorState: input.priorState,
          resultingState: input.resultingState,
          actorId: input.actorId,
          actorRole: input.actorRole,
          reason: input.reason,
          occurredAt: new Date(),
        },
      ],
      session ? { session, ordered: true } : { ordered: true },
    );
  }

  /**
   * Explicit provider-independent failure classification.
   * Timeouts, lost responses, 5xx, and worker crashes with possible submission NEVER auto-classify as definitive failure.
   */
  classifyFailure(
    input: ClassifyFailureInput,
    policy?: Pick<PayoutRetryPolicy, 'providerSupportsSameOperationRetry'> | null,
  ): FailureDecision {
    if (input.code === 'INTERNAL_POSTING_FAILURE') {
      return {
        failureCategory: 'INTERNAL_POSTING_FAILURE',
        recoveryState: 'ELIGIBLE_FOR_INTERNAL_RETRY',
        submissionMayHaveOccurred: true,
        allowSameOperationRetry: false,
      };
    }
    if (input.code === 'EVIDENCE_CONFLICT') {
      return {
        failureCategory: 'EVIDENCE_CONFLICT',
        recoveryState: 'RECONCILIATION_REQUIRED',
        submissionMayHaveOccurred: true,
        allowSameOperationRetry: false,
      };
    }
    if (input.code === 'INSUFFICIENT_FUNDING') {
      return {
        failureCategory: 'INSUFFICIENT_FUNDING',
        recoveryState: 'WAITING_FUNDING',
        submissionMayHaveOccurred: false,
        allowSameOperationRetry: false,
      };
    }
    if (input.code === 'PROVIDER_OUTAGE') {
      return {
        failureCategory: 'PROVIDER_OUTAGE',
        recoveryState: input.submissionMayHaveOccurred ? 'ELIGIBLE_FOR_ENQUIRY' : 'WAITING_OUTAGE_CLEARANCE',
        submissionMayHaveOccurred: input.submissionMayHaveOccurred,
        allowSameOperationRetry: false,
      };
    }
    if (input.code === 'TIMEOUT' || input.code === 'LOST_RESPONSE' || input.code === 'WORKER_CRASH' || input.code === 'UNKNOWN') {
      return {
        failureCategory:
          input.code === 'WORKER_CRASH' ? 'WORKER_CRASH_OR_STALE_CLAIM' : 'TIMEOUT_OR_LOST_RESPONSE',
        recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
        submissionMayHaveOccurred: true,
        allowSameOperationRetry: false,
      };
    }
    if (input.code === 'RATE_LIMITED' || input.code === 'TEMPORARILY_UNAVAILABLE') {
      if (input.submissionMayHaveOccurred) {
        return {
          failureCategory: input.code === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'TRANSIENT_PROVIDER_ERROR',
          recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
          submissionMayHaveOccurred: true,
          allowSameOperationRetry: false,
        };
      }
      const canSameOp = Boolean(policy?.providerSupportsSameOperationRetry);
      return {
        failureCategory: input.code === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'TRANSIENT_PROVIDER_ERROR',
        recoveryState: canSameOp ? 'ELIGIBLE_FOR_SAME_OP_RETRY' : 'RECONCILIATION_REQUIRED',
        submissionMayHaveOccurred: false,
        allowSameOperationRetry: canSameOp,
      };
    }
    // DEFINITIVELY_REJECTED without submission
    if (input.submissionMayHaveOccurred) {
      return {
        failureCategory: 'DEFINITIVE_REJECTION',
        recoveryState: 'RECONCILIATION_REQUIRED',
        submissionMayHaveOccurred: true,
        allowSameOperationRetry: false,
      };
    }
    return {
      failureCategory: 'DEFINITIVE_REJECTION',
      recoveryState: 'REPLACEMENT_REVIEW_REQUIRED',
      submissionMayHaveOccurred: false,
      allowSameOperationRetry: false,
    };
  }

  /** Bounded exponential backoff with jitter, honoring provider Retry-After even when it exceeds maxBackoffMs. */
  computeNextRetryAt(
    attempt: number,
    policy: Pick<PayoutRetryPolicy, 'baseBackoffMs' | 'maxBackoffMs' | 'jitterRatio'>,
    retryAfterMs?: number,
    jitterSeed = 0.5,
  ): Date {
    const safeAttempt = Math.max(1, attempt);
    const exp = Math.min(policy.maxBackoffMs, policy.baseBackoffMs * Math.pow(2, safeAttempt - 1));
    const boundedSeed = Math.min(1, Math.max(0, jitterSeed));
    const jitterFactor = 1 + (boundedSeed * 2 - 1) * policy.jitterRatio;
    let delayMs = Math.min(policy.maxBackoffMs, Math.max(policy.baseBackoffMs, Math.round(exp * jitterFactor)));
    if (retryAfterMs !== undefined && Number.isSafeInteger(retryAfterMs) && retryAfterMs > 0) {
      delayMs = Math.max(delayMs, Math.min(retryAfterMs, 86_400_000));
    }
    return new Date(Date.now() + delayMs);
  }

  async createApprovedRetryPolicy(
    actor: CurrentUserPayload,
    input: {
      providerId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      method: 'UPI' | 'BANK_TRANSFER';
      merchantContext?: string;
      effectiveFrom?: Date | null;
      effectiveTo?: Date | null;
      createdBy?: string | null;
      maxSubmissionRetries: number;
      maxStatusEnquiryAttempts: number;
      idempotencyWindowMs: number;
      baseBackoffMs: number;
      maxBackoffMs: number;
      jitterRatio: number;
      providerSupportsSameOperationRetry: boolean;
      allowControlledReplacementReview: boolean;
    },
  ): Promise<PayoutRetryPolicyDocument> {
    this.assertSuperAdmin(actor);
    if (input.createdBy && input.createdBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation requires a different approver than the policy creator.');
    }
    const latest = await this.retryPolicies
      .findOne({
        providerId: input.providerId,
        providerEnvironment: input.providerEnvironment,
        method: input.method,
      })
      .sort({ policyVersion: -1 })
      .exec();
    const policyVersion = (latest?.policyVersion ?? 0) + 1;
    return this.retryPolicies.create({
      ...input,
      merchantContext: input.merchantContext || 'DEFAULT',
      policyVersion,
      status: 'APPROVED',
      approvedBy: actor.userId,
      approvedAt: new Date(),
    });
  }

  async revokeRetryPolicy(actor: CurrentUserPayload, policyId: string, reason: string): Promise<PayoutRetryPolicyDocument> {
    this.assertSuperAdmin(actor);
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Revocation reason (min 10 chars) is required.');
    }
    const policy = await this.retryPolicies.findById(policyId).exec();
    if (!policy) throw new NotFoundException('Retry policy not found.');
    policy.status = 'REVOKED';
    policy.revokedBy = actor.userId;
    policy.revokedAt = new Date();
    policy.revokeReason = note;
    await policy.save();
    return policy;
  }

  async getActiveRetryPolicy(
    providerId: string,
    providerEnvironment: 'SANDBOX' | 'PRODUCTION',
    method: 'UPI' | 'BANK_TRANSFER',
    session?: ClientSession,
    now = new Date(),
  ): Promise<PayoutRetryPolicyDocument | null> {
    const policy = await this.retryPolicies
      .findOne({ providerId, providerEnvironment, method, status: 'APPROVED' })
      .sort({ policyVersion: -1 })
      .session(session ?? null)
      .exec();
    if (!policy) return null;
    if (policy.effectiveFrom && new Date(policy.effectiveFrom).getTime() > now.getTime()) return null;
    if (policy.effectiveTo && new Date(policy.effectiveTo).getTime() <= now.getTime()) return null;
    return policy;
  }

  async recordFailureOrHold(
    instruction: PaymentInstructionDocument,
    input: ClassifyFailureInput & {
      reason: string;
      errorCode?: string;
      disasterRecoveryHold?: boolean;
      lastEvidenceId?: string;
    },
  ): Promise<PayoutRecoveryRecordDocument> {
    const providerId = instruction.payoutProviderId || instruction.providerId || 'UNKNOWN';
    const env = (instruction.payoutProviderEnvironment as 'SANDBOX' | 'PRODUCTION') || 'SANDBOX';
    const policy = await this.getActiveRetryPolicy(providerId, env, instruction.method);
    const decision = this.classifyFailure(input, policy);

    const nextRetryAt =
      decision.recoveryState === 'ELIGIBLE_FOR_ENQUIRY' ||
      decision.recoveryState === 'ELIGIBLE_FOR_SAME_OP_RETRY' ||
      decision.recoveryState === 'ELIGIBLE_FOR_INTERNAL_RETRY'
        ? this.computeNextRetryAt(
            1,
            policy ?? { baseBackoffMs: 5_000, maxBackoffMs: 300_000, jitterRatio: 0.2 },
            input.retryAfterMs,
          )
        : null;

    const idempotencyExpiresAt = policy
      ? new Date((instruction.submissionIntentAt || new Date()).getTime() + policy.idempotencyWindowMs)
      : null;

    const existing = await this.records.findOne({ instructionId: String(instruction._id) }).exec();
    if (existing) {
      const priorState = existing.recoveryState;
      existing.failureCategory = decision.failureCategory;
      existing.submissionMayHaveOccurred = existing.submissionMayHaveOccurred || decision.submissionMayHaveOccurred;
      if (existing.recoveryState !== 'RESOLVED_SUCCESSFUL' && existing.recoveryState !== 'DEAD_LETTER') {
        existing.recoveryState = existing.submissionMayHaveOccurred
          ? decision.recoveryState === 'ELIGIBLE_FOR_SAME_OP_RETRY'
            ? 'ELIGIBLE_FOR_ENQUIRY'
            : decision.recoveryState
          : decision.recoveryState;
      }
      existing.nextRetryAt = nextRetryAt;
      existing.lastErrorCode = input.errorCode || input.code;
      if (input.lastEvidenceId) existing.lastEvidenceId = input.lastEvidenceId;
      if (input.disasterRecoveryHold) existing.disasterRecoveryHold = true;
      await existing.save();
      await this.audit({
        instructionId: String(instruction._id),
        action: 'RECOVERY_CLASSIFIED',
        priorState,
        resultingState: existing.recoveryState,
        actorId: 'SYSTEM',
        actorRole: 'SYSTEM',
        reason: input.reason,
      });
      return existing;
    }

    const created = await this.records.create({
      instructionId: String(instruction._id),
      pickupId: String(instruction.pickupId),
      settlementId: String(instruction.settlementId),
      divisionId: String(instruction.divisionId),
      customerId: String(instruction.customerId),
      employeeProfileId: String(instruction.employeeProfileId),
      providerId,
      providerEnvironment: env,
      fundingSourceReference: instruction.fundingSourceReference || instruction.fundingSourceFingerprint || 'UNSPECIFIED',
      originalOperationId: instruction.providerOperationId || instruction.idempotencyKey,
      method: instruction.method,
      amountPaise: instruction.amountPaise,
      currency: instruction.currency,
      failureCategory: decision.failureCategory,
      submissionMayHaveOccurred: decision.submissionMayHaveOccurred,
      recoveryState: decision.recoveryState,
      submissionAttemptCount: instruction.attemptCount || 0,
      enquiryAttemptCount: 0,
      nextRetryAt,
      idempotencyExpiresAt,
      lastEvidenceId: input.lastEvidenceId || null,
      lastErrorCode: input.errorCode || input.code,
      disasterRecoveryHold: Boolean(input.disasterRecoveryHold),
    });

    await this.audit({
      instructionId: String(instruction._id),
      action: 'RECOVERY_CREATED',
      priorState: instruction.state,
      resultingState: created.recoveryState,
      actorId: 'SYSTEM',
      actorRole: 'SYSTEM',
      reason: input.reason,
    });
    return created;
  }

  /**
   * Validates all safe same-operation retry invariants.
   * Never generates a new operation identity and fails closed on expired idempotency windows or uncertain submissions.
   */
  async validateSameOperationRetry(instructionId: string, session?: ClientSession): Promise<PayoutRecoveryRecordDocument> {
    const rec = await this.records.findOne({ instructionId }).session(session ?? null).exec();
    const instruction = await this.instructions.findById(instructionId).session(session ?? null).exec();
    if (!rec || !instruction) {
      throw new NotFoundException('Payout recovery record or instruction not found.');
    }
    if (rec.disasterRecoveryHold) {
      throw new ConflictException('Instruction is under disaster recovery hold; automatic replay is blocked.');
    }
    if (rec.submissionMayHaveOccurred) {
      throw new ConflictException('Submission may have occurred; status enquiry is required before any retry.');
    }
    if (['SUCCESSFUL', 'REVERSED'].includes(instruction.state)) {
      throw new ConflictException('Terminal instruction cannot be retried.');
    }
    const policy = await this.getActiveRetryPolicy(rec.providerId, rec.providerEnvironment, rec.method, session);
    if (!policy || !policy.providerSupportsSameOperationRetry) {
      throw new ServiceUnavailableException('Approved retry policy does not permit same-operation resubmission.');
    }
    if (rec.idempotencyExpiresAt && rec.idempotencyExpiresAt.getTime() <= Date.now()) {
      rec.recoveryState = 'DEAD_LETTER';
      rec.deadLetteredAt = new Date();
      rec.deadLetterReason = 'IDEMPOTENCY_WINDOW_EXPIRED';
      await rec.save(session ? { session } : undefined);
      throw new ConflictException('Idempotency window expired; cannot generate a new operation key or resubmit.');
    }
    if (rec.submissionAttemptCount >= policy.maxSubmissionRetries) {
      rec.recoveryState = 'DEAD_LETTER';
      rec.deadLetteredAt = new Date();
      rec.deadLetterReason = 'MAX_SUBMISSION_RETRIES_EXCEEDED';
      await rec.save(session ? { session } : undefined);
      throw new ConflictException('Maximum submission retry limit exceeded; moved to dead letter.');
    }
    if (
      rec.amountPaise !== instruction.amountPaise ||
      rec.currency !== instruction.currency ||
      rec.method !== instruction.method ||
      rec.providerId !== (instruction.payoutProviderId || instruction.providerId) ||
      rec.providerEnvironment !== instruction.payoutProviderEnvironment ||
      (rec.fundingSourceReference !== 'UNSPECIFIED' &&
        (instruction.fundingSourceReference || instruction.fundingSourceFingerprint) &&
        rec.fundingSourceReference !== (instruction.fundingSourceReference || instruction.fundingSourceFingerprint)) ||
      rec.originalOperationId !== (instruction.providerOperationId || instruction.idempotencyKey)
    ) {
      throw new ConflictException('Instruction invariants changed; same-operation retry is blocked.');
    }
    if (this.inbox) {
      const terminalOrConflict = await this.inbox
        .findOne({
          instructionId,
          $or: [
            { processingStatus: 'RECONCILIATION_REQUIRED' },
            { processingStatus: 'PROCESSED', outcome: 'SUCCESSFUL' },
          ],
        })
        .session(session ?? null)
        .lean()
        .exec();
      if (terminalOrConflict) {
        throw new ConflictException('Authoritative success or conflicting evidence exists; retry is blocked.');
      }
    }
    await this.assertNotSuspended(
      {
        providerId: rec.providerId,
        fundingSourceReference: rec.fundingSourceReference,
        method: rec.method,
        divisionId: rec.divisionId,
        employeeProfileId: rec.employeeProfileId,
      },
      session,
    );
    return rec;
  }

  /** Discover due recovery records eligible for fenced worker execution. */
  async findDueRecoveryIds(now = new Date(), limit = 20): Promise<string[]> {
    const due = await this.records
      .find({
        disasterRecoveryHold: false,
        recoveryState: {
          $in: [
            'ELIGIBLE_FOR_ENQUIRY',
            'ELIGIBLE_FOR_SAME_OP_RETRY',
            'ELIGIBLE_FOR_INTERNAL_RETRY',
            'WAITING_FUNDING',
            'WAITING_OUTAGE_CLEARANCE',
          ],
        },
        $and: [
          { $or: [{ claimExpiresAt: null }, { claimExpiresAt: { $lte: now } }] },
          { $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }] },
        ],
      })
      .sort({ nextRetryAt: 1, createdAt: 1 })
      .limit(limit)
      .select('_id')
      .lean()
      .exec();
    return due.map((d) => String(d._id));
  }

  /** Concurrent recovery worker fencing via atomic claimVersion increment. */
  async claimRecoveryRecord(
    recoveryId: string,
    owner: string,
    now = new Date(),
    leaseMs = 60_000,
  ): Promise<PayoutRecoveryRecordDocument | null> {
    if (!owner || !recoveryId || leaseMs < 5_000) return null;
    return this.records
      .findOneAndUpdate(
        {
          _id: recoveryId,
          disasterRecoveryHold: false,
          recoveryState: {
            $in: [
              'ELIGIBLE_FOR_ENQUIRY',
              'ELIGIBLE_FOR_SAME_OP_RETRY',
              'ELIGIBLE_FOR_INTERNAL_RETRY',
              'WAITING_FUNDING',
              'WAITING_OUTAGE_CLEARANCE',
            ],
          },
          $and: [
            { $or: [{ claimExpiresAt: null }, { claimExpiresAt: { $lte: now } }] },
            { $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }] },
          ],
        },
        {
          $set: { claimOwner: owner, claimExpiresAt: new Date(now.getTime() + leaseMs) },
          $inc: { claimVersion: 1 },
        },
        { new: true },
      )
      .exec();
  }

  async recordSameOpRetryAttempt(
    recoveryId: string,
    owner: string,
    claimVersion: number,
  ): Promise<PayoutRecoveryRecordDocument> {
    const rec = await this.records.findOne({ _id: recoveryId, claimOwner: owner, claimVersion }).exec();
    if (!rec) throw new ConflictException('Stale recovery worker claim.');
    rec.submissionAttemptCount += 1;
    await rec.save();
    await this.audit({
      instructionId: rec.instructionId,
      action: 'SAME_OP_RETRY_ATTEMPT_RECORDED',
      priorState: rec.recoveryState,
      resultingState: rec.recoveryState,
      actorId: 'SYSTEM',
      actorRole: 'SYSTEM',
      reason: `Same-operation retry attempt #${rec.submissionAttemptCount} with preserved operationId ${rec.originalOperationId}`,
    });
    return rec;
  }

  async rescheduleRecovery(
    recoveryId: string,
    owner: string,
    claimVersion: number,
    options: { nextRetryAt?: Date; recoveryState?: PayoutRecoveryState; errorCode?: string; reason?: string },
  ): Promise<void> {
    const rec = await this.records.findOne({ _id: recoveryId, claimOwner: owner, claimVersion }).exec();
    if (!rec) throw new ConflictException('Stale recovery worker claim.');
    const prior = rec.recoveryState;
    if (options.recoveryState) rec.recoveryState = options.recoveryState;
    if (options.errorCode) rec.lastErrorCode = options.errorCode;
    rec.claimOwner = null;
    rec.claimExpiresAt = null;
    rec.nextRetryAt = options.nextRetryAt ?? this.computeNextRetryAt(1, { baseBackoffMs: 5_000, maxBackoffMs: 300_000, jitterRatio: 0.2 });
    await rec.save();
    if (options.reason) {
      await this.audit({
        instructionId: rec.instructionId,
        action: 'RECOVERY_RESCHEDULED',
        priorState: prior,
        resultingState: rec.recoveryState,
        actorId: 'SYSTEM',
        actorRole: 'SYSTEM',
        reason: options.reason,
      });
    }
  }

  async markRecoveryResolved(
    recoveryId: string,
    owner: string,
    claimVersion: number,
    resultingState: 'RESOLVED_SUCCESSFUL' | 'RESOLVED_FAILED' | 'RESOLVED_REVERSED' | 'REPLACEMENT_REVIEW_REQUIRED' | 'RECONCILIATION_REQUIRED',
    reason: string,
  ): Promise<void> {
    const rec = await this.records.findOne({ _id: recoveryId, claimOwner: owner, claimVersion }).exec();
    if (!rec) throw new ConflictException('Stale recovery worker claim.');
    const prior = rec.recoveryState;
    rec.recoveryState = resultingState;
    rec.claimOwner = null;
    rec.claimExpiresAt = null;
    rec.nextRetryAt = null;
    await rec.save();
    await this.audit({
      instructionId: rec.instructionId,
      action: 'RECOVERY_RESOLVED',
      priorState: prior,
      resultingState,
      actorId: 'SYSTEM',
      actorRole: 'SYSTEM',
      reason,
    });
  }

  async recordEnquiryAttemptAndCheckDeadLetter(
    recoveryId: string,
    owner: string,
    claimVersion: number,
  ): Promise<{ deadLettered: boolean; nextRetryAt: Date | null }> {
    const rec = await this.records
      .findOne({ _id: recoveryId, claimOwner: owner, claimVersion })
      .exec();
    if (!rec) throw new ConflictException('Stale recovery worker claim.');
    const policy = await this.getActiveRetryPolicy(rec.providerId, rec.providerEnvironment, rec.method);
    const maxEnquiries = policy?.maxStatusEnquiryAttempts ?? 10;
    const nextCount = rec.enquiryAttemptCount + 1;
    rec.enquiryAttemptCount = nextCount;
    rec.claimOwner = null;
    rec.claimExpiresAt = null;

    if (nextCount >= maxEnquiries) {
      const prior = rec.recoveryState;
      const alreadyAlerted = Boolean(rec.deadLetterAlertEmittedAt) || prior === 'DEAD_LETTER';
      rec.recoveryState = 'DEAD_LETTER';
      rec.deadLetteredAt = rec.deadLetteredAt ?? new Date();
      rec.deadLetterReason = 'MAX_STATUS_ENQUIRY_ATTEMPTS_EXCEEDED';
      rec.nextRetryAt = null;
      if (!alreadyAlerted) {
        rec.deadLetterAlertEmittedAt = new Date();
      }
      await rec.save();
      await this.audit({
        instructionId: rec.instructionId,
        action: 'RECOVERY_DEAD_LETTERED',
        priorState: prior,
        resultingState: 'DEAD_LETTER',
        actorId: 'SYSTEM',
        actorRole: 'SYSTEM',
        reason: 'Status enquiry retry limit exhausted; escalated to operational dead-letter queue',
      });
      if (this.outbox && !alreadyAlerted) {
        await this.outbox.createEvent('payout.recovery.dead_letter', {
          instructionId: rec.instructionId,
          recoveryId: String(rec._id),
          failureCategory: rec.failureCategory,
          enquiryAttemptCount: rec.enquiryAttemptCount,
          submissionAttemptCount: rec.submissionAttemptCount,
          lastEvidenceId: rec.lastEvidenceId || null,
          investigationStatus: rec.investigationStatus,
          reason: rec.deadLetterReason,
        });
      }
      if (!alreadyAlerted) {
        await this.raiseRecoveryAlert(
          `recovery_dead_letter:${rec.instructionId}`,
          'RECOVERY_DEAD_LETTER_THRESHOLD',
          'HIGH',
          rec.divisionId,
          `Recovery record ${String(rec._id)} entered DEAD_LETTER (${rec.deadLetterReason}).`,
        );
      }
      return { deadLettered: true, nextRetryAt: null };
    }

    const nextRetry = this.computeNextRetryAt(
      nextCount,
      policy ?? { baseBackoffMs: 5_000, maxBackoffMs: 300_000, jitterRatio: 0.2 },
    );
    rec.nextRetryAt = nextRetry;
    await rec.save();
    return { deadLettered: false, nextRetryAt: nextRetry };
  }

  /** Controlled replacement payment review (never auto-created, never duplicate, never auto-converted to cash). */
  async requestControlledReplacement(
    actor: CurrentUserPayload,
    recoveryId: string,
    evidenceReference: string,
    reason: string,
  ): Promise<PayoutRecoveryRecordDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Super Admin or Accountant authorization is required.');
    }
    const note = reason?.trim();
    const evRef = evidenceReference?.trim();
    if (!note || note.length < 10 || !evRef) {
      throw new BadRequestException('Authoritative evidenceReference and reason (min 10 chars) are required.');
    }
    const rec = await this.records.findById(recoveryId).exec();
    if (!rec) throw new NotFoundException('Recovery record not found.');
    if (rec.submissionMayHaveOccurred) {
      throw new ConflictException('Cannot request replacement while original submission outcome is uncertain.');
    }
    if (rec.replacementStatus === 'APPROVED' || rec.replacementStatus === 'CONSUMED') {
      throw new ConflictException('A replacement authorization already exists for this obligation.');
    }
    if (!this.inbox) {
      throw new ServiceUnavailableException('PayoutEvidenceInbox is required to verify authoritative non-execution evidence.');
    }
    const evidence = await this.inbox
      .findOne({
        instructionId: rec.instructionId,
        providerId: rec.providerId,
        environment: rec.providerEnvironment,
        evidenceReference: evRef,
        outcome: 'DEFINITIVELY_FAILED',
        authenticationResult: 'AUTHENTICATED',
        processingStatus: { $ne: 'RECONCILIATION_REQUIRED' },
      })
      .lean()
      .exec();
    if (!evidence) {
      throw new ConflictException('Evidence reference does not resolve to authenticated definitive non-execution evidence.');
    }
    if (
      (evidence.amountPaise !== undefined && evidence.amountPaise !== rec.amountPaise) ||
      (evidence.currency !== undefined && evidence.currency !== rec.currency) ||
      (evidence.operationId && evidence.operationId !== rec.originalOperationId) ||
      (evidence.fundingContextId &&
        rec.fundingSourceReference !== 'UNSPECIFIED' &&
        evidence.fundingContextId !== rec.fundingSourceReference)
    ) {
      throw new ConflictException('Replacement evidence attributes conflict with original instruction invariants.');
    }
    const conflictingSuccess = await this.inbox
      .findOne({
        instructionId: rec.instructionId,
        $or: [{ outcome: 'SUCCESSFUL' }, { processingStatus: 'RECONCILIATION_REQUIRED' }],
      })
      .lean()
      .exec();
    if (conflictingSuccess) {
      throw new ConflictException('Conflicting success or reconciliation evidence blocks replacement authorization.');
    }
    rec.replacementEvidenceId = String(evidence._id);
    const prior = rec.replacementStatus || 'NONE';
    rec.replacementEvidenceReference = evRef;
    rec.replacementStatus = 'EVIDENCE_VERIFIED';
    rec.investigationStatus = 'OPEN';
    rec.investigationNotes = note;
    await rec.save();
    await this.audit({
      instructionId: rec.instructionId,
      action: 'REPLACEMENT_EVIDENCE_VERIFIED',
      priorState: prior,
      resultingState: 'EVIDENCE_VERIFIED',
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ADMIN',
      reason: note,
    });
    return rec;
  }

  async approveControlledReplacement(
    actor: CurrentUserPayload,
    recoveryId: string,
    reason: string,
    evidenceReference?: string,
  ): Promise<PayoutRecoveryRecordDocument> {
    this.assertSuperAdmin(actor);
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('A replacement approval reason of at least 10 characters is required.');
    }
    return this.transactions.runInTransaction(async (session) => {
      const rec = await this.records.findById(recoveryId).session(session).exec();
      if (!rec) throw new NotFoundException('Recovery record not found.');
      if (rec.submissionMayHaveOccurred) {
        throw new ConflictException('Cannot approve replacement while original submission outcome is uncertain.');
      }
      if (
        rec.replacementInstructionId ||
        rec.recoveryState === 'REPLACEMENT_APPROVED' ||
        rec.replacementStatus === 'APPROVED' ||
        rec.replacementStatus === 'CONSUMED'
      ) {
        throw new ConflictException('A replacement instruction has already been authorized for this obligation.');
      }
      if (!['REPLACEMENT_REVIEW_REQUIRED', 'DEAD_LETTER', 'RECONCILIATION_REQUIRED'].includes(rec.recoveryState)) {
        throw new ConflictException('Recovery record is not eligible for replacement approval.');
      }
      if (!this.inbox) {
        throw new ServiceUnavailableException('PayoutEvidenceInbox is required to authorize a replacement payment.');
      }
      const refToCheck = evidenceReference?.trim() || rec.replacementEvidenceReference;
      if (!refToCheck) {
        throw new ConflictException('Authoritative definitive non-execution evidence reference is required for replacement approval.');
      }
      const evidence = await this.inbox
        .findOne({
          instructionId: rec.instructionId,
          providerId: rec.providerId,
          environment: rec.providerEnvironment,
          evidenceReference: refToCheck,
          outcome: 'DEFINITIVELY_FAILED',
          authenticationResult: 'AUTHENTICATED',
          processingStatus: { $ne: 'RECONCILIATION_REQUIRED' },
        })
        .session(session)
        .lean()
        .exec();
      if (!evidence) {
        throw new ConflictException('Replacement evidence reference does not resolve to authenticated definitive non-execution evidence.');
      }
      if (
        (evidence.amountPaise !== undefined && evidence.amountPaise !== rec.amountPaise) ||
        (evidence.currency !== undefined && evidence.currency !== rec.currency) ||
        (evidence.operationId && evidence.operationId !== rec.originalOperationId) ||
        (evidence.fundingContextId &&
          rec.fundingSourceReference !== 'UNSPECIFIED' &&
          evidence.fundingContextId !== rec.fundingSourceReference)
      ) {
        throw new ConflictException('Replacement evidence attributes conflict with original instruction invariants.');
      }
      const conflictingSuccess = await this.inbox
        .findOne({
          instructionId: rec.instructionId,
          $or: [{ outcome: 'SUCCESSFUL' }, { processingStatus: 'RECONCILIATION_REQUIRED' }],
        })
        .session(session)
        .lean()
        .exec();
      if (conflictingSuccess) {
        throw new ConflictException('Conflicting success or reconciliation evidence blocks replacement authorization.');
      }
      rec.replacementEvidenceId = String(evidence._id);
      rec.replacementEvidenceReference = refToCheck;
      const policy = await this.getActiveRetryPolicy(rec.providerId, rec.providerEnvironment, rec.method, session);
      if (!policy?.allowControlledReplacementReview) {
        throw new ForbiddenException('Active retry policy prohibits replacement payment review.');
      }
      const prior = rec.recoveryState;
      const now = new Date();
      rec.recoveryState = 'REPLACEMENT_APPROVED';
      rec.replacementStatus = 'APPROVED';
      rec.replacementInstructionId = `repl_auth_${randomUUID().slice(0, 12)}`;
      rec.replacementApprovedBy = actor.userId;
      rec.replacementApprovedAt = now;
      rec.replacementExpiresAt = new Date(now.getTime() + 86_400_000);
      rec.investigationStatus = 'CLOSED';
      rec.investigationNotes = note;
      await rec.save({ session });
      await this.audit(
        {
          instructionId: rec.instructionId,
          action: 'REPLACEMENT_PAYMENT_APPROVED',
          priorState: prior,
          resultingState: 'REPLACEMENT_APPROVED',
          actorId: actor.userId,
          actorRole: 'SUPER_ADMIN',
          reason: note,
        },
        session,
      );
      return rec;
    });
  }

  async consumeReplacementApproval(
    recoveryId: string,
    newInstructionId: string,
    now = new Date(),
  ): Promise<PayoutRecoveryRecordDocument> {
    const consumed = await this.records
      .findOneAndUpdate(
        {
          _id: recoveryId,
          replacementStatus: 'APPROVED',
          replacedByInstructionId: null,
          $or: [{ replacementExpiresAt: null }, { replacementExpiresAt: { $gt: now } }],
        },
        {
          $set: {
            replacementStatus: 'CONSUMED',
            replacementConsumedAt: now,
            replacedByInstructionId: newInstructionId,
          },
        },
        { new: true },
      )
      .exec();
    if (!consumed) {
      throw new ConflictException('Replacement authorization is missing, expired, or already consumed.');
    }
    await this.audit({
      instructionId: consumed.instructionId,
      action: 'REPLACEMENT_APPROVAL_CONSUMED',
      priorState: 'APPROVED',
      resultingState: 'CONSUMED',
      actorId: 'SYSTEM',
      actorRole: 'SYSTEM',
      reason: `Consumed replacement authorization for lineage instruction ${newInstructionId}`,
    });
    return consumed;
  }

  async rejectControlledReplacement(
    actor: CurrentUserPayload,
    recoveryId: string,
    reason: string,
  ): Promise<PayoutRecoveryRecordDocument> {
    this.assertSuperAdmin(actor);
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Rejection reason (min 10 chars) is required.');
    }
    const rec = await this.records.findById(recoveryId).exec();
    if (!rec) throw new NotFoundException('Recovery record not found.');
    if (rec.replacementStatus === 'CONSUMED') {
      throw new ConflictException('Consumed replacement authorization cannot be rejected.');
    }
    const prior = rec.replacementStatus || 'NONE';
    rec.replacementStatus = 'REJECTED';
    rec.investigationStatus = 'CLOSED';
    rec.investigationNotes = note;
    await rec.save();
    await this.audit({
      instructionId: rec.instructionId,
      action: 'REPLACEMENT_PAYMENT_REJECTED',
      priorState: prior,
      resultingState: 'REJECTED',
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      reason: note,
    });
    return rec;
  }

  async clearDisasterRecoveryHold(
    actor: CurrentUserPayload,
    recoveryId: string,
    notes: string,
    evidenceReference?: string,
  ): Promise<PayoutRecoveryRecordDocument> {
    this.assertSuperAdmin(actor);
    const trimmed = notes?.trim();
    const evRef = evidenceReference?.trim();
    if (!trimmed || trimmed.length < 10) {
      throw new BadRequestException('DR hold clearance notes (min 10 chars) are required.');
    }
    if (!evRef) {
      throw new ConflictException('Authenticated reconciliation evidenceReference is required to clear a disaster recovery hold.');
    }
    if (!this.inbox) {
      throw new ServiceUnavailableException('PayoutEvidenceInbox is required to verify disaster recovery reconciliation evidence.');
    }
    const rec = await this.records.findById(recoveryId).exec();
    if (!rec) throw new NotFoundException('Recovery record not found.');
    if (!rec.disasterRecoveryHold) return rec;
    const evidence = await this.inbox
      .findOne({
        instructionId: rec.instructionId,
        providerId: rec.providerId,
        environment: rec.providerEnvironment,
        evidenceReference: evRef,
        authenticationResult: 'AUTHENTICATED',
        outcome: { $in: ['SUCCESSFUL', 'DEFINITIVELY_FAILED', 'REVERSED'] },
        processingStatus: { $ne: 'RECONCILIATION_REQUIRED' },
      })
      .lean()
      .exec();
    if (!evidence) {
      throw new ConflictException('DR hold clearance evidenceReference does not resolve to authenticated reconciliation evidence.');
    }
    const unresolvedConflict = await this.inbox
      .findOne({
        instructionId: rec.instructionId,
        processingStatus: 'RECONCILIATION_REQUIRED',
      })
      .lean()
      .exec();
    if (unresolvedConflict) {
      throw new ConflictException('Unresolved conflicting evidence prevents disaster recovery hold clearance.');
    }
    rec.disasterRecoveryHold = false;
    rec.disasterRecoveryClearedAt = new Date();
    rec.disasterRecoveryClearedBy = actor.userId;
    rec.lastEvidenceId = String(evidence._id);
    rec.nextRetryAt = null;
    rec.investigationNotes = trimmed;
    await rec.save();
    await this.audit({
      instructionId: rec.instructionId,
      action: 'DISASTER_RECOVERY_HOLD_CLEARED',
      priorState: 'DR_HOLD',
      resultingState: rec.recoveryState,
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      reason: trimmed,
    });
    return rec;
  }

  /** Scoped emergency suspension & authorized resumption. */
  async suspendScope(
    actor: CurrentUserPayload,
    scopeType: SuspensionScopeType,
    scopeKey: string,
    reason: string,
  ): Promise<PayoutSuspensionScopeDocument> {
    this.assertSuperAdmin(actor);
    const key = scopeKey?.trim();
    const note = reason?.trim();
    if (!key || !note || note.length < 10) {
      throw new BadRequestException('Scope key and suspension reason (min 10 chars) are required.');
    }
    const existing = await this.suspensions.findOne({ scopeType, scopeKey: key, active: true }).exec();
    if (existing) return existing;
    const created = await this.suspensions.create({
      scopeType,
      scopeKey: key,
      active: true,
      reason: note,
      suspendedBy: actor.userId,
      suspendedAt: new Date(),
    });
    await this.raiseRecoveryAlert(
      `emergency_suspension:${scopeType}:${key}`,
      'EMERGENCY_SUSPENSION',
      'CRITICAL',
      scopeType === 'SERVICE_LOCATION' ? key : 'GLOBAL',
      `Emergency payout suspension activated for ${scopeType}:${key}.`,
    );
    if (this.outbox) {
      await this.outbox.createEvent('payout.suspension.activated', {
        scopeType,
        scopeKey: key,
        suspendedBy: actor.userId,
      });
    }
    return created;
  }

  async resumeScope(
    actor: CurrentUserPayload,
    scopeType: SuspensionScopeType,
    scopeKey: string,
    reason: string,
    options?: { requireIndependentReviewer?: boolean },
  ): Promise<PayoutSuspensionScopeDocument> {
    this.assertSuperAdmin(actor);
    if (actor.authenticatedAt || actor.reauthenticatedAt) {
      const ts = new Date(actor.reauthenticatedAt || actor.authenticatedAt!).getTime();
      if (!Number.isFinite(ts) || Date.now() - ts > 15 * 60 * 1000) {
        throw new ForbiddenException('Recent authentication is required to remove a financial suspension.');
      }
    }
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Resumption reason (min 10 chars) is required.');
    }
    const scope = await this.suspensions.findOne({ scopeType, scopeKey: scopeKey.trim(), active: true }).exec();
    if (!scope) throw new NotFoundException('Active suspension scope not found.');
    if (
      (scopeType === 'COMPANY' || options?.requireIndependentReviewer || process.env.REQUIRE_INDEPENDENT_SUSPENSION_RESUME === 'true') &&
      scope.suspendedBy === actor.userId
    ) {
      throw new ForbiddenException('Independent Super Admin review is required to lift this suspension.');
    }
    scope.active = false;
    scope.resumedBy = actor.userId;
    scope.resumedAt = new Date();
    scope.resumptionReason = note;
    await scope.save();
    if (this.outbox) {
      await this.outbox.createEvent('payout.suspension.resumed', {
        scopeType,
        scopeKey: scopeKey.trim(),
        resumedBy: actor.userId,
        note: 'Historical payouts are not auto-replayed upon suspension removal.',
      });
    }
    return scope;
  }

  async listSuspensions(actor: CurrentUserPayload, activeOnly = false) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Super Admin or Accountant authorization is required.');
    }
    return this.suspensions.find(activeOnly ? { active: true } : {}).sort({ suspendedAt: -1 }).limit(100).lean().exec();
  }

  async assertNotSuspended(
    ctx: {
      providerId?: string | null;
      fundingSourceReference?: string | null;
      method?: string | null;
      divisionId?: string | null;
      employeeProfileId?: string | null;
      beneficiaryId?: string | null;
      actionScope?: 'BENEFICIARY' | 'NEW_COMMITMENT' | 'EXTERNAL_DISPATCH' | 'COMMUNICATION_DELIVERY' | 'STATEMENT_IMPORT' | null;
    },
    session?: ClientSession,
  ): Promise<void> {
    const scopes: Array<{ scopeType: SuspensionScopeType; scopeKey: string }> = [
      { scopeType: 'COMPANY', scopeKey: 'COMPANY' },
      ...(ctx.providerId ? [{ scopeType: 'PROVIDER' as const, scopeKey: ctx.providerId }] : []),
      ...(ctx.fundingSourceReference ? [{ scopeType: 'FUNDING_SOURCE' as const, scopeKey: ctx.fundingSourceReference }] : []),
      ...(ctx.method ? [{ scopeType: 'PAYMENT_METHOD' as const, scopeKey: ctx.method }] : []),
      ...(ctx.divisionId ? [{ scopeType: 'SERVICE_LOCATION' as const, scopeKey: String(ctx.divisionId) }] : []),
      ...(ctx.employeeProfileId ? [{ scopeType: 'EMPLOYEE' as const, scopeKey: String(ctx.employeeProfileId) }] : []),
      ...(ctx.beneficiaryId ? [{ scopeType: 'BENEFICIARY' as const, scopeKey: String(ctx.beneficiaryId) }] : []),
      ...(ctx.actionScope ? [{ scopeType: ctx.actionScope, scopeKey: ctx.actionScope }] : []),
    ];
    const hit = await this.suspensions
      .findOne({
        active: true,
        $or: scopes,
      })
      .session(session ?? null)
      .lean()
      .exec();
    if (hit) {
      throw new ServiceUnavailableException(`Payout submissions suspended for ${hit.scopeType}:${hit.scopeKey}.`);
    }
  }

  /**
   * Full and partial authenticated reversal handling with cumulative amount ceiling and duplicate protection.
   * Preserves original successful payment records & journals.
   */
  async applyAuthenticatedReversal(
    instruction: PaymentInstructionDocument,
    settlement: SettlementDocument,
    input: {
      eventId: string;
      reversalAmountPaise?: number;
      reversalMode?: 'FULL' | 'PARTIAL';
      providerReversalId?: string;
      supportsPartialReversals?: boolean;
      evidenceReference: string;
    },
    session: ClientSession,
  ): Promise<{ isFullReversal: boolean; cumulativeReversedPaise: number; duplicate: boolean }> {
    const resolvedReversalAmount =
      input.reversalAmountPaise !== undefined
        ? input.reversalAmountPaise
        : input.reversalMode === 'FULL'
          ? instruction.amountPaise
          : undefined;
    if (
      resolvedReversalAmount === undefined ||
      !Number.isSafeInteger(resolvedReversalAmount) ||
      resolvedReversalAmount <= 0
    ) {
      throw new ConflictException('Authoritative reversal amount is missing or invalid; held for reconciliation.');
    }
    const isPartialRequest = resolvedReversalAmount < instruction.amountPaise || input.reversalMode === 'PARTIAL';
    if (isPartialRequest && input.supportsPartialReversals === false) {
      throw new ConflictException('Provider does not document partial reversal support; held for reconciliation.');
    }
    let rec = await this.records.findOne({ instructionId: String(instruction._id) }).session(session).exec();
    if (!rec) {
      [rec] = await this.records.create(
        [
          {
            instructionId: String(instruction._id),
            pickupId: String(instruction.pickupId),
            settlementId: String(instruction.settlementId),
            divisionId: String(instruction.divisionId),
            customerId: String(instruction.customerId),
            employeeProfileId: String(instruction.employeeProfileId),
            providerId: instruction.providerId || instruction.payoutProviderId || 'UNKNOWN',
            providerEnvironment: (instruction.payoutProviderEnvironment as 'SANDBOX' | 'PRODUCTION') || 'SANDBOX',
            fundingSourceReference: instruction.fundingSourceReference || 'UNKNOWN',
            originalOperationId: instruction.providerOperationId || instruction.idempotencyKey,
            method: instruction.method,
            amountPaise: instruction.amountPaise,
            currency: instruction.currency,
            failureCategory:
              resolvedReversalAmount === instruction.amountPaise ? 'REVERSED_FULL' : 'REVERSED_PARTIAL',
            submissionMayHaveOccurred: true,
            recoveryState: 'RECONCILIATION_REQUIRED',
            confirmedReversalPaise: 0,
            appliedReversalEventIds: [],
            appliedReversalIds: [],
          },
        ],
        { session, ordered: true },
      );
    }

    const appliedRevIds = rec.appliedReversalIds || [];
    if (
      rec.appliedReversalEventIds.includes(input.eventId) ||
      (input.providerReversalId && appliedRevIds.includes(input.providerReversalId))
    ) {
      return {
        isFullReversal: rec.confirmedReversalPaise === instruction.amountPaise,
        cumulativeReversedPaise: rec.confirmedReversalPaise,
        duplicate: true,
      };
    }

    const nextTotal = rec.confirmedReversalPaise + resolvedReversalAmount;
    if (nextTotal > instruction.amountPaise) {
      rec.recoveryState = 'RECONCILIATION_REQUIRED';
      rec.lastErrorCode = 'CUMULATIVE_REVERSAL_EXCEEDS_ORIGINAL_PAYMENT';
      await rec.save({ session });
      throw new ConflictException('Cumulative reversals cannot exceed the original payment amount.');
    }

    const isFull = nextTotal === instruction.amountPaise;
    const prior = rec.recoveryState;
    rec.confirmedReversalPaise = nextTotal;
    rec.appliedReversalEventIds.push(input.eventId);
    if (input.providerReversalId) {
      rec.appliedReversalIds = [...appliedRevIds, input.providerReversalId];
    }
    rec.failureCategory = isFull ? 'REVERSED_FULL' : 'REVERSED_PARTIAL';
    rec.recoveryState = 'RECONCILIATION_REQUIRED';
    rec.financialExceptionReason = 'REVERSAL_COMPENSATING_ACCOUNTING_PENDING';
    await rec.save({ session });

    // Preserve original financial history; update payoutStatus / instruction state cleanly
    settlement.payoutStatus = PayoutStatus.REVERSED;
    await settlement.save({ session });
    instruction.state = isFull ? 'REVERSED' : 'RECONCILIATION_REQUIRED';
    instruction.dispatchBlockReason = isFull
      ? 'PROVIDER_REVERSAL_REQUIRES_ACCOUNTING_RECONCILIATION'
      : 'PARTIAL_REVERSAL_REQUIRES_ACCOUNTING_RECONCILIATION';
    await instruction.save({ session });

    await this.audit(
      {
        instructionId: String(instruction._id),
        action: isFull ? 'FULL_REVERSAL_RECORDED' : 'PARTIAL_REVERSAL_RECORDED',
        priorState: prior,
        resultingState: rec.recoveryState,
        actorId: 'SYSTEM',
        actorRole: 'SYSTEM',
        reason: `Authenticated reversal of ${resolvedReversalAmount} paise (cumulative ${nextTotal}/${instruction.amountPaise} paise, ref: ${input.evidenceReference})`,
      },
      session,
    );

    if (this.outbox) {
      await this.outbox.createEvent(
        'payout.reversal.recorded',
        {
          instructionId: String(instruction._id),
          pickupId: String(instruction.pickupId),
          isFullReversal: isFull,
          reversalAmountPaise: resolvedReversalAmount,
          cumulativeReversedPaise: nextTotal,
          financialExceptionReason: rec.financialExceptionReason,
        },
        session,
      );
    }

    return { isFullReversal: isFull, cumulativeReversedPaise: nextTotal, duplicate: false };
  }

  /** Operational investigation & escalation workflow. */
  async investigateRecovery(
    actor: CurrentUserPayload,
    recoveryId: string,
    action: 'OPEN' | 'ESCALATE' | 'CLOSE',
    notes: string,
  ): Promise<PayoutRecoveryRecordDocument> {
    this.assertSuperAdmin(actor);
    const trimmed = notes?.trim();
    if (!trimmed || trimmed.length < 10) {
      throw new BadRequestException('Investigation notes (min 10 chars) are required.');
    }
    const rec = await this.records.findById(recoveryId).exec();
    if (!rec) throw new NotFoundException('Recovery record not found.');
    const prior = rec.investigationStatus;
    rec.investigationStatus = action === 'OPEN' ? 'OPEN' : action === 'ESCALATE' ? 'ESCALATED' : 'CLOSED';
    rec.assignedInvestigatorId = actor.userId;
    rec.investigationNotes = trimmed;
    await rec.save();
    await this.audit({
      instructionId: rec.instructionId,
      action: `INVESTIGATION_${action}`,
      priorState: prior,
      resultingState: rec.investigationStatus,
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      reason: trimmed,
    });
    return rec;
  }

  async listRecoveryQueue(actor: CurrentUserPayload, state?: PayoutRecoveryState, divisionId?: string) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Super Admin or Accountant authorization is required.');
    }
    const filter: Record<string, unknown> = state ? { recoveryState: state } : {};
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && divisionId) {
      filter.divisionId = divisionId;
    }
    return this.records.find(filter).sort({ updatedAt: -1 }).limit(100).lean().exec();
  }

  /** Truthful customer-facing payment status without leaking internal secrets or inventing ETAs. */
  async getCustomerTruthfulPaymentStatus(customerId: string, pickupId: string) {
    const instruction = await this.instructions
      .findOne({ pickupId })
      .select('customerId method amountPaise currency state maskedDestination confirmedAt')
      .lean()
      .exec();
    const settlement = await this.settlements
      .findOne({ pickupId })
      .select('type amount status payoutStatus payoutConfirmedAt upiReference')
      .lean()
      .exec();
    if (!instruction || String(instruction.customerId) !== customerId) {
      throw new NotFoundException('Payment record not found.');
    }
    const rec = await this.records
      .findOne({ instructionId: String(instruction._id) })
      .select('recoveryState confirmedReversalPaise')
      .lean()
      .exec();

    let customerStatus:
      | 'PENDING'
      | 'SUCCESSFUL'
      | 'UNSUCCESSFUL'
      | 'UNDER_INVESTIGATION'
      | 'PARTIALLY_REVERSED'
      | 'REVERSED' = 'PENDING';
    if (rec && rec.confirmedReversalPaise > 0 && rec.confirmedReversalPaise < instruction.amountPaise) {
      customerStatus = 'PARTIALLY_REVERSED';
    } else if (instruction.state === 'REVERSED' || settlement?.payoutStatus === PayoutStatus.REVERSED) {
      customerStatus = 'REVERSED';
    } else if (instruction.state === 'SUCCESSFUL' && settlement?.payoutStatus === PayoutStatus.CONFIRMED) {
      customerStatus = 'SUCCESSFUL';
    } else if (instruction.state === 'DEFINITIVELY_FAILED') {
      customerStatus = 'UNSUCCESSFUL';
    } else if (
      instruction.state === 'UNKNOWN_OUTCOME' ||
      instruction.state === 'RECONCILIATION_REQUIRED' ||
      rec?.recoveryState === 'DEAD_LETTER' ||
      rec?.recoveryState === 'RECONCILIATION_REQUIRED' ||
      rec?.recoveryState === 'ELIGIBLE_FOR_INTERNAL_RETRY'
    ) {
      customerStatus = 'UNDER_INVESTIGATION';
    }

    return {
      pickupId,
      method: instruction.method,
      amountPaise: instruction.amountPaise,
      currency: instruction.currency,
      maskedDestination: instruction.maskedDestination,
      paymentStatus: customerStatus,
      confirmedAt: customerStatus === 'SUCCESSFUL' ? instruction.confirmedAt || null : null,
      providerReference: customerStatus === 'SUCCESSFUL' ? settlement?.upiReference || null : null,
      confirmedReversalPaise: rec?.confirmedReversalPaise || 0,
      pendingInternalFinalization: rec?.recoveryState === 'ELIGIBLE_FOR_INTERNAL_RETRY',
    };
  }
}
