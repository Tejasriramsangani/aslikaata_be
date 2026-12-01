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
import { Model, type ClientSession } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { FinancialPostingService } from '../operations/financial-posting.service.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { Settlement, type SettlementDocument } from '../settlements/schemas/settlement.schema.js';
import {
  PaymentInstruction,
  type PaymentInstructionDocument,
  PayoutEvidenceInbox,
  type PayoutEvidenceInboxDocument,
} from './payment-authorization.schema.js';
import { type AuthenticatedPayoutEvent } from './payout-execution.js';
import { PayoutRecoveryRecord, type PayoutRecoveryRecordDocument } from './payout-recovery.schema.js';
import {
  type FundingAccountingModel,
  PayoutAccountingPolicy,
  type PayoutAccountingPolicyDocument,
  PayoutFinancialPostingRecord,
  type PayoutFinancialPostingRecordDocument,
} from './payout-accounting.schema.js';

@Injectable()
export class PayoutAccountingService {
  constructor(
    @InjectModel(PayoutAccountingPolicy.name) private readonly policies: Model<PayoutAccountingPolicyDocument>,
    @InjectModel(PayoutFinancialPostingRecord.name) private readonly postings: Model<PayoutFinancialPostingRecordDocument>,
    @InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>,
    @InjectModel(Settlement.name) private readonly settlements: Model<SettlementDocument>,
    private readonly posting: FinancialPostingService,
    private readonly transactions: TransactionRunner,
    private readonly outbox: OutboxService,
    @Optional() @InjectModel(PayoutRecoveryRecord.name) private readonly recoveryRecords?: Model<PayoutRecoveryRecordDocument>,
    @Optional() @InjectModel(PayoutEvidenceInbox.name) private readonly inbox?: Model<PayoutEvidenceInboxDocument>,
  ) {}

  private async verifyInboxEvidenceIfRequired(
    input: {
      evidenceId?: string;
      evidenceReference: string;
      providerId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      amountPaise?: number;
      instructionId?: string;
      fundingContextId?: string;
    },
    session: ClientSession,
  ): Promise<void> {
    if (!this.inbox) {
      throw new ServiceUnavailableException('PayoutEvidenceInbox is required to verify authoritative financial evidence.');
    }
    const filter: Record<string, unknown> = input.evidenceId
      ? { _id: input.evidenceId, providerId: input.providerId, environment: input.providerEnvironment, authenticationResult: 'AUTHENTICATED' }
      : { evidenceReference: input.evidenceReference.trim(), providerId: input.providerId, environment: input.providerEnvironment, authenticationResult: 'AUTHENTICATED' };
    const found = await this.inbox.findOne(filter).session(session).lean().exec();
    if (!found) {
      throw new ConflictException('Authoritative authenticated evidence was not found in PayoutEvidenceInbox.');
    }
    if (Array.isArray(found.conflictingEvidenceFingerprints) && found.conflictingEvidenceFingerprints.length > 0) {
      throw new ConflictException('Conflicting authoritative evidence blocks financial posting.');
    }
    if (found.currency && found.currency !== 'INR') {
      throw new ConflictException('Authoritative evidence currency does not match INR.');
    }
    if (input.instructionId && found.instructionId && String(found.instructionId) !== String(input.instructionId)) {
      throw new ConflictException('Authoritative evidence instructionId does not match target instruction.');
    }
    if (input.fundingContextId && found.fundingContextId && found.fundingContextId !== input.fundingContextId) {
      throw new ConflictException('Authoritative evidence fundingContextId does not match.');
    }
    if (
      input.amountPaise !== undefined &&
      found.amountPaise !== undefined &&
      found.amountPaise !== input.amountPaise
    ) {
      throw new ConflictException('Authoritative evidence amount does not match financial posting amount.');
    }
  }

  private assertFinanceAccess(actor: CurrentUserPayload): void {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Super Admin or Accountant authorization is required for financial accounting.');
    }
  }

  /** Genuine persisted 2-step maker-checker policy proposal & independent approval. */
  async proposePolicy(
    actor: CurrentUserPayload,
    input: {
      providerId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      method: 'UPI' | 'BANK_TRANSFER';
      fundingModel: FundingAccountingModel;
      principalCreditAccountCode: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'UPI_CLEARING' | 'PAYMENT_CLEARING';
      settlementCreditAccountCode?: 'BANK' | 'PROVIDER_HELD_FUNDS';
      feeExpenseAccountCode?: 'PAYOUT_FEE_EXPENSE' | 'BANK_CHARGES_EXPENSE';
      feeCreditAccountCode?: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'PAYMENT_CLEARING';
      verificationExpenseAccountCode?: 'VERIFICATION_FEE_EXPENSE';
      verificationCreditAccountCode?: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'PAYMENT_CLEARING';
      reversalDebitAccountCode?: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'REVERSAL_CLEARING';
      taxAccountCode?: 'TAX_INPUT_OR_EXPENSE' | null;
      taxTreatmentApproved?: boolean;
      allowPartialReversalAccounting?: boolean;
      effectiveFrom?: Date | null;
    },
  ): Promise<PayoutAccountingPolicyDocument> {
    this.assertFinanceAccess(actor);
    if (
      (input.fundingModel === 'DIRECT_BANK' || input.fundingModel === 'CONNECTED_BANKING') &&
      input.principalCreditAccountCode !== 'BANK'
    ) {
      throw new BadRequestException(`${input.fundingModel} must credit BANK for principal payout.`);
    }
    if (input.fundingModel === 'PREFUNDED_PROVIDER' && input.principalCreditAccountCode !== 'PROVIDER_HELD_FUNDS') {
      throw new BadRequestException('PREFUNDED_PROVIDER must credit PROVIDER_HELD_FUNDS for principal payout.');
    }
    if (
      input.fundingModel === 'CLEARING' &&
      input.principalCreditAccountCode !== 'UPI_CLEARING' &&
      input.principalCreditAccountCode !== 'PAYMENT_CLEARING'
    ) {
      throw new BadRequestException('CLEARING model must credit UPI_CLEARING or PAYMENT_CLEARING.');
    }
    const latest = await this.policies
      .findOne({ providerId: input.providerId, providerEnvironment: input.providerEnvironment, method: input.method })
      .sort({ policyVersion: -1 })
      .exec();
    const policyVersion = (latest?.policyVersion ?? 0) + 1;
    return this.policies.create({
      ...input,
      settlementCreditAccountCode: input.settlementCreditAccountCode ?? 'BANK',
      feeExpenseAccountCode: input.feeExpenseAccountCode ?? 'PAYOUT_FEE_EXPENSE',
      feeCreditAccountCode: input.feeCreditAccountCode ?? 'BANK',
      verificationExpenseAccountCode: input.verificationExpenseAccountCode ?? 'VERIFICATION_FEE_EXPENSE',
      verificationCreditAccountCode: input.verificationCreditAccountCode ?? 'BANK',
      reversalDebitAccountCode: input.reversalDebitAccountCode ?? 'REVERSAL_CLEARING',
      taxAccountCode: input.taxAccountCode ?? null,
      taxTreatmentApproved: Boolean(input.taxTreatmentApproved),
      allowPartialReversalAccounting: Boolean(input.allowPartialReversalAccounting),
      policyVersion,
      status: 'PENDING_APPROVAL',
      proposedBy: actor.userId,
      proposedAt: new Date(),
      createdBy: actor.userId,
      effectiveFrom: input.effectiveFrom ?? new Date(),
    });
  }

  async approveProposedPolicy(actor: CurrentUserPayload, policyId: string): Promise<PayoutAccountingPolicyDocument> {
    this.assertFinanceAccess(actor);
    const proposal = await this.policies.findById(policyId).exec();
    if (!proposal) throw new NotFoundException('Accounting policy proposal not found.');
    if (proposal.status !== 'PENDING_APPROVAL') {
      throw new ConflictException('Only PENDING_APPROVAL policy proposals can be approved.');
    }
    if (proposal.proposedBy === actor.userId || proposal.createdBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation prohibits approving your own policy proposal.');
    }
    const approved = await this.policies
      .findOneAndUpdate(
        { _id: policyId, status: 'PENDING_APPROVAL' },
        {
          $set: {
            status: 'APPROVED',
            approvedBy: actor.userId,
            approvedAt: new Date(),
          },
        },
        { new: true },
      )
      .exec();
    if (!approved) {
      throw new ConflictException('Policy proposal was already approved or modified concurrently.');
    }
    return approved;
  }

  async createApprovedPolicy(
    actor: CurrentUserPayload,
    input: {
      providerId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      method: 'UPI' | 'BANK_TRANSFER';
      fundingModel: FundingAccountingModel;
      principalCreditAccountCode: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'UPI_CLEARING' | 'PAYMENT_CLEARING';
      settlementCreditAccountCode?: 'BANK' | 'PROVIDER_HELD_FUNDS';
      feeExpenseAccountCode?: 'PAYOUT_FEE_EXPENSE' | 'BANK_CHARGES_EXPENSE';
      feeCreditAccountCode?: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'PAYMENT_CLEARING';
      verificationExpenseAccountCode?: 'VERIFICATION_FEE_EXPENSE';
      verificationCreditAccountCode?: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'PAYMENT_CLEARING';
      reversalDebitAccountCode?: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'REVERSAL_CLEARING';
      taxAccountCode?: 'TAX_INPUT_OR_EXPENSE' | null;
      taxTreatmentApproved?: boolean;
      allowPartialReversalAccounting?: boolean;
      createdBy?: string | null;
    },
  ): Promise<PayoutAccountingPolicyDocument> {
    this.assertFinanceAccess(actor);
    if (input.createdBy && input.createdBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation requires a different approver than the policy creator.');
    }
    if (
      (input.fundingModel === 'DIRECT_BANK' || input.fundingModel === 'CONNECTED_BANKING') &&
      input.principalCreditAccountCode !== 'BANK'
    ) {
      throw new BadRequestException(`${input.fundingModel} must credit BANK for principal payout.`);
    }
    if (input.fundingModel === 'PREFUNDED_PROVIDER' && input.principalCreditAccountCode !== 'PROVIDER_HELD_FUNDS') {
      throw new BadRequestException('PREFUNDED_PROVIDER must credit PROVIDER_HELD_FUNDS for principal payout.');
    }
    if (
      input.fundingModel === 'CLEARING' &&
      input.principalCreditAccountCode !== 'UPI_CLEARING' &&
      input.principalCreditAccountCode !== 'PAYMENT_CLEARING'
    ) {
      throw new BadRequestException('CLEARING model must credit UPI_CLEARING or PAYMENT_CLEARING.');
    }
    const latest = await this.policies
      .findOne({ providerId: input.providerId, providerEnvironment: input.providerEnvironment, method: input.method })
      .sort({ policyVersion: -1 })
      .exec();
    const policyVersion = (latest?.policyVersion ?? 0) + 1;
    return this.policies.create({
      ...input,
      settlementCreditAccountCode: input.settlementCreditAccountCode ?? 'BANK',
      feeExpenseAccountCode: input.feeExpenseAccountCode ?? 'PAYOUT_FEE_EXPENSE',
      feeCreditAccountCode: input.feeCreditAccountCode ?? 'BANK',
      verificationExpenseAccountCode: input.verificationExpenseAccountCode ?? 'VERIFICATION_FEE_EXPENSE',
      verificationCreditAccountCode: input.verificationCreditAccountCode ?? 'BANK',
      reversalDebitAccountCode: input.reversalDebitAccountCode ?? 'REVERSAL_CLEARING',
      taxAccountCode: input.taxAccountCode ?? null,
      taxTreatmentApproved: Boolean(input.taxTreatmentApproved),
      allowPartialReversalAccounting: Boolean(input.allowPartialReversalAccounting),
      policyVersion,
      status: 'APPROVED',
      approvedBy: actor.userId,
      approvedAt: new Date(),
    });
  }

  async revokePolicy(actor: CurrentUserPayload, policyId: string, reason: string): Promise<PayoutAccountingPolicyDocument> {
    this.assertFinanceAccess(actor);
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Policy revocation reason (min 10 chars) is required.');
    }
    const policy = await this.policies.findById(policyId).exec();
    if (!policy) throw new NotFoundException('Accounting policy not found.');
    policy.status = 'REVOKED';
    policy.revokedBy = actor.userId;
    policy.revokedAt = new Date();
    policy.revokeReason = note;
    await policy.save();
    return policy;
  }

  async listPolicies(
    actor: CurrentUserPayload,
    filter: { status?: string; providerId?: string } = {},
  ): Promise<PayoutAccountingPolicyDocument[]> {
    this.assertFinanceAccess(actor);
    const query: Record<string, unknown> = {};
    if (filter.status) query.status = filter.status;
    if (filter.providerId) query.providerId = filter.providerId;
    return this.policies.find(query).sort({ updatedAt: -1, policyVersion: -1 }).limit(100).exec();
  }

  async rejectProposedPolicy(
    actor: CurrentUserPayload,
    policyId: string,
    reason: string,
  ): Promise<PayoutAccountingPolicyDocument> {
    this.assertFinanceAccess(actor);
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Policy rejection reason (min 10 chars) is required.');
    }
    const proposal = await this.policies.findById(policyId).exec();
    if (!proposal) throw new NotFoundException('Accounting policy proposal not found.');
    if (proposal.status !== 'PENDING_APPROVAL') {
      throw new ConflictException('Only PENDING_APPROVAL policy proposals can be rejected.');
    }
    if (proposal.proposedBy === actor.userId || proposal.createdBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation prohibits rejecting your own policy proposal.');
    }
    const rejected = await this.policies
      .findOneAndUpdate(
        { _id: policyId, status: 'PENDING_APPROVAL' },
        {
          $set: {
            status: 'REJECTED',
            revokedBy: actor.userId,
            revokedAt: new Date(),
            revokeReason: note,
          },
        },
        { new: true },
      )
      .exec();
    if (!rejected) {
      throw new ConflictException('Policy proposal state changed concurrently.');
    }
    return rejected;
  }

  async getActivePolicy(
    providerId: string,
    providerEnvironment: 'SANDBOX' | 'PRODUCTION',
    method: 'UPI' | 'BANK_TRANSFER',
    session?: ClientSession,
  ): Promise<PayoutAccountingPolicyDocument | null> {
    return this.policies
      .findOne({ providerId, providerEnvironment, method, status: 'APPROVED' })
      .sort({ policyVersion: -1 })
      .session(session ?? null)
      .exec();
  }

  /** Authoritative confirmed payout posting using approved accounting policy (Model A/B/C/D). */
  async postConfirmedPayout(
    instruction: PaymentInstructionDocument,
    event: AuthenticatedPayoutEvent,
    session: ClientSession,
  ): Promise<{ journalId: string; policyVersion: number; fundingModel: FundingAccountingModel } | null> {
    const policy = await this.getActivePolicy(
      event.providerId,
      event.providerEnvironment,
      instruction.method,
      session,
    );
    if (!policy) return null;

    const idempotencyKey = `payout:${String(instruction._id)}:confirmed`;
    const existingRecord = await this.postings.findOne({ idempotencyKey }).session(session).lean().exec();
    if (existingRecord) {
      return {
        journalId: existingRecord.journalId || '',
        policyVersion: existingRecord.accountingPolicyVersion,
        fundingModel: existingRecord.fundingModel,
      };
    }

    const location = String(instruction.divisionId);
    const payableId = await this.posting.accountId('PICKUP_PAYABLES', location, session);
    const creditAccountId = await this.posting.accountId(policy.principalCreditAccountCode, location, session);

    const journal = await this.posting.post(
      {
        currency: 'INR',
        sourceType: 'PAYOUT_INSTRUCTION',
        sourceId: String(instruction._id),
        postingType: 'PICKUP_ONLINE_PAYOUT',
        idempotencyKey,
        divisionId: location,
        actorId: String(instruction.customerId),
        actorRole: 'SYSTEM',
        effectiveAt: event.occurredAt,
        lines: [
          {
            accountId: payableId,
            debitPaise: instruction.amountPaise,
            creditPaise: 0,
            serviceLocationId: location,
            memo: `Confirmed ${instruction.method} payout (${policy.fundingModel})`,
          },
          {
            accountId: creditAccountId,
            debitPaise: 0,
            creditPaise: instruction.amountPaise,
            serviceLocationId: location,
            memo: `Approved ${policy.principalCreditAccountCode} disbursement`,
          },
        ],
      },
      session,
    );

    await this.postings.create(
      [
        {
          idempotencyKey,
          postingCategory: 'PAYOUT_CONFIRMED',
          instructionId: String(instruction._id),
          pickupId: String(instruction.pickupId),
          divisionId: location,
          journalId: String(journal!._id),
          accountingPolicyVersion: policy.policyVersion,
          fundingModel: policy.fundingModel,
          amountPaise: instruction.amountPaise,
          principalPaise: instruction.amountPaise,
          feePaise: 0,
          taxPaise: 0,
          currency: 'INR',
          providerId: event.providerId,
          providerEnvironment: event.providerEnvironment,
          providerReference: event.providerPayoutReference,
          evidenceReference: event.evidenceReference,
          status: 'POSTED',
        },
      ],
      { session, ordered: true },
    );

    await this.outbox.createEvent(
      'payment.accounting.posted',
      {
        instructionId: String(instruction._id),
        pickupId: String(instruction.pickupId),
        journalId: String(journal!._id),
        accountingPolicyVersion: policy.policyVersion,
        fundingModel: policy.fundingModel,
        amountPaise: instruction.amountPaise,
      },
      session,
    );

    return {
      journalId: String(journal!._id),
      policyVersion: policy.policyVersion,
      fundingModel: policy.fundingModel,
    };
  }

  /** Independently evidenced prefunding transfer (Debit: PROVIDER_HELD_FUNDS, Credit: BANK). */
  async postFundingTransfer(
    actor: CurrentUserPayload,
    input: {
      divisionId: string;
      providerId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      method: 'UPI' | 'BANK_TRANSFER';
      amountPaise: number;
      transferReference: string;
      evidenceReference: string;
      evidenceId?: string;
      occurredAt?: Date;
    },
  ): Promise<PayoutFinancialPostingRecordDocument> {
    this.assertFinanceAccess(actor);
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new BadRequestException('Funding transfer amount must be positive integer paise.');
    }
    if (!input.transferReference?.trim() || !input.evidenceReference?.trim()) {
      throw new ConflictException('Authoritative transferReference and evidenceReference are required.');
    }
    const idempotencyKey = `funding-transfer:${input.providerId}:${input.providerEnvironment}:${input.transferReference.trim()}`;
    return this.transactions.runInTransaction(async (session) => {
      const existing = await this.postings.findOne({ idempotencyKey }).session(session).exec();
      if (existing) return existing;

      await this.verifyInboxEvidenceIfRequired(
        {
          evidenceId: input.evidenceId,
          evidenceReference: input.evidenceReference,
          providerId: input.providerId,
          providerEnvironment: input.providerEnvironment,
        },
        session,
      );

      const policy = await this.getActivePolicy(input.providerId, input.providerEnvironment, input.method, session);
      if (!policy || policy.fundingModel !== 'PREFUNDED_PROVIDER') {
        throw new ServiceUnavailableException('Approved PREFUNDED_PROVIDER accounting policy is required.');
      }
      const providerHeldId = await this.posting.accountId('PROVIDER_HELD_FUNDS', input.divisionId, session);
      const bankId = await this.posting.accountId('BANK', input.divisionId, session);
      const journal = await this.posting.post(
        {
          currency: 'INR',
          sourceType: 'PAYOUT_FUNDING_TRANSFER',
          sourceId: input.transferReference.trim(),
          postingType: 'PROVIDER_PREFUNDING',
          idempotencyKey,
          divisionId: input.divisionId,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'ACCOUNTANT',
          effectiveAt: input.occurredAt ?? new Date(),
          lines: [
            {
              accountId: providerHeldId,
              debitPaise: input.amountPaise,
              creditPaise: 0,
              serviceLocationId: input.divisionId,
              memo: `Prefunded transfer ${input.transferReference.trim()}`,
            },
            {
              accountId: bankId,
              debitPaise: 0,
              creditPaise: input.amountPaise,
              serviceLocationId: input.divisionId,
              memo: `Company bank prefunding ${input.transferReference.trim()}`,
            },
          ],
        },
        session,
      );
      const [record] = await this.postings.create(
        [
          {
            idempotencyKey,
            postingCategory: 'FUNDING_TRANSFER',
            divisionId: input.divisionId,
            journalId: String(journal!._id),
            accountingPolicyVersion: policy.policyVersion,
            fundingModel: policy.fundingModel,
            amountPaise: input.amountPaise,
            principalPaise: input.amountPaise,
            currency: 'INR',
            providerId: input.providerId,
            providerEnvironment: input.providerEnvironment,
            providerReference: input.transferReference.trim(),
            evidenceReference: input.evidenceReference.trim(),
            status: 'POSTED',
          },
        ],
        { session, ordered: true },
      );
      await this.outbox.createEvent(
        'payment.accounting.funding_transfer',
        { transferReference: input.transferReference.trim(), amountPaise: input.amountPaise, journalId: String(journal!._id) },
        session,
      );
      return record!;
    });
  }

  /** Independently evidenced bank settlement of a clearing account (Debit: CLEARING, Credit: BANK). */
  async postBankSettlement(
    actor: CurrentUserPayload,
    input: {
      divisionId: string;
      providerId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      method: 'UPI' | 'BANK_TRANSFER';
      clearingAccountCode: 'UPI_CLEARING' | 'PAYMENT_CLEARING';
      amountPaise: number;
      settlementReference: string;
      evidenceReference: string;
      evidenceId?: string;
      occurredAt?: Date;
    },
  ): Promise<PayoutFinancialPostingRecordDocument> {
    this.assertFinanceAccess(actor);
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new BadRequestException('Settlement amount must be positive integer paise.');
    }
    if (!input.settlementReference?.trim() || !input.evidenceReference?.trim()) {
      throw new ConflictException('Authoritative settlementReference and evidenceReference are required.');
    }
    const idempotencyKey = `bank-settlement:${input.providerId}:${input.providerEnvironment}:${input.settlementReference.trim()}`;
    return this.transactions.runInTransaction(async (session) => {
      const existing = await this.postings.findOne({ idempotencyKey }).session(session).exec();
      if (existing) return existing;

      await this.verifyInboxEvidenceIfRequired(
        {
          evidenceId: input.evidenceId,
          evidenceReference: input.evidenceReference,
          providerId: input.providerId,
          providerEnvironment: input.providerEnvironment,
        },
        session,
      );

      const policy = await this.getActivePolicy(input.providerId, input.providerEnvironment, input.method, session);
      if (!policy || policy.fundingModel !== 'CLEARING') {
        throw new ServiceUnavailableException('Approved CLEARING accounting policy is required.');
      }
      const clearingId = await this.posting.accountId(input.clearingAccountCode, input.divisionId, session);
      const bankId = await this.posting.accountId(policy.settlementCreditAccountCode, input.divisionId, session);
      const journal = await this.posting.post(
        {
          currency: 'INR',
          sourceType: 'PAYOUT_BANK_SETTLEMENT',
          sourceId: input.settlementReference.trim(),
          postingType: 'CLEARING_BANK_SETTLEMENT',
          idempotencyKey,
          divisionId: input.divisionId,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'ACCOUNTANT',
          effectiveAt: input.occurredAt ?? new Date(),
          lines: [
            {
              accountId: clearingId,
              debitPaise: input.amountPaise,
              creditPaise: 0,
              serviceLocationId: input.divisionId,
              memo: `Bank settlement clearing ${input.settlementReference.trim()}`,
            },
            {
              accountId: bankId,
              debitPaise: 0,
              creditPaise: input.amountPaise,
              serviceLocationId: input.divisionId,
              memo: `Bank settlement outflow ${input.settlementReference.trim()}`,
            },
          ],
        },
        session,
      );
      const [record] = await this.postings.create(
        [
          {
            idempotencyKey,
            postingCategory: 'BANK_SETTLEMENT',
            divisionId: input.divisionId,
            journalId: String(journal!._id),
            accountingPolicyVersion: policy.policyVersion,
            fundingModel: policy.fundingModel,
            amountPaise: input.amountPaise,
            principalPaise: input.amountPaise,
            currency: 'INR',
            providerId: input.providerId,
            providerEnvironment: input.providerEnvironment,
            providerReference: input.settlementReference.trim(),
            evidenceReference: input.evidenceReference.trim(),
            status: 'POSTED',
          },
        ],
        { session, ordered: true },
      );
      return record!;
    });
  }

  /** Confirmed provider payout fee + optional approved tax component (never estimated fees, never reduces principal). */
  async postProviderFee(
    actor: CurrentUserPayload,
    input: {
      instructionId: string;
      feeStatus: 'CONFIRMED' | 'RECONCILED' | 'ESTIMATED' | 'MAX_LIMIT' | 'UNKNOWN';
      feePaise: number;
      taxPaise?: number;
      totalChargePaise: number;
      feeReference: string;
      evidenceReference: string;
      evidenceId?: string;
      occurredAt?: Date;
    },
  ): Promise<PayoutFinancialPostingRecordDocument> {
    this.assertFinanceAccess(actor);
    if (input.feeStatus !== 'CONFIRMED' && input.feeStatus !== 'RECONCILED') {
      throw new ConflictException(`Cannot post provider fee in ${input.feeStatus} status; authoritative confirmation required.`);
    }
    const taxPaise = input.taxPaise ?? 0;
    if (
      !Number.isSafeInteger(input.feePaise) ||
      input.feePaise < 0 ||
      !Number.isSafeInteger(taxPaise) ||
      taxPaise < 0 ||
      !Number.isSafeInteger(input.totalChargePaise) ||
      input.totalChargePaise <= 0 ||
      input.feePaise + taxPaise !== input.totalChargePaise
    ) {
      throw new BadRequestException('Fee and tax components must be non-negative integer paise summing to totalChargePaise.');
    }

    const idempotencyKey = `provider-fee:${input.instructionId}:${input.feeReference.trim()}`;
    return this.transactions.runInTransaction(async (session) => {
      const existing = await this.postings.findOne({ idempotencyKey }).session(session).exec();
      if (existing) return existing;

      const instruction = await this.instructions.findById(input.instructionId).session(session).exec();
      if (!instruction) throw new NotFoundException('Payment instruction not found.');
      const providerId = instruction.providerId || instruction.payoutProviderId || '';
      const env = (instruction.payoutProviderEnvironment as 'SANDBOX' | 'PRODUCTION') || 'SANDBOX';
      await this.verifyInboxEvidenceIfRequired(
        {
          evidenceId: input.evidenceId,
          evidenceReference: input.evidenceReference,
          providerId,
          providerEnvironment: env,
        },
        session,
      );
      const policy = await this.getActivePolicy(providerId, env, instruction.method, session);
      if (!policy) {
        throw new ServiceUnavailableException('Approved accounting policy is required for provider fee posting.');
      }
      if (taxPaise > 0 && (!policy.taxTreatmentApproved || !policy.taxAccountCode)) {
        throw new ServiceUnavailableException('Tax component cannot be posted without an approved tax accounting policy.');
      }

      const location = String(instruction.divisionId);
      const feeExpenseId = await this.posting.accountId(policy.feeExpenseAccountCode, location, session);
      const creditId = await this.posting.accountId(policy.feeCreditAccountCode, location, session);
      const lines = [
        ...(input.feePaise > 0
          ? [
              {
                accountId: feeExpenseId,
                debitPaise: input.feePaise,
                creditPaise: 0,
                serviceLocationId: location,
                memo: `Provider payout fee (${input.feeReference.trim()})`,
              },
            ]
          : []),
        ...(taxPaise > 0
          ? [
              {
                accountId: await this.posting.accountId(policy.taxAccountCode!, location, session),
                debitPaise: taxPaise,
                creditPaise: 0,
                serviceLocationId: location,
                memo: `Approved tax on payout fee (${input.feeReference.trim()})`,
              },
            ]
          : []),
        {
          accountId: creditId,
          debitPaise: 0,
          creditPaise: input.totalChargePaise,
          serviceLocationId: location,
          memo: `Provider fee settlement (${input.feeReference.trim()})`,
        },
      ];

      const journal = await this.posting.post(
        {
          currency: 'INR',
          sourceType: 'PAYOUT_PROVIDER_FEE',
          sourceId: `${String(instruction._id)}:${input.feeReference.trim()}`,
          postingType: 'PROVIDER_FEE_POSTING',
          idempotencyKey,
          divisionId: location,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'ACCOUNTANT',
          effectiveAt: input.occurredAt ?? new Date(),
          lines,
        },
        session,
      );

      const [record] = await this.postings.create(
        [
          {
            idempotencyKey,
            postingCategory: 'PROVIDER_FEE',
            instructionId: String(instruction._id),
            pickupId: String(instruction.pickupId),
            divisionId: location,
            journalId: String(journal!._id),
            accountingPolicyVersion: policy.policyVersion,
            fundingModel: policy.fundingModel,
            amountPaise: input.totalChargePaise,
            principalPaise: 0,
            feePaise: input.feePaise,
            taxPaise,
            currency: 'INR',
            providerId,
            providerEnvironment: env,
            providerReference: input.feeReference.trim(),
            evidenceReference: input.evidenceReference.trim(),
            status: 'POSTED',
          },
        ],
        { session, ordered: true },
      );

      await this.outbox.createEvent(
        'payment.accounting.provider_fee_posted',
        { instructionId: String(instruction._id), feePaise: input.feePaise, taxPaise, journalId: String(journal!._id) },
        session,
      );
      return record!;
    });
  }

  /** Confirmed provider fee refund with cumulative ceiling against original confirmed charge. */
  async postProviderFeeRefund(
    actor: CurrentUserPayload,
    input: {
      originalFeePostingId: string;
      refundPaise: number;
      refundReference: string;
      evidenceReference: string;
      evidenceId?: string;
      occurredAt?: Date;
    },
  ): Promise<PayoutFinancialPostingRecordDocument> {
    this.assertFinanceAccess(actor);
    if (!Number.isSafeInteger(input.refundPaise) || input.refundPaise <= 0) {
      throw new BadRequestException('Fee refund amount must be positive integer paise.');
    }
    if (!input.refundReference?.trim() || !input.evidenceReference?.trim()) {
      throw new ConflictException('Authoritative refundReference and evidenceReference are required.');
    }
    const idempotencyKey = `provider-fee-refund:${input.originalFeePostingId}:${input.refundReference.trim()}`;
    return this.transactions.runInTransaction(async (session) => {
      const existing = await this.postings.findOne({ idempotencyKey }).session(session).exec();
      if (existing) return existing;

      const original = await this.postings.findById(input.originalFeePostingId).session(session).exec();
      if (!original || original.postingCategory !== 'PROVIDER_FEE') {
        throw new NotFoundException('Original confirmed provider fee posting not found.');
      }
      await this.verifyInboxEvidenceIfRequired(
        {
          evidenceId: input.evidenceId,
          evidenceReference: input.evidenceReference,
          providerId: original.providerId,
          providerEnvironment: original.providerEnvironment,
        },
        session,
      );
      const nextRefunded = (original.cumulativeRefundedPaise || 0) + input.refundPaise;
      if (nextRefunded > original.amountPaise) {
        throw new ConflictException('Cumulative fee refunds cannot exceed the original confirmed charge.');
      }

      const policy = await this.getActivePolicy(
        original.providerId,
        original.providerEnvironment,
        'UPI',
        session,
      ) ?? await this.getActivePolicy(original.providerId, original.providerEnvironment, 'BANK_TRANSFER', session);
      if (!policy) {
        throw new ServiceUnavailableException('Approved accounting policy is required for fee refund posting.');
      }

      const location = String(original.divisionId);
      const creditId = await this.posting.accountId(policy.feeCreditAccountCode, location, session);
      const feeExpenseId = await this.posting.accountId(policy.feeExpenseAccountCode, location, session);
      const journal = await this.posting.post(
        {
          currency: 'INR',
          sourceType: 'PAYOUT_PROVIDER_FEE_REFUND',
          sourceId: `${String(original._id)}:${input.refundReference.trim()}`,
          postingType: 'PROVIDER_FEE_REFUND',
          idempotencyKey,
          divisionId: location,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'ACCOUNTANT',
          effectiveAt: input.occurredAt ?? new Date(),
          lines: [
            {
              accountId: creditId,
              debitPaise: input.refundPaise,
              creditPaise: 0,
              serviceLocationId: location,
              memo: `Provider fee refund (${input.refundReference.trim()})`,
            },
            {
              accountId: feeExpenseId,
              debitPaise: 0,
              creditPaise: input.refundPaise,
              serviceLocationId: location,
              memo: `Provider fee expense reduction (${input.refundReference.trim()})`,
            },
          ],
        },
        session,
      );

      original.cumulativeRefundedPaise = nextRefunded;
      await original.save({ session });

      const [refundRecord] = await this.postings.create(
        [
          {
            idempotencyKey,
            postingCategory: 'PROVIDER_FEE_REFUND',
            instructionId: original.instructionId || null,
            pickupId: original.pickupId || null,
            divisionId: location,
            journalId: String(journal!._id),
            accountingPolicyVersion: policy.policyVersion,
            fundingModel: policy.fundingModel,
            amountPaise: input.refundPaise,
            feePaise: input.refundPaise,
            currency: 'INR',
            providerId: original.providerId,
            providerEnvironment: original.providerEnvironment,
            providerReference: input.refundReference.trim(),
            evidenceReference: input.evidenceReference.trim(),
            status: 'POSTED',
          },
        ],
        { session, ordered: true },
      );

      await this.outbox.createEvent(
        'payment.accounting.fee_refund_posted',
        { originalFeePostingId: String(original._id), refundPaise: input.refundPaise, cumulativeRefundedPaise: nextRefunded },
        session,
      );
      return refundRecord!;
    });
  }

  /** Beneficiary verification fee or refund accounting (never deducted from customer payout principal). */
  async postVerificationChargeOrRefund(
    actor: CurrentUserPayload,
    input: {
      chargeAuthorizationId: string;
      divisionId: string;
      providerId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      method: 'UPI' | 'BANK_TRANSFER';
      chargeOutcome: 'CONFIRMED' | 'REFUNDED' | 'UNKNOWN' | 'AUTHORIZED';
      amountPaise: number;
      evidenceReference: string;
      evidenceId?: string;
      refundReference?: string;
      occurredAt?: Date;
    },
  ): Promise<PayoutFinancialPostingRecordDocument> {
    this.assertFinanceAccess(actor);
    if (input.chargeOutcome !== 'CONFIRMED' && input.chargeOutcome !== 'REFUNDED') {
      throw new ConflictException(`Verification charge outcome ${input.chargeOutcome} cannot be posted as an expense.`);
    }
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new BadRequestException('Verification charge amount must be positive integer paise.');
    }
    const isRefund = input.chargeOutcome === 'REFUNDED';
    const refundKey = input.refundReference?.trim() || input.evidenceReference?.trim();
    const idempotencyKey = isRefund && refundKey
      ? `verification-charge:${input.chargeAuthorizationId}:REFUNDED:${refundKey}`
      : `verification-charge:${input.chargeAuthorizationId}:${input.chargeOutcome}`;

    return this.transactions.runInTransaction(async (session) => {
      const existing = await this.postings.findOne({ idempotencyKey }).session(session).exec();
      if (existing) return existing;

      await this.verifyInboxEvidenceIfRequired(
        {
          evidenceId: input.evidenceId,
          evidenceReference: input.evidenceReference,
          providerId: input.providerId,
          providerEnvironment: input.providerEnvironment,
          amountPaise: input.amountPaise,
        },
        session,
      );

      let originalCharge: PayoutFinancialPostingRecordDocument | null = null;
      if (isRefund) {
        originalCharge = await this.postings
          .findOne({
            idempotencyKey: `verification-charge:${input.chargeAuthorizationId}:CONFIRMED`,
            postingCategory: 'VERIFICATION_FEE',
          })
          .session(session)
          .exec();
        if (!originalCharge) {
          throw new ConflictException('Cannot post verification refund without a confirmed original verification charge.');
        }
        if ((originalCharge.cumulativeRefundedPaise || 0) + input.amountPaise > originalCharge.amountPaise) {
          throw new ConflictException('Cumulative verification fee refunds cannot exceed the original confirmed charge.');
        }
      }

      const policy = await this.getActivePolicy(input.providerId, input.providerEnvironment, input.method, session);
      if (!policy) {
        throw new ServiceUnavailableException('Approved accounting policy is required for verification fee accounting.');
      }
      const expenseId = await this.posting.accountId(policy.verificationExpenseAccountCode, input.divisionId, session);
      const fundingId = await this.posting.accountId(policy.verificationCreditAccountCode, input.divisionId, session);

      const journal = await this.posting.post(
        {
          currency: 'INR',
          sourceType: 'VERIFICATION_CHARGE',
          sourceId: input.chargeAuthorizationId,
          postingType: isRefund ? 'VERIFICATION_FEE_REFUND' : 'VERIFICATION_FEE_CONFIRMED',
          idempotencyKey,
          divisionId: input.divisionId,
          actorId: actor.userId,
          actorRole: actor.staffRole || 'ACCOUNTANT',
          effectiveAt: input.occurredAt ?? new Date(),
          lines: isRefund
            ? [
                {
                  accountId: fundingId,
                  debitPaise: input.amountPaise,
                  creditPaise: 0,
                  serviceLocationId: input.divisionId,
                  memo: `Verification fee refund (${input.chargeAuthorizationId})`,
                },
                {
                  accountId: expenseId,
                  debitPaise: 0,
                  creditPaise: input.amountPaise,
                  serviceLocationId: input.divisionId,
                  memo: `Verification fee expense reversal (${input.chargeAuthorizationId})`,
                },
              ]
            : [
                {
                  accountId: expenseId,
                  debitPaise: input.amountPaise,
                  creditPaise: 0,
                  serviceLocationId: input.divisionId,
                  memo: `Verification fee (${input.chargeAuthorizationId})`,
                },
                {
                  accountId: fundingId,
                  debitPaise: 0,
                  creditPaise: input.amountPaise,
                  serviceLocationId: input.divisionId,
                  memo: `Verification fee payment (${input.chargeAuthorizationId})`,
                },
              ],
        },
        session,
      );

      if (originalCharge) {
        originalCharge.cumulativeRefundedPaise = (originalCharge.cumulativeRefundedPaise || 0) + input.amountPaise;
        await originalCharge.save({ session });
      }

      const [record] = await this.postings.create(
        [
          {
            idempotencyKey,
            postingCategory: isRefund ? 'VERIFICATION_FEE_REFUND' : 'VERIFICATION_FEE',
            divisionId: input.divisionId,
            journalId: String(journal!._id),
            accountingPolicyVersion: policy.policyVersion,
            fundingModel: policy.fundingModel,
            amountPaise: input.amountPaise,
            feePaise: input.amountPaise,
            currency: 'INR',
            providerId: input.providerId,
            providerEnvironment: input.providerEnvironment,
            providerReference: input.chargeAuthorizationId,
            evidenceReference: input.evidenceReference.trim(),
            status: 'POSTED',
          },
        ],
        { session, ordered: true },
      );

      await this.outbox.createEvent(
        'payment.accounting.verification_fee_posted',
        { chargeAuthorizationId: input.chargeAuthorizationId, outcome: input.chargeOutcome, amountPaise: input.amountPaise },
        session,
      );
      return record!;
    });
  }

  /** Compensating reversal posting preserving original confirmed journals (full & supported partial reversals). */
  async postAuthenticatedReversalCompensation(
    instruction: PaymentInstructionDocument,
    input: {
      reversalIdentity: string;
      reversalAmountPaise: number;
      isFullReversal: boolean;
      evidenceReference: string;
      occurredAt?: Date;
    },
    session: ClientSession,
  ): Promise<{ journalId: string } | null> {
    if (!Number.isSafeInteger(input.reversalAmountPaise) || input.reversalAmountPaise <= 0 || input.reversalAmountPaise > instruction.amountPaise) {
      throw new ConflictException('Reversal accounting amount must be positive integer paise within original payout.');
    }
    const providerId = instruction.providerId || instruction.payoutProviderId || '';
    const env = (instruction.payoutProviderEnvironment as 'SANDBOX' | 'PRODUCTION') || 'SANDBOX';
    const policy = await this.getActivePolicy(providerId, env, instruction.method, session);
    if (!policy) return null;
    if (!input.isFullReversal && !policy.allowPartialReversalAccounting) {
      throw new ConflictException('Approved accounting policy does not permit partial reversal compensation.');
    }

    const idempotencyKey = `payout-reversal:${String(instruction._id)}:${input.reversalIdentity}`;
    const existing = await this.postings.findOne({ idempotencyKey }).session(session).lean().exec();
    if (existing) return { journalId: existing.journalId || '' };

    const location = String(instruction.divisionId);
    const debitAccountId = await this.posting.accountId(policy.reversalDebitAccountCode, location, session);
    const payableId = await this.posting.accountId('PICKUP_PAYABLES', location, session);

    const journal = await this.posting.post(
      {
        currency: 'INR',
        sourceType: 'PAYOUT_REVERSAL',
        sourceId: `${String(instruction._id)}:${input.reversalIdentity}`,
        postingType: input.isFullReversal ? 'PAYOUT_REVERSAL_FULL' : 'PAYOUT_REVERSAL_PARTIAL',
        idempotencyKey,
        divisionId: location,
        actorId: String(instruction.customerId),
        actorRole: 'SYSTEM',
        effectiveAt: input.occurredAt ?? new Date(),
        lines: [
          {
            accountId: debitAccountId,
            debitPaise: input.reversalAmountPaise,
            creditPaise: 0,
            serviceLocationId: location,
            memo: `Authenticated reversal return (${input.reversalIdentity})`,
          },
          {
            accountId: payableId,
            debitPaise: 0,
            creditPaise: input.reversalAmountPaise,
            serviceLocationId: location,
            memo: `Restored customer payable on reversal (${input.reversalIdentity})`,
          },
        ],
      },
      session,
    );

    await this.postings.create(
      [
        {
          idempotencyKey,
          postingCategory: input.isFullReversal ? 'REVERSAL_FULL' : 'REVERSAL_PARTIAL',
          instructionId: String(instruction._id),
          pickupId: String(instruction.pickupId),
          divisionId: location,
          journalId: String(journal!._id),
          accountingPolicyVersion: policy.policyVersion,
          fundingModel: policy.fundingModel,
          amountPaise: input.reversalAmountPaise,
          principalPaise: input.reversalAmountPaise,
          currency: 'INR',
          providerId,
          providerEnvironment: env,
          providerReference: input.reversalIdentity,
          evidenceReference: input.evidenceReference,
          status: 'POSTED',
        },
      ],
      { session, ordered: true },
    );

    await this.outbox.createEvent(
      'payment.accounting.reversal_posted',
      {
        instructionId: String(instruction._id),
        pickupId: String(instruction.pickupId),
        journalId: String(journal!._id),
        isFullReversal: input.isFullReversal,
        reversalAmountPaise: input.reversalAmountPaise,
      },
      session,
    );

    return { journalId: String(journal!._id) };
  }

  /** Authorized Admin/Accountant financial visibility (never exposes raw secrets or allows arbitrary journal edits). */
  async getAdminFinancialSummary(actor: CurrentUserPayload, pickupId: string, scopedDivisionId?: string) {
    this.assertFinanceAccess(actor);
    const instruction = await this.instructions
      .findOne({ pickupId })
      .select(
        'pickupId settlementId divisionId method amountPaise currency state maskedDestination payoutProviderId payoutProviderEnvironment fundingSourceReference providerPayoutReference confirmedAt',
      )
      .lean()
      .exec();
    if (!instruction) throw new NotFoundException('Payment instruction not found for pickup.');
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && scopedDivisionId && String(instruction.divisionId) !== scopedDivisionId) {
      throw new ForbiddenException('Cross-location financial access is prohibited.');
    }
    const settlement = await this.settlements
      .findOne({ pickupId })
      .select('type amount status payoutStatus payoutConfirmedAt upiReference')
      .lean()
      .exec();
    const postings = await this.postings.find({ pickupId }).sort({ createdAt: 1 }).lean().exec();
    const recovery = this.recoveryRecords
      ? await this.recoveryRecords
          .findOne({ instructionId: String(instruction._id) })
          .select('recoveryState confirmedReversalPaise financialExceptionReason investigationStatus')
          .lean()
          .exec()
      : null;

    return {
      pickupId,
      divisionId: String(instruction.divisionId),
      customerPayablePaise: instruction.amountPaise,
      currency: instruction.currency,
      method: instruction.method,
      maskedDestination: instruction.maskedDestination,
      externalPaymentStatus: instruction.state,
      settlementPayoutStatus: settlement?.payoutStatus || null,
      maskedProviderReference: instruction.providerPayoutReference
        ? `${instruction.providerPayoutReference.slice(0, 4)}****${instruction.providerPayoutReference.slice(-3)}`
        : null,
      fundingSourceReference: instruction.fundingSourceReference || null,
      confirmedReversalPaise: recovery?.confirmedReversalPaise || 0,
      financialExceptionReason: recovery?.financialExceptionReason || null,
      reconciliationStatus: recovery?.recoveryState || null,
      postings: postings.map((p) => ({
        postingCategory: p.postingCategory,
        journalId: p.journalId,
        accountingPolicyVersion: p.accountingPolicyVersion,
        fundingModel: p.fundingModel,
        amountPaise: p.amountPaise,
        feePaise: p.feePaise,
        taxPaise: p.taxPaise,
        status: p.status,
      })),
    };
  }

  async listFinancialPostings(actor: CurrentUserPayload, divisionId?: string) {
    this.assertFinanceAccess(actor);
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && !divisionId) {
      throw new ForbiddenException('Service Location scope is required for Accountant financial queries.');
    }
    const filter = divisionId ? { divisionId } : {};
    return this.postings.find(filter).sort({ createdAt: -1 }).limit(100).lean().exec();
  }
}
