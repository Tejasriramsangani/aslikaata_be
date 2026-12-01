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
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { FinancialPostingService } from '../operations/financial-posting.service.js';
import { OutboxService } from '../outbox/outbox.service.js';
import {
  PaymentInstruction,
  type PaymentInstructionDocument,
  PayoutEvidenceInbox,
  type PayoutEvidenceInboxDocument,
} from './payment-authorization.schema.js';
import { PayoutRecoveryService } from './payout-recovery.service.js';
import { FinancialSecurityService } from './financial-security.service.js';
import {
  type FinancialExceptionCategory,
  type FinancialExceptionSeverity,
  type FinancialExceptionStatus,
  PayoutFinancialException,
  type PayoutFinancialExceptionDocument,
  PayoutFinancialExceptionEvent,
  type PayoutFinancialExceptionEventDocument,
} from './payout-exception.schema.js';

const ALLOWED_COMPENSATION_ACCOUNTS = new Set([
  'REVERSAL_CLEARING',
  'PICKUP_PAYABLES',
  'FINANCIAL_SUSPENSE',
  'BANK',
  'PROVIDER_HELD_FUNDS',
  'PAYOUT_FEE_EXPENSE',
  'VERIFICATION_FEE_EXPENSE',
  'BANK_CHARGES_EXPENSE',
  'UPI_CLEARING',
  'PAYMENT_CLEARING',
]);

@Injectable()
export class PayoutFinancialExceptionService {
  constructor(
    @InjectModel(PayoutFinancialException.name) private readonly exceptions: Model<PayoutFinancialExceptionDocument>,
    @InjectModel(PayoutFinancialExceptionEvent.name) private readonly events: Model<PayoutFinancialExceptionEventDocument>,
    @InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>,
    private readonly posting: FinancialPostingService,
    private readonly transactions: TransactionRunner,
    private readonly outbox: OutboxService,
    @Optional() private readonly recovery?: PayoutRecoveryService,
    @Optional() @InjectModel(PayoutEvidenceInbox.name) private readonly inbox?: Model<PayoutEvidenceInboxDocument>,
    @Optional() private readonly financialSecurity?: FinancialSecurityService,
  ) {}

  /** Canonical integer-paise customer obligation & available repayment calculator (never double-counts). */
  computeObligationSummary(input: {
    approvedPurchasePaise: number;
    originalConfirmedPaise: number;
    confirmedReversedPaise: number;
    confirmedReplacementPaise: number;
    activeRepaymentCommitmentPaise: number;
  }): {
    effectivePaidPaise: number;
    outstandingObligationPaise: number;
    availableAdditionalRepaymentPaise: number;
  } {
    if (
      input.confirmedReversedPaise > input.originalConfirmedPaise ||
      input.approvedPurchasePaise < 0 ||
      input.activeRepaymentCommitmentPaise < 0
    ) {
      throw new ConflictException('Inconsistent financial obligation figures; manual reconciliation required.');
    }
    const effectivePaidPaise =
      input.originalConfirmedPaise - input.confirmedReversedPaise + input.confirmedReplacementPaise;
    const outstandingObligationPaise = input.approvedPurchasePaise - effectivePaidPaise;
    if (outstandingObligationPaise < 0) {
      throw new ConflictException('Effective payments exceed approved purchase obligation; overpayment exception required.');
    }
    const availableAdditionalRepaymentPaise = outstandingObligationPaise - input.activeRepaymentCommitmentPaise;
    if (availableAdditionalRepaymentPaise < 0) {
      throw new ConflictException('Active repayment commitments exceed outstanding obligation.');
    }
    return {
      effectivePaidPaise,
      outstandingObligationPaise,
      availableAdditionalRepaymentPaise,
    };
  }

  private assertFinanceOrAdmin(actor: CurrentUserPayload): void {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Super Admin or Accountant authorization is required.');
    }
  }

  private assertReadableRole(actor: CurrentUserPayload): void {
    if (
      actor.staffRole !== StaffRole.SUPER_ADMIN &&
      actor.staffRole !== StaffRole.ACCOUNTANT &&
      actor.staffRole !== StaffRole.DISPATCHER
    ) {
      throw new ForbiddenException('Authorized staff role is required.');
    }
  }

  private async recordAudit(
    input: {
      exceptionId: string;
      action: string;
      priorStatus: string;
      resultingStatus: string;
      actorId: string;
      actorRole: string;
      reason: string;
      evidenceReferences?: string[];
    },
    session?: ClientSession,
  ): Promise<void> {
    await this.events.create(
      [
        {
          correlationKey: `${input.action}:${randomUUID()}`,
          exceptionId: input.exceptionId,
          action: input.action,
          priorStatus: input.priorStatus,
          resultingStatus: input.resultingStatus,
          actorId: input.actorId,
          actorRole: input.actorRole,
          reason: input.reason,
          evidenceReferences: input.evidenceReferences || [],
          occurredAt: new Date(),
        },
      ],
      session ? { session, ordered: true } : { ordered: true },
    );
  }

  /** Idempotent exception creation & material conflict preservation. */
  async createOrUpdateException(
    input: {
      exceptionKey: string;
      category: FinancialExceptionCategory;
      severity?: FinancialExceptionSeverity;
      divisionId: string;
      pickupId?: string | null;
      customerId?: string | null;
      employeeProfileId?: string | null;
      instructionId?: string | null;
      settlementId?: string | null;
      originalOperationId?: string | null;
      providerId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      fundingContextId?: string | null;
      amountPaise: number;
      effectivePaidPaise?: number;
      confirmedReversedPaise?: number;
      previouslyReplacedPaise?: number;
      activeRepaymentCommitmentPaise?: number;
      nonExecutionConfirmed?: boolean;
      originalOperationLocked?: boolean;
      evidenceReference: string;
      isMaterialConflict?: boolean;
      reason: string;
    },
    session?: ClientSession,
  ): Promise<PayoutFinancialExceptionDocument> {
    const existing = await this.exceptions
      .findOne({ exceptionKey: input.exceptionKey })
      .session(session ?? null)
      .exec();
    if (existing) {
      const priorStatus = existing.status;
      const isNewEvidence = !existing.evidenceReferences.includes(input.evidenceReference);
      if (isNewEvidence) {
        existing.evidenceReferences.push(input.evidenceReference);
        if (input.isMaterialConflict) {
          existing.conflictingEvidenceCount += 1;
          if (existing.status === 'RESOLVED') {
            existing.status = 'RECONCILIATION_REQUIRED';
          }
        }
        await existing.save(session ? { session } : undefined);
        await this.recordAudit(
          {
            exceptionId: String(existing._id),
            action: input.isMaterialConflict ? 'MATERIAL_CONFLICT_RECORDED' : 'EVIDENCE_ATTACHED',
            priorStatus,
            resultingStatus: existing.status,
            actorId: 'SYSTEM',
            actorRole: 'SYSTEM',
            reason: input.reason,
            evidenceReferences: [input.evidenceReference],
          },
          session,
        );
      }
      return existing;
    }

    const effectivePaid = input.effectivePaidPaise ?? 0;
    const confirmedReversed = input.confirmedReversedPaise ?? 0;
    const previouslyReplaced = input.previouslyReplacedPaise ?? 0;
    const outstanding = Math.max(0, input.amountPaise - effectivePaid - previouslyReplaced);

    const [created] = await this.exceptions.create(
      [
        {
          exceptionKey: input.exceptionKey,
          category: input.category,
          severity: input.severity ?? 'REVIEW_REQUIRED',
          status: 'OPEN',
          divisionId: input.divisionId,
          pickupId: input.pickupId || null,
          customerId: input.customerId || null,
          employeeProfileId: input.employeeProfileId || null,
          instructionId: input.instructionId || null,
          settlementId: input.settlementId || null,
          originalOperationId: input.originalOperationId || null,
          providerId: input.providerId,
          providerEnvironment: input.providerEnvironment,
          fundingContextId: input.fundingContextId || null,
          amountPaise: input.amountPaise,
          currency: 'INR',
          effectivePaidPaise: effectivePaid,
          confirmedReversedPaise: confirmedReversed,
          fundsReturnedPaise: 0,
          previouslyReplacedPaise: previouslyReplaced,
          activeRepaymentCommitmentPaise: input.activeRepaymentCommitmentPaise ?? 0,
          outstandingObligationPaise: outstanding,
          nonExecutionConfirmed: Boolean(input.nonExecutionConfirmed),
          originalOperationLocked: Boolean(input.originalOperationLocked),
          evidenceReferences: [input.evidenceReference],
          appliedFundsReturnRefs: [],
          conflictingEvidenceCount: input.isMaterialConflict ? 1 : 0,
        },
      ],
      session ? { session, ordered: true } : { ordered: true },
    );

    await this.recordAudit(
      {
        exceptionId: String(created!._id),
        action: 'EXCEPTION_CREATED',
        priorStatus: 'NONE',
        resultingStatus: 'OPEN',
        actorId: 'SYSTEM',
        actorRole: 'SYSTEM',
        reason: input.reason,
        evidenceReferences: [input.evidenceReference],
      },
      session,
    );

    await this.outbox.createEvent(
      'payout.exception.created',
      {
        exceptionId: String(created!._id),
        exceptionKey: input.exceptionKey,
        category: input.category,
        severity: created!.severity,
        divisionId: input.divisionId,
        instructionId: input.instructionId || null,
      },
      session,
    );

    return created!;
  }

  async listExceptions(
    actor: CurrentUserPayload,
    filter: {
      divisionId?: string;
      category?: FinancialExceptionCategory;
      status?: FinancialExceptionStatus;
      severity?: FinancialExceptionSeverity;
    } = {},
  ) {
    this.assertReadableRole(actor);
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && !filter.divisionId) {
      throw new ForbiddenException('Service Location scope is required for non-Super-Admin financial exception queries.');
    }
    const query: Record<string, unknown> = {};
    if (filter.divisionId) query.divisionId = filter.divisionId;
    if (filter.category) query.category = filter.category;
    if (filter.status) query.status = filter.status;
    if (filter.severity) query.severity = filter.severity;
    return this.exceptions.find(query).sort({ updatedAt: -1 }).limit(100).lean().exec();
  }

  async getExceptionDetails(actor: CurrentUserPayload, exceptionId: string, scopedDivisionId?: string) {
    this.assertReadableRole(actor);
    const exc = await this.exceptions.findById(exceptionId).lean().exec();
    if (!exc) throw new NotFoundException('Financial exception not found.');
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && scopedDivisionId && String(exc.divisionId) !== scopedDivisionId) {
      throw new ForbiddenException('Cross-location exception access is prohibited.');
    }
    const history = await this.events.find({ exceptionId }).sort({ occurredAt: 1 }).lean().exec();
    const isReversal =
      exc.category === 'PARTIAL_REVERSAL' ||
      exc.category === 'FULL_REVERSAL' ||
      exc.category === 'PAYOUT_REVERSAL_PENDING_COMPENSATION';
    const maxRepaymentEligiblePaise = Math.max(
      0,
      exc.amountPaise - exc.effectivePaidPaise - exc.previouslyReplacedPaise - (exc.activeRepaymentCommitmentPaise || 0),
    );
    const canInvestigate =
      (actor.staffRole === StaffRole.SUPER_ADMIN || actor.staffRole === StaffRole.ACCOUNTANT) &&
      exc.status !== 'RESOLVED';
    const canRequestRepayment =
      canInvestigate &&
      exc.category !== 'EXTERNAL_PAYMENT_OUTCOME_UNKNOWN' &&
      exc.conflictingEvidenceCount === 0 &&
      exc.originalOperationLocked === true &&
      (exc.nonExecutionConfirmed || exc.fundsReturnedPaise > 0 || exc.reversalCompensationCompleted) &&
      (!isReversal || exc.reversalCompensationCompleted) &&
      maxRepaymentEligiblePaise > 0 &&
      !exc.replacementInstructionId;
    const canApproveRepayment =
      actor.staffRole === StaffRole.SUPER_ADMIN &&
      exc.status === 'AWAITING_APPROVAL' &&
      Boolean(exc.repaymentRequestedBy) &&
      exc.repaymentRequestedBy !== actor.userId &&
      !exc.replacementInstructionId &&
      !exc.approvalConsumedAt;
    const canApproveCompensation =
      canInvestigate &&
      exc.status === 'AWAITING_APPROVAL' &&
      Boolean(exc.proposedBy) &&
      exc.proposedBy !== actor.userId;
    return {
      exception: exc,
      history,
      obligationSummary: {
        originalAmountPaise: exc.amountPaise,
        effectivePaidPaise: exc.effectivePaidPaise,
        confirmedReversedPaise: exc.confirmedReversedPaise,
        fundsReturnedPaise: exc.fundsReturnedPaise,
        previouslyReplacedPaise: exc.previouslyReplacedPaise,
        activeRepaymentCommitmentPaise: exc.activeRepaymentCommitmentPaise || 0,
        outstandingObligationPaise: exc.outstandingObligationPaise,
        maxRepaymentEligiblePaise,
      },
      allowedActions: {
        canInvestigate,
        canEscalate: canInvestigate,
        canRecordFundsReturn: canInvestigate && isReversal && exc.fundsReturnedPaise < exc.confirmedReversedPaise,
        canProposeCompensation: canInvestigate && exc.status !== 'AWAITING_APPROVAL',
        canApproveCompensation,
        canRequestRepayment,
        canApproveRepayment,
        canRejectRepayment: canApproveRepayment,
        canClose: canInvestigate && exc.outstandingObligationPaise === 0,
      },
    };
  }

  async assignInvestigator(
    actor: CurrentUserPayload,
    exceptionId: string,
    investigatorId: string,
    scopedDivisionId?: string,
  ): Promise<PayoutFinancialExceptionDocument> {
    this.assertFinanceOrAdmin(actor);
    if (!investigatorId?.trim()) {
      throw new BadRequestException('Target investigatorId is required.');
    }
    const exc = await this.exceptions.findById(exceptionId).exec();
    if (!exc) throw new NotFoundException('Financial exception not found.');
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && scopedDivisionId && String(exc.divisionId) !== scopedDivisionId) {
      throw new ForbiddenException('Cross-location exception access is prohibited.');
    }
    if (exc.status === 'RESOLVED') {
      throw new ConflictException('Closed exception cannot be reassigned.');
    }
    const prior = exc.status;
    exc.assignedInvestigatorId = investigatorId.trim();
    if (exc.status === 'OPEN') exc.status = 'UNDER_INVESTIGATION';
    await exc.save();
    await this.recordAudit({
      exceptionId: String(exc._id),
      action: 'INVESTIGATOR_ASSIGNED',
      priorStatus: prior,
      resultingStatus: exc.status,
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ACCOUNTANT',
      reason: `Assigned investigator ${investigatorId.trim()}`,
    });
    return exc;
  }

  async rejectControlledRepayment(
    actor: CurrentUserPayload,
    exceptionId: string,
    reason: string,
  ): Promise<PayoutFinancialExceptionDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required to reject controlled repayment.');
    }
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Rejection reason (min 10 chars) is required.');
    }
    const exc = await this.exceptions.findById(exceptionId).exec();
    if (!exc) throw new NotFoundException('Financial exception not found.');
    if (exc.status !== 'AWAITING_APPROVAL' || !exc.repaymentRequestedBy || !exc.requestedRepaymentPaise) {
      throw new ConflictException('No pending controlled repayment request found.');
    }
    if (exc.repaymentRequestedBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation prohibits rejecting your own repayment request.');
    }
    const prior = exc.status;
    exc.status = 'UNDER_INVESTIGATION';
    exc.requestedRepaymentPaise = null;
    exc.repaymentRequestedBy = null;
    await exc.save();
    await this.recordAudit({
      exceptionId: String(exc._id),
      action: 'REPAYMENT_REJECTED',
      priorStatus: prior,
      resultingStatus: exc.status,
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      reason: note,
    });
    await this.outbox.createEvent('payout.exception.repayment_rejected', {
      exceptionId: String(exc._id),
      rejectedBy: actor.userId,
      reason: note,
    });
    return exc;
  }

  async investigateException(
    actor: CurrentUserPayload,
    exceptionId: string,
    notes: string,
    scopedDivisionId?: string,
  ): Promise<PayoutFinancialExceptionDocument> {
    this.assertFinanceOrAdmin(actor);
    const trimmed = notes?.trim();
    if (!trimmed || trimmed.length < 10) {
      throw new BadRequestException('Investigation findings (min 10 chars) are required.');
    }
    const exc = await this.exceptions.findById(exceptionId).exec();
    if (!exc) throw new NotFoundException('Financial exception not found.');
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && scopedDivisionId && String(exc.divisionId) !== scopedDivisionId) {
      throw new ForbiddenException('Cross-location exception access is prohibited.');
    }
    if (exc.status === 'RESOLVED') {
      throw new ConflictException('Closed exception cannot be modified without reopening.');
    }
    const prior = exc.status;
    exc.status = 'UNDER_INVESTIGATION';
    exc.assignedInvestigatorId = actor.userId;
    exc.investigationNotes = trimmed;
    exc.lastInvestigatedAt = new Date();
    await exc.save();
    await this.recordAudit({
      exceptionId: String(exc._id),
      action: 'EXCEPTION_INVESTIGATED',
      priorStatus: prior,
      resultingStatus: exc.status,
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ACCOUNTANT',
      reason: trimmed,
    });
    return exc;
  }

  async escalateException(
    actor: CurrentUserPayload,
    exceptionId: string,
    severity: FinancialExceptionSeverity,
    reason: string,
  ): Promise<PayoutFinancialExceptionDocument> {
    this.assertFinanceOrAdmin(actor);
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Escalation reason (min 10 chars) is required.');
    }
    const exc = await this.exceptions.findById(exceptionId).exec();
    if (!exc) throw new NotFoundException('Financial exception not found.');
    const prior = exc.status;
    exc.severity = severity;
    await exc.save();
    await this.recordAudit({
      exceptionId: String(exc._id),
      action: 'EXCEPTION_ESCALATED',
      priorStatus: prior,
      resultingStatus: exc.status,
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ACCOUNTANT',
      reason: `Escalated to ${severity}: ${note}`,
    });
    await this.outbox.createEvent('payout.exception.escalated', {
      exceptionId: String(exc._id),
      severity,
      divisionId: String(exc.divisionId),
    });
    return exc;
  }

  /** Independently recognize company funds returned on reversal (separate from obligation restoration). */
  async recordFundsReturn(
    actor: CurrentUserPayload,
    exceptionId: string,
    input: {
      returnAmountPaise: number;
      returnReference: string;
      evidenceReference: string;
      creditTargetAccountCode: 'BANK' | 'PROVIDER_HELD_FUNDS';
    },
  ): Promise<PayoutFinancialExceptionDocument> {
    this.assertFinanceOrAdmin(actor);
    if (!Number.isSafeInteger(input.returnAmountPaise) || input.returnAmountPaise <= 0) {
      throw new BadRequestException('Funds-return amount must be positive integer paise.');
    }
    if (!input.returnReference?.trim() || !input.evidenceReference?.trim()) {
      throw new ConflictException('Authoritative returnReference and evidenceReference are required.');
    }
    return this.transactions.runInTransaction(async (session) => {
      const exc = await this.exceptions.findById(exceptionId).session(session).exec();
      if (!exc) throw new NotFoundException('Financial exception not found.');
      const ref = input.returnReference.trim();
      exc.appliedFundsReturnRefs = exc.appliedFundsReturnRefs || [];
      if (exc.appliedFundsReturnRefs.includes(ref)) {
        return exc;
      }
      const nextReturned = exc.fundsReturnedPaise + input.returnAmountPaise;
      if (nextReturned > exc.confirmedReversedPaise) {
        throw new ConflictException('Funds return cannot exceed confirmed reversed amount.');
      }
      if (!this.inbox) {
        throw new ServiceUnavailableException('PayoutEvidenceInbox is required to verify authoritative funds-return evidence.');
      }
      const ev = await this.inbox
        .findOne({
          providerId: exc.providerId,
          environment: exc.providerEnvironment,
          evidenceReference: input.evidenceReference.trim(),
          authenticationResult: 'AUTHENTICATED',
        })
        .session(session)
        .lean()
        .exec();
      if (
        !ev ||
        (ev.amountPaise !== undefined && ev.amountPaise !== input.returnAmountPaise) ||
        (ev.currency && ev.currency !== 'INR') ||
        (Array.isArray(ev.conflictingEvidenceFingerprints) && ev.conflictingEvidenceFingerprints.length > 0) ||
        (exc.instructionId && ev.instructionId && String(ev.instructionId) !== String(exc.instructionId))
      ) {
        throw new ConflictException('Funds-return evidence does not resolve to authenticated provider evidence matching amount and context.');
      }

      const location = String(exc.divisionId);
      const bankOrHeldId = await this.posting.accountId(input.creditTargetAccountCode, location, session);
      const reversalClearingId = await this.posting.accountId('REVERSAL_CLEARING', location, session);
      await this.posting.post(
        {
          currency: 'INR',
          sourceType: 'PAYOUT_FUNDS_RETURN',
          sourceId: `${String(exc._id)}:${ref}`,
          postingType: 'REVERSAL_FUNDS_RETURN',
          idempotencyKey: `funds-return:${String(exc._id)}:${ref}`,
          divisionId: location,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'ACCOUNTANT',
          effectiveAt: new Date(),
          lines: [
            {
              accountId: bankOrHeldId,
              debitPaise: input.returnAmountPaise,
              creditPaise: 0,
              serviceLocationId: location,
              memo: `Company funds returned (${ref})`,
            },
            {
              accountId: reversalClearingId,
              debitPaise: 0,
              creditPaise: input.returnAmountPaise,
              serviceLocationId: location,
              memo: `Clear reversal clearing (${ref})`,
            },
          ],
        },
        session,
      );

      const prior = exc.status;
      exc.fundsReturnedPaise = nextReturned;
      exc.appliedFundsReturnRefs.push(ref);
      if (!exc.evidenceReferences.includes(input.evidenceReference.trim())) {
        exc.evidenceReferences.push(input.evidenceReference.trim());
      }
      await exc.save({ session });
      if (exc.pickupId && nextReturned === exc.confirmedReversedPaise) {
        await this.financialSecurity?.transitionExposureState(`pickup:${String(exc.pickupId)}`, 'RETURNED_FUNDS_RELEASED', session);
      }

      await this.recordAudit(
        {
          exceptionId: String(exc._id),
          action: 'FUNDS_RETURN_RECOGNIZED',
          priorStatus: prior,
          resultingStatus: exc.status,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'ACCOUNTANT',
          reason: `Recognized funds return of ${input.returnAmountPaise} paise (ref: ${ref})`,
          evidenceReferences: [input.evidenceReference.trim()],
        },
        session,
      );
      await this.outbox.createEvent(
        'payout.exception.funds_returned',
        { exceptionId: String(exc._id), returnAmountPaise: input.returnAmountPaise, returnReference: ref },
        session,
      );
      return exc;
    });
  }

  /** Controlled compensating journal with strict maker-checker approval (never edits finalized journals). */
  async proposeCompensation(
    actor: CurrentUserPayload,
    exceptionId: string,
    input: {
      compensationType: 'SUSPENSE_RECLASSIFICATION' | 'FEE_CORRECTION' | 'DUPLICATE_POSTING_CORRECTION' | 'REVERSAL_COMPENSATION';
      amountPaise: number;
      debitAccountCode: string;
      creditAccountCode: string;
      evidenceReference?: string;
      reason: string;
    },
  ): Promise<PayoutFinancialExceptionDocument> {
    this.assertFinanceOrAdmin(actor);
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new BadRequestException('Compensation amount must be positive integer paise.');
    }
    if (
      !ALLOWED_COMPENSATION_ACCOUNTS.has(input.debitAccountCode) ||
      !ALLOWED_COMPENSATION_ACCOUNTS.has(input.creditAccountCode) ||
      input.debitAccountCode === input.creditAccountCode
    ) {
      throw new BadRequestException('Compensation requires distinct approved chart-of-accounts codes.');
    }
    const exc = await this.exceptions.findById(exceptionId).exec();
    if (!exc) throw new NotFoundException('Financial exception not found.');
    if (input.amountPaise > exc.amountPaise) {
      throw new ConflictException('Compensation amount cannot exceed remaining correctable exception amount.');
    }
    if (!input.evidenceReference?.trim()) {
      throw new ConflictException('Authoritative supporting evidenceReference is required for financial compensation.');
    }
    if (!this.inbox) {
      throw new ServiceUnavailableException('PayoutEvidenceInbox is required to verify compensation evidence.');
    }
    const ev = await this.inbox
      .findOne({
        providerId: exc.providerId,
        environment: exc.providerEnvironment,
        evidenceReference: input.evidenceReference.trim(),
        authenticationResult: 'AUTHENTICATED',
      })
      .lean()
      .exec();
    if (
      !ev ||
      (ev.currency && ev.currency !== 'INR') ||
      (Array.isArray(ev.conflictingEvidenceFingerprints) && ev.conflictingEvidenceFingerprints.length > 0) ||
      (ev.amountPaise !== undefined && ev.amountPaise < input.amountPaise)
    ) {
      throw new ConflictException('Compensation evidenceReference does not resolve to authenticated non-conflicting evidence.');
    }
    exc.compensationEvidenceReference = input.evidenceReference.trim();
    const prior = exc.status;
    exc.proposedCompensationType = input.compensationType;
    exc.proposedCompensationPaise = input.amountPaise;
    exc.proposedCompensationDebitCode = input.debitAccountCode;
    exc.proposedCompensationCreditCode = input.creditAccountCode;
    exc.proposedBy = actor.userId;
    exc.status = 'AWAITING_APPROVAL';
    await exc.save();
    await this.recordAudit({
      exceptionId: String(exc._id),
      action: 'COMPENSATION_PROPOSED',
      priorStatus: prior,
      resultingStatus: exc.status,
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ACCOUNTANT',
      reason: input.reason,
    });
    return exc;
  }

  async approveAndPostCompensation(
    actor: CurrentUserPayload,
    exceptionId: string,
    notes: string,
  ): Promise<{ exception: PayoutFinancialExceptionDocument; journalId: string }> {
    this.assertFinanceOrAdmin(actor);
    return this.transactions.runInTransaction(async (session) => {
      const exc = await this.exceptions.findById(exceptionId).session(session).exec();
      if (!exc) throw new NotFoundException('Financial exception not found.');
      if (exc.status !== 'AWAITING_APPROVAL' || !exc.proposedBy || !exc.proposedCompensationPaise) {
        throw new ConflictException('No pending compensation proposal found on this exception.');
      }
      if (exc.proposedBy === actor.userId) {
        throw new ForbiddenException('Maker-checker separation prohibits approving your own compensation proposal.');
      }

      const location = String(exc.divisionId);
      const debitId = await this.posting.accountId(exc.proposedCompensationDebitCode!, location, session);
      const creditId = await this.posting.accountId(exc.proposedCompensationCreditCode!, location, session);
      const journal = await this.posting.post(
        {
          currency: 'INR',
          sourceType: 'PAYOUT_EXCEPTION_COMPENSATION',
          sourceId: `${String(exc._id)}:${exc.proposedCompensationType}`,
          postingType: exc.proposedCompensationType!,
          idempotencyKey: `exception-comp:${String(exc._id)}:${exc.proposedCompensationType}:${exc.proposedCompensationPaise}`,
          divisionId: location,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'SUPER_ADMIN',
          effectiveAt: new Date(),
          lines: [
            {
              accountId: debitId,
              debitPaise: exc.proposedCompensationPaise,
              creditPaise: 0,
              serviceLocationId: location,
              memo: `Approved compensation (${exc.proposedCompensationType})`,
            },
            {
              accountId: creditId,
              debitPaise: 0,
              creditPaise: exc.proposedCompensationPaise,
              serviceLocationId: location,
              memo: `Approved compensation offset (${exc.proposedCompensationType})`,
            },
          ],
        },
        session,
      );

      const prior = exc.status;
      exc.status = 'INTERNAL_CORRECTION_COMPLETED';
      exc.journalId = String(journal!._id);
      if (exc.proposedCompensationType === 'REVERSAL_COMPENSATION') {
        exc.reversalCompensationCompleted = true;
      }
      await exc.save({ session });

      await this.recordAudit(
        {
          exceptionId: String(exc._id),
          action: 'COMPENSATION_APPROVED_AND_POSTED',
          priorStatus: prior,
          resultingStatus: exc.status,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'SUPER_ADMIN',
          reason: notes,
        },
        session,
      );
      await this.outbox.createEvent(
        'payout.exception.compensation_posted',
        { exceptionId: String(exc._id), journalId: String(journal!._id), amountPaise: exc.proposedCompensationPaise },
        session,
      );
      return { exception: exc, journalId: String(journal!._id) };
    });
  }

  /** Controlled repayment eligibility, maker-checker request/approval, and atomic single-use consumption. */
  async requestControlledRepayment(
    actor: CurrentUserPayload,
    exceptionId: string,
    input: {
      requestedAmountPaise: number;
      evidenceReference: string;
      beneficiaryVersion: number;
      destinationSnapshot: string;
      reason: string;
    },
  ): Promise<PayoutFinancialExceptionDocument> {
    this.assertFinanceOrAdmin(actor);
    if (!Number.isSafeInteger(input.requestedAmountPaise) || input.requestedAmountPaise <= 0) {
      throw new BadRequestException('Requested repayment amount must be positive integer paise.');
    }
    const exc = await this.exceptions.findById(exceptionId).exec();
    if (!exc) throw new NotFoundException('Financial exception not found.');
    if (exc.category === 'EXTERNAL_PAYMENT_OUTCOME_UNKNOWN') {
      throw new ConflictException('Cannot request repayment while original external payout outcome is uncertain.');
    }
    if (exc.conflictingEvidenceCount > 0) {
      throw new ConflictException('Unresolved conflicting evidence blocks repayment request.');
    }
    if (
      (exc.category === 'PAYOUT_REVERSAL_PENDING_COMPENSATION' || exc.category === 'PARTIAL_REVERSAL' || exc.category === 'FULL_REVERSAL') &&
      !exc.reversalCompensationCompleted
    ) {
      throw new ConflictException('Reversal compensation must be completed before requesting repayment.');
    }
    if (!exc.nonExecutionConfirmed && exc.fundsReturnedPaise <= 0 && !exc.reversalCompensationCompleted) {
      throw new ConflictException('Authoritative non-execution or funds-return evidence is required before requesting repayment.');
    }
    if (!exc.nonExecutionConfirmed && !exc.reversalCompensationCompleted && input.requestedAmountPaise > exc.fundsReturnedPaise) {
      throw new ConflictException('Partial funds return cannot independently authorize repayment of a larger amount.');
    }
    if (
      (exc.category === 'PAYOUT_REVERSAL_PENDING_COMPENSATION' || exc.category === 'PARTIAL_REVERSAL' || exc.category === 'FULL_REVERSAL') &&
      input.requestedAmountPaise > exc.confirmedReversedPaise
    ) {
      throw new ConflictException('Requested repayment cannot exceed confirmed reversed amount.');
    }
    if (!exc.originalOperationLocked) {
      throw new ConflictException('Original operation must be locked/terminal so it cannot execute concurrently.');
    }
    const maxAllowed = Math.max(
      0,
      exc.amountPaise - exc.effectivePaidPaise - exc.previouslyReplacedPaise - (exc.activeRepaymentCommitmentPaise || 0),
    );
    if (input.requestedAmountPaise > maxAllowed) {
      throw new ConflictException(`Requested repayment (${input.requestedAmountPaise}) exceeds outstanding obligation (${maxAllowed}).`);
    }

    const prior = exc.status;
    exc.requestedRepaymentPaise = input.requestedAmountPaise;
    exc.repaymentRequestedBy = actor.userId;
    exc.approvedBeneficiaryVersion = input.beneficiaryVersion;
    exc.approvedDestinationSnapshot = input.destinationSnapshot;
    exc.outstandingObligationPaise = maxAllowed;
    exc.status = 'AWAITING_APPROVAL';
    if (!exc.evidenceReferences.includes(input.evidenceReference.trim())) {
      exc.evidenceReferences.push(input.evidenceReference.trim());
    }
    await exc.save();
    await this.recordAudit({
      exceptionId: String(exc._id),
      action: 'REPAYMENT_REQUESTED',
      priorStatus: prior,
      resultingStatus: exc.status,
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ACCOUNTANT',
      reason: input.reason,
      evidenceReferences: [input.evidenceReference.trim()],
    });
    return exc;
  }

  async approveControlledRepayment(
    actor: CurrentUserPayload,
    exceptionId: string,
    reason: string,
  ): Promise<PayoutFinancialExceptionDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required to approve controlled repayment.');
    }
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Approval reason (min 10 chars) is required.');
    }
    return this.transactions.runInTransaction(async (session) => {
      const exc = await this.exceptions.findById(exceptionId).session(session).exec();
      if (!exc) throw new NotFoundException('Financial exception not found.');
      if (exc.status !== 'AWAITING_APPROVAL' || !exc.repaymentRequestedBy || !exc.requestedRepaymentPaise) {
        throw new ConflictException('No pending controlled repayment request found.');
      }
      if (exc.repaymentRequestedBy === actor.userId) {
        throw new ForbiddenException('Maker-checker separation prohibits approving your own repayment request.');
      }
      if (exc.replacementInstructionId || exc.approvalConsumedAt) {
        throw new ConflictException('A replacement instruction has already been authorized for this exception.');
      }
      if (this.financialSecurity) {
        this.financialSecurity.assertRecentAuthentication(actor);
        const risk = await this.financialSecurity.evaluateExposureAndRisk(
          {
            entityType: 'INSTRUCTION',
            entityId: exc.instructionId || String(exc._id),
            pickupId: exc.pickupId ?? undefined,
            instructionId: exc.instructionId ?? undefined,
            customerId: exc.customerId ?? undefined,
            divisionId: String(exc.divisionId),
            employeeProfileId: exc.employeeProfileId ?? undefined,
            providerId: exc.providerId,
            fundingContextId: exc.fundingContextId ?? undefined,
            amountPaise: exc.requestedRepaymentPaise,
            environment: exc.providerEnvironment,
          },
          session,
        );
        if (['REJECTED', 'SUSPENDED', 'TEMPORARILY_BLOCKED', 'REVIEW_REQUIRED'].includes(risk.decision)) {
          throw new ConflictException(`Controlled repayment approval blocked by financial security policy (${risk.decision}).`);
        }
      }
      if (this.recovery && exc.instructionId) {
        const orig = await this.instructions.findById(exc.instructionId).session(session).lean().exec();
        if (orig) {
          await this.recovery.assertNotSuspended(
            {
              providerId: exc.providerId,
              fundingSourceReference: exc.fundingContextId,
              method: orig.method,
              divisionId: String(exc.divisionId),
              employeeProfileId: exc.employeeProfileId,
            },
            session,
          );
        }
      }

      const now = new Date();
      const prior = exc.status;
      exc.status = 'APPROVED_FOR_CONTROLLED_REPAYMENT';
      exc.approvedBy = actor.userId;
      exc.approvedAt = now;
      exc.approvalExpiresAt = new Date(now.getTime() + 86_400_000);
      exc.activeRepaymentCommitmentPaise = (exc.activeRepaymentCommitmentPaise || 0) + (exc.requestedRepaymentPaise || 0);
      await exc.save({ session });

      await this.recordAudit(
        {
          exceptionId: String(exc._id),
          action: 'REPAYMENT_APPROVED',
          priorStatus: prior,
          resultingStatus: exc.status,
          actorId: actor.userId,
          actorRole: 'SUPER_ADMIN',
          reason: note,
        },
        session,
      );
      await this.outbox.createEvent(
        'payout.exception.repayment_approved',
        { exceptionId: String(exc._id), amountPaise: exc.requestedRepaymentPaise, approvedBy: actor.userId },
        session,
      );
      return exc;
    });
  }

  /** Atomic single-use approval consumption creating an immutable replacement instruction (never auto-submits). */
  async consumeRepaymentApprovalAndCreateInstruction(
    exceptionId: string,
    input: {
      authorizationId: string;
      reservationId: string;
      settlementId: string;
      pickupId: string;
      method: 'UPI' | 'BANK_TRANSFER';
      maskedDestination: string;
      encryptedDestinationSnapshot: string;
      destinationKeyVersion: number;
      beneficiaryVersion?: number;
      beneficiaryFingerprint?: string;
      now?: Date;
    },
  ): Promise<{ exception: PayoutFinancialExceptionDocument; replacementInstruction: PaymentInstructionDocument }> {
    const now = input.now ?? new Date();
    return this.transactions.runInTransaction(async (session) => {
      const exc = await this.exceptions
        .findOneAndUpdate(
          {
            _id: exceptionId,
            status: 'APPROVED_FOR_CONTROLLED_REPAYMENT',
            approvalConsumedAt: null,
            replacementInstructionId: null,
            $or: [{ approvalExpiresAt: null }, { approvalExpiresAt: { $gt: now } }],
          },
          {
            $set: {
              status: 'REPAYMENT_PENDING',
              approvalConsumedAt: now,
            },
          },
          { new: true },
        )
        .session(session)
        .exec();
      if (!exc) {
        throw new ConflictException('Repayment approval is missing, expired, or already consumed.');
      }
      if (exc.approvalExpiresAt && exc.approvalExpiresAt.getTime() <= now.getTime()) {
        throw new ConflictException('Repayment approval has expired.');
      }
      if (input.encryptedDestinationSnapshot !== exc.approvedDestinationSnapshot) {
        throw new ConflictException('Destination snapshot does not match approved repayment destination.');
      }
      if (input.beneficiaryVersion !== undefined && exc.approvedBeneficiaryVersion && input.beneficiaryVersion !== exc.approvedBeneficiaryVersion) {
        throw new ConflictException('Beneficiary version does not match approved repayment version.');
      }
      if (input.beneficiaryFingerprint && exc.beneficiaryFingerprint && input.beneficiaryFingerprint !== exc.beneficiaryFingerprint) {
        throw new ConflictException('Beneficiary fingerprint does not match approved repayment recipient.');
      }
      if (this.recovery) {
        await this.recovery.assertNotSuspended(
          {
            providerId: exc.providerId,
            fundingSourceReference: exc.fundingContextId,
            method: input.method,
            divisionId: String(exc.divisionId),
            employeeProfileId: exc.employeeProfileId,
          },
          session,
        );
      }

      if (this.financialSecurity) {
        await this.financialSecurity.reserveExposureAtomically(
          {
            reservationKey: `repayment:${String(exc._id)}`,
            pickupId: input.pickupId,
            divisionId: String(exc.divisionId),
            employeeProfileId: exc.employeeProfileId ?? undefined,
            customerId: exc.customerId ?? undefined,
            providerId: exc.providerId,
            fundingContextId: exc.fundingContextId ?? undefined,
            method: input.method,
            amountPaise: exc.requestedRepaymentPaise!,
            environment: exc.providerEnvironment,
          },
          session,
        );
      }

      const [replacement] = await this.instructions.create(
        [
          {
            idempotencyKey: `repl:${String(exc._id)}:${randomUUID()}`,
            pickupId: input.pickupId,
            settlementId: input.settlementId,
            authorizationId: input.authorizationId,
            reservationId: input.reservationId,
            customerId: exc.customerId!,
            employeeProfileId: exc.employeeProfileId!,
            divisionId: String(exc.divisionId),
            amountPaise: exc.requestedRepaymentPaise!,
            currency: 'INR',
            method: input.method,
            encryptedDestinationSnapshot: input.encryptedDestinationSnapshot,
            destinationKeyVersion: input.destinationKeyVersion,
            maskedDestination: input.maskedDestination,
            payoutProviderId: exc.providerId,
            payoutProviderEnvironment: exc.providerEnvironment,
            fundingSourceReference: exc.fundingContextId || null,
            state: 'COMMITTED_NOT_DISPATCHABLE',
            dispatchEligible: false,
          },
        ],
        { session, ordered: true },
      );

      exc.replacementInstructionId = String(replacement!._id);
      await exc.save({ session });

      await this.recordAudit(
        {
          exceptionId: String(exc._id),
          action: 'REPLACEMENT_INSTRUCTION_CREATED',
          priorStatus: 'APPROVED_FOR_CONTROLLED_REPAYMENT',
          resultingStatus: 'REPAYMENT_PENDING',
          actorId: 'SYSTEM',
          actorRole: 'SYSTEM',
          reason: `Single-use repayment approval consumed to create instruction ${String(replacement!._id)}`,
        },
        session,
      );

      return { exception: exc, replacementInstruction: replacement! };
    });
  }

  async closeException(
    actor: CurrentUserPayload,
    exceptionId: string,
    notes: string,
    options?: { effectivePaidAfterReplacementPaise?: number },
  ): Promise<PayoutFinancialExceptionDocument> {
    this.assertFinanceOrAdmin(actor);
    const trimmed = notes?.trim();
    if (!trimmed || trimmed.length < 10) {
      throw new BadRequestException('Closure notes (min 10 chars) are required.');
    }
    return this.transactions.runInTransaction(async (session) => {
      const exc = await this.exceptions.findById(exceptionId).session(session).exec();
      if (!exc) throw new NotFoundException('Financial exception not found.');
      if (options?.effectivePaidAfterReplacementPaise) {
        exc.previouslyReplacedPaise += options.effectivePaidAfterReplacementPaise;
        exc.activeRepaymentCommitmentPaise = Math.max(
          0,
          (exc.activeRepaymentCommitmentPaise || 0) - options.effectivePaidAfterReplacementPaise,
        );
        exc.outstandingObligationPaise = Math.max(
          0,
          exc.amountPaise - exc.effectivePaidPaise - exc.previouslyReplacedPaise,
        );
      }
      const suspenseReclassified =
        (exc.category === 'UNMATCHED_PROVIDER_TRANSACTION' || exc.category === 'UNMATCHED_BANK_TRANSACTION') &&
        exc.status === 'INTERNAL_CORRECTION_COMPLETED' &&
        Boolean(exc.journalId);
      const isFeeOrChargeCategory =
        exc.category === 'PROVIDER_FEE_DISCREPANCY' ||
        exc.category === 'VERIFICATION_CHARGE_DISCREPANCY' ||
        exc.category === 'FEE_REFUND_DISCREPANCY' ||
        suspenseReclassified;
      if ((exc.category === 'UNMATCHED_PROVIDER_TRANSACTION' || exc.category === 'UNMATCHED_BANK_TRANSACTION') && !suspenseReclassified) {
        throw new ConflictException('Unmatched provider suspense item must be reclassified before closure.');
      }
      if (!isFeeOrChargeCategory && exc.outstandingObligationPaise > 0) {
        throw new ConflictException('Cannot close exception while customer obligation remains outstanding.');
      }
      if (
        (exc.category === 'PARTIAL_REVERSAL' || exc.category === 'FULL_REVERSAL' || exc.category === 'PAYOUT_REVERSAL_PENDING_COMPENSATION') &&
        (!exc.reversalCompensationCompleted || exc.fundsReturnedPaise < exc.confirmedReversedPaise)
      ) {
        throw new ConflictException('Reversal compensation and company funds return must be reconciled before closure.');
      }
      if (exc.category === 'EXTERNAL_SUCCESS_INTERNAL_POSTING_PENDING' && !exc.journalId) {
        throw new ConflictException('Internal financial posting journal must be completed before closure.');
      }
      if (exc.conflictingEvidenceCount > 0 && exc.status !== 'INTERNAL_CORRECTION_COMPLETED' && exc.status !== 'REPAYMENT_PENDING') {
        throw new ConflictException('Cannot close exception with unresolved conflicting evidence.');
      }

      const prior = exc.status;
      exc.status = 'RESOLVED';
      exc.closedBy = actor.userId;
      exc.closedAt = new Date();
      exc.closureNotes = trimmed;
      await exc.save({ session });

      await this.recordAudit(
        {
          exceptionId: String(exc._id),
          action: 'EXCEPTION_CLOSED',
          priorStatus: prior,
          resultingStatus: 'RESOLVED',
          actorId: actor.userId,
          actorRole: actor.staffRole || 'SUPER_ADMIN',
          reason: trimmed,
        },
        session,
      );
      await this.outbox.createEvent(
        'payout.exception.closed',
        { exceptionId: String(exc._id), divisionId: String(exc.divisionId), closedBy: actor.userId },
        session,
      );
      return exc;
    });
  }
}
