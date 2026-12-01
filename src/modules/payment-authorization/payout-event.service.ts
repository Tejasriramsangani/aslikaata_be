import { ConflictException, Inject, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { FinancialPostingService } from '../operations/financial-posting.service.js';
import { Settlement, type SettlementDocument, PayoutStatus, SettlementStatus } from '../settlements/schemas/settlement.schema.js';
import { FundReservation, type FundReservationDocument } from '../fund-authorization/schemas/fund-authorization.schema.js';
import { EmployeeProfile, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { PaymentInstruction, type PaymentInstructionDocument, TransactionAuthorization, type TransactionAuthorizationDocument, PayoutProviderEvent, type PayoutProviderEventDocument, PayoutEvidenceInbox, type PayoutEvidenceInboxDocument } from './payment-authorization.schema.js';
import { assertPayoutEvidence, assertPayoutTransition, type AuthenticatedPayoutEvent, type PayoutEvidenceVerifier, type PayoutExecutionState } from './payout-execution.js';
import { PayoutRecoveryService } from './payout-recovery.service.js';
import { PayoutAccountingService } from './payout-accounting.service.js';
import { FinancialSecurityService } from './financial-security.service.js';

export const PAYOUT_EVIDENCE_VERIFIER = 'PAYOUT_EVIDENCE_VERIFIER';

const outcomeState: Record<AuthenticatedPayoutEvent['outcome'], PayoutExecutionState> = {
  ACCEPTED: 'PROVIDER_ACCEPTED', PROCESSING: 'PROCESSING', SUCCESSFUL: 'SUCCESSFUL',
  DEFINITIVELY_FAILED: 'DEFINITIVELY_FAILED', UNKNOWN: 'UNKNOWN_OUTCOME',
  REVERSED: 'RECONCILIATION_REQUIRED', RECONCILIATION_REQUIRED: 'RECONCILIATION_REQUIRED',
};

/** Authenticated evidence processor. Provider adapters are opt-in and none is registered by default. */
@Injectable()
export class PayoutEventService {
  private readonly logger = new Logger(PayoutEventService.name);
  constructor(
    @InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>,
    @InjectModel(PayoutProviderEvent.name) private readonly events: Model<PayoutProviderEventDocument>,
    @InjectModel(PayoutEvidenceInbox.name) private readonly inbox: Model<PayoutEvidenceInboxDocument>,
    @InjectModel(TransactionAuthorization.name) private readonly authorizations: Model<TransactionAuthorizationDocument>,
    @InjectModel(FundReservation.name) private readonly reservations: Model<FundReservationDocument>,
    @InjectModel(Settlement.name) private readonly settlements: Model<SettlementDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employees: Model<EmployeeProfileDocument>,
    private readonly transactions: TransactionRunner,
    private readonly posting: FinancialPostingService,
    private readonly outbox: OutboxService,
    @Inject(PAYOUT_EVIDENCE_VERIFIER) private readonly verifier: PayoutEvidenceVerifier,
    @Optional() private readonly recovery?: PayoutRecoveryService,
    @Optional() private readonly accounting?: PayoutAccountingService,
    @Optional() private readonly financialSecurity?: FinancialSecurityService,
  ) {}

  async process(raw: unknown) {
    // The verifier authenticates original bytes and binds the route/provider context.
    let event: AuthenticatedPayoutEvent;
    try { event = await this.verifier.verify(raw); }
    catch (error) {
      this.logger.warn('Provider payout evidence authentication or normalization was rejected.');
      await this.financialSecurity?.raiseOperationalAlert({
        alertKey: 'webhook_auth_rejected',
        category: 'WEBHOOK_AUTH_FAILURE',
        severity: 'HIGH',
        divisionId: 'GLOBAL',
        safeSummary: 'Rejected unauthenticated or malformed provider payout webhook evidence.',
      });
      throw error;
    }
    if (!event?.eventId || event.eventId.length > 160 || !event.providerId || event.providerId.length > 80
      || !/^[a-f\d]{64}$/i.test(event.evidenceFingerprint || '') || !event.providerStatus || event.providerStatus.length > 120
      || !event.fundingContextId || typeof event.authenticationMethod !== 'string' || !event.authenticationMethod.trim()
      || event.authenticationMethod.length > 80 || event.fundingContextId.length > 180
      || !['SANDBOX', 'PRODUCTION'].includes(event.providerEnvironment)
      || !['WEBHOOK', 'STATUS_ENQUIRY', 'SUBMISSION_RESPONSE'].includes(event.source)
      || !['ACCEPTED', 'PROCESSING', 'SUCCESSFUL', 'DEFINITIVELY_FAILED', 'UNKNOWN', 'REVERSED', 'RECONCILIATION_REQUIRED'].includes(event.outcome)
      || !['UPI', 'BANK_TRANSFER'].includes(event.paymentMethod) || !Number.isSafeInteger(event.amountPaise) || event.amountPaise <= 0
      || !event.instructionId || !event.providerPayoutReference || event.providerPayoutReference.length > 180
      || !event.evidenceReference || event.evidenceReference.length > 180
      || event.currency !== 'INR' || !(event.occurredAt instanceof Date) || !Number.isFinite(event.occurredAt.getTime())) {
      throw new ConflictException('Authenticated provider evidence is incomplete.');
    }
    let receipt: PayoutEvidenceInboxDocument;
    let duplicate = false;
    const priorIdentity = await this.inbox.findOne({ providerId: event.providerId, environment: event.providerEnvironment,
      eventId: event.eventId }).exec();
    if (priorIdentity) {
      receipt = priorIdentity;
      if (priorIdentity.evidenceFingerprint !== event.evidenceFingerprint) return this.recordIdentityConflict(priorIdentity, event);
      duplicate = true;
    }
    else {
      try {
        const created = await this.inbox.create([{
          providerId: event.providerId, environment: event.providerEnvironment, eventId: event.eventId,
          evidenceFingerprint: event.evidenceFingerprint, source: event.source, fundingContextId: event.fundingContextId,
          operationId: event.operationId || null, authenticationMethod: event.authenticationMethod, paymentMethod: event.paymentMethod,
          providerStatus: event.providerStatus, outcome: event.outcome, instructionId: event.instructionId,
          providerPayoutReference: event.providerPayoutReference, evidenceReference: event.evidenceReference,
          amountPaise: event.amountPaise, currency: event.currency, occurredAt: event.occurredAt,
          authenticatedAt: new Date(), authenticationResult: 'AUTHENTICATED', processingStatus: 'RECEIVED', processingAttempts: 0,
        }], { ordered: true });
        receipt = created[0]!;
      } catch (error) {
        if ((error as { code?: number })?.code !== 11000) throw error;
        const existing = await this.inbox.findOne({ providerId: event.providerId, environment: event.providerEnvironment,
          eventId: event.eventId }).exec();
        if (!existing) throw error;
        receipt = existing;
        if (existing.evidenceFingerprint !== event.evidenceFingerprint) return this.recordIdentityConflict(existing, event);
        duplicate = true;
      }
    }
    this.logger.log(`Authenticated payout evidence durably ingested (${event.source}).`);
    if (receipt.processingStatus === 'RECONCILIATION_REQUIRED') {
      return { instructionId: event.instructionId, state: 'RECONCILIATION_REQUIRED', evidenceId: String(receipt._id), duplicate };
    }
    if (receipt.processingStatus === 'PROCESSED') {
      const current = await this.instructions.findById(event.instructionId).select('state').lean().exec();
      return { instructionId: event.instructionId, state: current?.state || receipt.processingStatus, duplicate: true };
    }
    try {
      const result = await this.apply(event);
      await this.inbox.updateOne({ _id: receipt._id }, { $set: { processingStatus: 'PROCESSED', processedAt: new Date(), lastErrorCode: null }, $inc: { processingAttempts: 1 } }).exec();
      if (result.state === 'SUCCESSFUL') this.logger.log('Provider payout confirmation reached authoritative finalization.');
      return { ...result, duplicate: Boolean(duplicate) || result.duplicate };
    } catch (error) {
      const reconciliation = error instanceof ConflictException;
      await this.inbox.updateOne({ _id: receipt._id }, { $set: {
        processingStatus: reconciliation ? 'RECONCILIATION_REQUIRED' : 'RETRYABLE',
        lastErrorCode: reconciliation ? 'CORRELATION_OR_STATE_CONFLICT' : 'INTERNAL_FINALIZATION_PENDING',
      }, $inc: { processingAttempts: 1 } }).exec();
      if (reconciliation) {
        this.logger.warn('Authenticated payout evidence requires controlled reconciliation.');
        await this.financialSecurity?.raiseOperationalAlert({
          alertKey: `evidence_conflict:${event.instructionId}`,
          category: 'CONFLICTING_FINANCIAL_EVIDENCE',
          severity: 'HIGH',
          divisionId: 'GLOBAL',
          safeSummary: `Conflicting payout evidence recorded for instruction ${event.instructionId}.`,
        });
      }
      else {
        this.logger.warn('Authenticated payout evidence is retained for internal finalization retry.');
        await this.financialSecurity?.raiseOperationalAlert({
          alertKey: `posting_failure:${event.instructionId}`,
          category: 'FINANCIAL_POSTING_FAILURE',
          severity: 'HIGH',
          divisionId: 'GLOBAL',
          safeSummary: `Internal financial posting failed after authenticated success for instruction ${event.instructionId}.`,
        });
        if (this.recovery) {
          const inst = await this.instructions.findById(event.instructionId).exec();
          if (inst) {
            await this.recovery.recordFailureOrHold(inst, {
              code: 'INTERNAL_POSTING_FAILURE',
              submissionMayHaveOccurred: true,
              lastEvidenceId: String(receipt._id),
              reason: 'Internal financial finalization pending automatic internal-only retry',
            });
          }
        }
      }
      if (!reconciliation) return { instructionId: event.instructionId, state: 'PENDING_CONFIRMATION', pendingInternalFinalization: true, evidenceId: String(receipt._id) };
      return { instructionId: event.instructionId, state: 'RECONCILIATION_REQUIRED', evidenceId: String(receipt._id) };
    }
  }

  private async recordIdentityConflict(receipt: PayoutEvidenceInboxDocument, event: AuthenticatedPayoutEvent) {
    await this.inbox.updateOne({ _id: receipt._id }, { $set: { processingStatus: 'RECONCILIATION_REQUIRED',
      lastErrorCode: 'CONFLICTING_PROVIDER_EVENT_IDENTITY' }, $push: { conflictingEvidence: { $each: [{
      evidenceFingerprint: event.evidenceFingerprint, source: event.source, fundingContextId: event.fundingContextId,
      operationId: event.operationId || null, authenticationMethod: event.authenticationMethod,
      providerStatus: event.providerStatus, outcome: event.outcome, instructionId: event.instructionId,
      providerPayoutReference: event.providerPayoutReference, evidenceReference: event.evidenceReference,
      paymentMethod: event.paymentMethod, amountPaise: event.amountPaise, currency: event.currency,
      occurredAt: event.occurredAt, authenticatedAt: new Date(),
    }], $slice: -10 } }, $addToSet: { conflictingEvidenceFingerprints: event.evidenceFingerprint } } as never).exec();
    this.logger.warn('Authenticated evidence reused an event identity with different content; reconciliation is required.');
    return { instructionId: event.instructionId, state: 'RECONCILIATION_REQUIRED', evidenceId: String(receipt._id) };
  }

  private async apply(event: AuthenticatedPayoutEvent) {
    return this.transactions.runInTransaction(async (session) => {
      const prior = await this.events.findOne({ providerId: event.providerId, eventId: event.eventId }).session(session).lean().exec();
      if (prior) {
        if (String(prior.instructionId) !== event.instructionId || prior.outcome !== event.outcome || prior.evidenceReference !== event.evidenceReference
          || prior.amountPaise !== event.amountPaise || prior.currency !== event.currency || prior.providerPayoutReference !== event.providerPayoutReference
          || (prior.paymentMethod && prior.paymentMethod !== event.paymentMethod)) throw new ConflictException('Provider event identity has conflicting evidence.');
        if ((prior.evidenceFingerprint && prior.evidenceFingerprint !== event.evidenceFingerprint)
          || (prior.providerEnvironment && prior.providerEnvironment !== event.providerEnvironment)
          || (prior.fundingContextId && prior.fundingContextId !== event.fundingContextId)
          || (prior.operationId && prior.operationId !== event.operationId)
          || (prior.evidenceSource && prior.evidenceSource !== event.source)) throw new ConflictException('Provider event identity has conflicting authenticated context.');
        return { instructionId: event.instructionId, state: prior.resultingState, duplicate: true };
      }
      const instruction = await this.instructions.findById(event.instructionId).session(session);
      if (!instruction || !instruction.providerId) throw new ConflictException('Payment instruction has no approved provider submission.');
      if (event.operationId && !instruction.providerOperationId) throw new ServiceUnavailableException('Provider operation identity is not yet persisted; authenticated evidence is retained for retry.');
      const expectedFundingContext = instruction.fundingSourceReference || instruction.fundingSourceFingerprint;
      try {
        assertPayoutEvidence(event, { id: String(instruction._id), providerId: instruction.providerId, amountPaise: instruction.amountPaise,
          currency: instruction.currency, providerEnvironment: instruction.payoutProviderEnvironment || '', fundingContextId: expectedFundingContext || '',
          method: instruction.method, operationId: instruction.providerOperationId });
      } catch { throw new ConflictException('Provider evidence does not match its committed instruction context.'); }
      if (!instruction.submissionIntentAt || instruction.state === 'COMMITTED_NOT_DISPATCHABLE' || !instruction.dispatchEligible) throw new ConflictException('The payment instruction was never dispatched.');
      if (instruction.providerPayoutReference && instruction.providerPayoutReference !== event.providerPayoutReference) throw new ConflictException('Provider payout reference conflicts with the existing attempt.');
      const next = outcomeState[event.outcome];
      const priorState = instruction.state;
      const staleProgress = (priorState === 'SUCCESSFUL' && (event.outcome === 'ACCEPTED' || event.outcome === 'PROCESSING'))
        || ((priorState === 'PROCESSING' || priorState === 'PENDING_CONFIRMATION') && event.outcome === 'ACCEPTED');
      const duplicateSuccess = priorState === 'SUCCESSFUL' && event.outcome === 'SUCCESSFUL';
      const additionalPartialReversal = !!this.recovery && priorState === 'RECONCILIATION_REQUIRED' && event.outcome === 'REVERSED';
      if (!staleProgress && !duplicateSuccess && !additionalPartialReversal) {
        try { assertPayoutTransition(priorState, next); }
        catch { throw new ConflictException('Authenticated provider outcome conflicts with the current payment state.'); }
      }
      if (staleProgress) { /* Record the delayed event without changing the confirmed payout. */ }
      else if (duplicateSuccess) { /* Another authenticated event confirms the already-finalized payment; no second posting. */ }
      else if (event.outcome === 'SUCCESSFUL') await this.finalize(instruction, event, session);
      else if (event.outcome === 'REVERSED') {
        if (
          !this.recovery &&
          (process.env.NODE_ENV === 'production' ||
            process.env.PAYOUT_RECOVERY_REQUIRED === 'true' ||
            event.providerEnvironment === 'PRODUCTION')
        ) {
          throw new ServiceUnavailableException('PayoutRecoveryService is required for reversal accounting integrity.');
        }
        if (this.recovery) {
          if (priorState !== 'SUCCESSFUL' && priorState !== 'RECONCILIATION_REQUIRED') {
            throw new ConflictException('A reversal must reference a confirmed successful payout.');
          }
          const settlement = await this.settlements.findById(instruction.settlementId).session(session);
          if (!settlement || (settlement.payoutStatus !== PayoutStatus.CONFIRMED && settlement.payoutStatus !== PayoutStatus.REVERSED)) {
            throw new ConflictException('Confirmed settlement is required for reversal evidence.');
          }
          const revResult = await this.recovery.applyAuthenticatedReversal(
            instruction,
            settlement,
            {
              eventId: event.eventId,
              reversalAmountPaise: event.reversalAmountPaise,
              reversalMode: event.reversalMode,
              providerReversalId: event.providerReversalId,
              supportsPartialReversals: event.supportsPartialReversals,
              evidenceReference: event.evidenceReference,
            },
            session,
          );
          if (!revResult.duplicate) {
            await this.financialSecurity?.transitionExposureState(`pickup:${String(instruction.pickupId)}`, 'REVERSED', session);
          }
          if (!revResult.duplicate && this.accounting) {
            await this.accounting.postAuthenticatedReversalCompensation(
              instruction,
              {
                reversalIdentity: event.providerReversalId || event.eventId,
                reversalAmountPaise: event.reversalAmountPaise ?? instruction.amountPaise,
                isFullReversal: revResult.isFullReversal,
                evidenceReference: event.evidenceReference,
                occurredAt: event.occurredAt,
              },
              session,
            );
          }
        } else {
          if (priorState !== 'SUCCESSFUL') throw new ConflictException('A reversal must reference a confirmed successful payout.');
          // A provider reversal cannot erase the original journal or silently restore a payable.
          // Keep the employee restricted until approved compensating accounting is available.
          const settlement = await this.settlements.findById(instruction.settlementId).session(session);
          if (!settlement || settlement.payoutStatus !== PayoutStatus.CONFIRMED) throw new ConflictException('Confirmed settlement is required for reversal evidence.');
          settlement.payoutStatus = PayoutStatus.REVERSED;
          await settlement.save({ session });
          instruction.state = 'RECONCILIATION_REQUIRED';
          instruction.dispatchBlockReason = 'PROVIDER_REVERSAL_REQUIRES_ACCOUNTING_RECONCILIATION';
          await instruction.save({ session });
        }
      } else {
        instruction.state = next;
        if (next === 'UNKNOWN_OUTCOME' || next === 'RECONCILIATION_REQUIRED' || next === 'DEFINITIVELY_FAILED') instruction.dispatchBlockReason = 'PROVIDER_OUTCOME_REQUIRES_RECONCILIATION';
        instruction.providerPayoutReference = event.providerPayoutReference;
        await instruction.save({ session });
        if (next === 'DEFINITIVELY_FAILED') {
          await this.financialSecurity?.transitionExposureState(`pickup:${String(instruction.pickupId)}`, 'DEFINITIVELY_FAILED_RELEASED', session);
        } else if (next === 'UNKNOWN_OUTCOME') {
          await this.financialSecurity?.transitionExposureState(`pickup:${String(instruction.pickupId)}`, 'UNKNOWN_OUTCOME', session);
        }
      }
      await this.events.create([{ providerId: event.providerId, providerEnvironment: event.providerEnvironment,
        evidenceFingerprint: event.evidenceFingerprint, evidenceSource: event.source, providerStatus: event.providerStatus,
        fundingContextId: event.fundingContextId, operationId: event.operationId || null, authenticationMethod: event.authenticationMethod,
        paymentMethod: event.paymentMethod,
        eventId: event.eventId, instructionId: event.instructionId,
        providerPayoutReference: event.providerPayoutReference, outcome: event.outcome, amountPaise: event.amountPaise,
        currency: event.currency, evidenceReference: event.evidenceReference, occurredAt: event.occurredAt,
        priorState, resultingState: instruction.state }], { session, ordered: true });
      return { instructionId: event.instructionId, state: instruction.state, duplicate: false };
    });
  }

  private async finalize(instruction: PaymentInstructionDocument, event: AuthenticatedPayoutEvent, session: import('mongoose').ClientSession) {
    const accountCode = process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE;
    if (process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED !== 'true'
      || (accountCode !== 'BANK' && accountCode !== 'UPI_CLEARING' && accountCode !== 'PAYMENT_CLEARING')) throw new ServiceUnavailableException('Approved payout funding account mapping is required.');
    const authorization = await this.authorizations.findById(instruction.authorizationId).session(session);
    const reservation = await this.reservations.findById(instruction.reservationId).session(session);
    const settlement = await this.settlements.findById(instruction.settlementId).session(session);
    if (!authorization || authorization.status !== 'COMMITTED' || !authorization.committedAt
      || !authorization.customerApprovedAt || !authorization.verifiedAt
      || authorization.method !== instruction.method
      || String(authorization.customerId) !== String(instruction.customerId)
      || String(authorization.employeeProfileId) !== String(instruction.employeeProfileId)
      || String(authorization.divisionId) !== String(instruction.divisionId)
      || String(authorization.pickupId) !== String(instruction.pickupId)
      || authorization.amountPaise !== instruction.amountPaise || authorization.currency !== instruction.currency
      || String(authorization.reservationId) !== String(instruction.reservationId)
      || !reservation || reservation.state !== 'COMMITTED' || reservation.committedPaise !== instruction.amountPaise
      || reservation.summaryHash !== authorization.summaryHash
      || String(reservation.divisionId) !== String(instruction.divisionId)
      || String(reservation.pickupId) !== String(instruction.pickupId) || String(reservation.employeeProfileId) !== String(instruction.employeeProfileId)
      || !settlement || settlement.status !== SettlementStatus.COMPLETED || settlement.payoutStatus !== PayoutStatus.PENDING_CONFIRMATION
      || settlement.type !== instruction.method || settlement.amount !== instruction.amountPaise || String(settlement.pickupId) !== String(instruction.pickupId)) {
      throw new ConflictException('Authorized payment, reservation and settlement snapshots do not reconcile.');
    }
    const location = String(instruction.divisionId);
    const postedViaPolicy = this.accounting
      ? await this.accounting.postConfirmedPayout(instruction, event, session)
      : null;
    if (!postedViaPolicy) {
      const payable = await this.posting.accountId('PICKUP_PAYABLES', location, session);
      const funding = await this.posting.accountId(accountCode, location, session);
      await this.posting.post({ currency: 'INR', sourceType: 'PAYOUT_INSTRUCTION', sourceId: String(instruction._id), postingType: 'PICKUP_ONLINE_PAYOUT',
        idempotencyKey: `payout:${String(instruction._id)}:confirmed`, divisionId: location, actorId: String(instruction.customerId), actorRole: 'SYSTEM', effectiveAt: event.occurredAt,
        lines: [
          { accountId: payable, debitPaise: instruction.amountPaise, creditPaise: 0, serviceLocationId: location, memo: 'Confirmed customer payout' },
          { accountId: funding, debitPaise: 0, creditPaise: instruction.amountPaise, serviceLocationId: location, memo: 'Approved payout funding account' },
        ] }, session);
    }
    settlement.payoutStatus = PayoutStatus.CONFIRMED;
    settlement.payoutConfirmedAt = event.occurredAt;
    settlement.upiReference = event.providerPayoutReference;
    await settlement.save({ session });
    reservation.state = 'UTILIZED'; reservation.utilizedPaise = instruction.amountPaise;
    reservation.committedPaise = 0; reservation.utilizedAt = event.occurredAt;
    await reservation.save({ session });
    instruction.state = 'SUCCESSFUL'; instruction.providerPayoutReference = event.providerPayoutReference;
    instruction.confirmedAt = event.occurredAt; instruction.dispatchBlockReason = '';
    await instruction.save({ session });
    const unresolved = await this.instructions.exists({ employeeProfileId: instruction.employeeProfileId,
      _id: { $ne: instruction._id }, state: { $ne: 'SUCCESSFUL' } }).session(session);
    if (!unresolved) await this.employees.updateOne({ _id: instruction.employeeProfileId }, { $inc: { operationalGateVersion: 1 } }, { session });
    await this.financialSecurity?.transitionExposureState(`pickup:${String(instruction.pickupId)}`, 'CONFIRMED', session);
    await this.outbox.createEvent('payment.payout.confirmed', { instructionId: String(instruction._id), pickupId: String(instruction.pickupId), amountPaise: instruction.amountPaise, payoutStatus: PayoutStatus.CONFIRMED }, session);
  }

  /** Retry internal finalization for already-authenticated RETRYABLE inbox evidence without external repayment. */
  async retryPendingEvidence(evidenceId: string) {
    const receipt = await this.inbox.findById(evidenceId).exec();
    if (!receipt) throw new ConflictException('Authenticated evidence record not found.');
    if (receipt.processingStatus === 'PROCESSED') {
      const current = await this.instructions.findById(receipt.instructionId).select('state').lean().exec();
      return { instructionId: receipt.instructionId, state: current?.state || 'SUCCESSFUL', duplicate: true };
    }
    if (receipt.processingStatus !== 'RETRYABLE' && receipt.processingStatus !== 'RECEIVED') {
      throw new ConflictException('Evidence record is not eligible for internal retry.');
    }
    const event: AuthenticatedPayoutEvent = {
      eventId: receipt.eventId,
      providerId: receipt.providerId,
      providerPayoutReference: receipt.providerPayoutReference,
      instructionId: receipt.instructionId,
      occurredAt: receipt.occurredAt,
      outcome: receipt.outcome as AuthenticatedPayoutEvent['outcome'],
      amountPaise: receipt.amountPaise,
      currency: receipt.currency as 'INR',
      evidenceReference: receipt.evidenceReference,
      providerEnvironment: receipt.environment,
      fundingContextId: receipt.fundingContextId,
      evidenceFingerprint: receipt.evidenceFingerprint,
      source: receipt.source,
      providerStatus: receipt.providerStatus,
      paymentMethod: receipt.paymentMethod as 'UPI' | 'BANK_TRANSFER',
      operationId: receipt.operationId || undefined,
      authenticationMethod: receipt.authenticationMethod,
    };
    try {
      const result = await this.apply(event);
      await this.inbox.updateOne(
        { _id: receipt._id },
        { $set: { processingStatus: 'PROCESSED', processedAt: new Date(), lastErrorCode: null }, $inc: { processingAttempts: 1 } },
      ).exec();
      return result;
    } catch (error) {
      const reconciliation = error instanceof ConflictException;
      await this.inbox.updateOne(
        { _id: receipt._id },
        {
          $set: {
            processingStatus: reconciliation ? 'RECONCILIATION_REQUIRED' : 'RETRYABLE',
            lastErrorCode: reconciliation ? 'CORRELATION_OR_STATE_CONFLICT' : 'INTERNAL_FINALIZATION_PENDING',
          },
          $inc: { processingAttempts: 1 },
        },
      ).exec();
      if (!reconciliation) {
        return { instructionId: event.instructionId, state: 'PENDING_CONFIRMATION', pendingInternalFinalization: true, evidenceId: String(receipt._id) };
      }
      return { instructionId: event.instructionId, state: 'RECONCILIATION_REQUIRED', evidenceId: String(receipt._id) };
    }
  }
}
