import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { Model } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import {
  PaymentInstruction,
  type PaymentInstructionDocument,
  PayoutEvidenceInbox,
  type PayoutEvidenceInboxDocument,
} from './payment-authorization.schema.js';
import {
  PayoutFinancialPostingRecord,
  type PayoutFinancialPostingRecordDocument,
} from './payout-accounting.schema.js';
import { PayoutAccountingService } from './payout-accounting.service.js';
import { PayoutFinancialExceptionService } from './payout-exception.service.js';
import { PayoutRecoveryService } from './payout-recovery.service.js';
import { FinancialSecurityService } from './financial-security.service.js';
import {
  type BalanceType,
  type CapabilityMaturity,
  type MatchingConfidence,
  ReconciliationMatch,
  type ReconciliationMatchDocument,
  ReconciliationPeriodClosure,
  type ReconciliationPeriodClosureDocument,
  ReconciliationRun,
  type ReconciliationRunDocument,
  StatementImportBatch,
  type StatementImportBatchDocument,
  type StatementProvenance,
  StatementSource,
  type StatementSourceDocument,
  StatementTransaction,
  type StatementTransactionClassification,
  type StatementTransactionDocument,
} from './statement-reconciliation.schema.js';

const MAX_CSV_BYTES = 2 * 1024 * 1024;
const MAX_CSV_ROWS = 2000;
const VALID_CLASSIFICATIONS = new Set<StatementTransactionClassification>([
  'CUSTOMER_PAYOUT_DEBIT',
  'COMPANY_BANK_DEBIT',
  'COMPANY_BANK_CREDIT',
  'PROVIDER_FUNDING_DEBIT',
  'PROVIDER_FUNDING_CREDIT',
  'PROVIDER_PAYOUT_DEBIT',
  'PROVIDER_PAYOUT_REVERSAL',
  'PAYOUT_FUNDS_RETURN',
  'PROVIDER_FEE',
  'PROVIDER_FEE_REFUND',
  'VERIFICATION_CHARGE',
  'VERIFICATION_CHARGE_REFUND',
  'TAX_COMPONENT',
  'FUNDING_WITHDRAWAL',
  'INTERNAL_ACCOUNT_TRANSFER',
  'UNCLASSIFIED_MOVEMENT',
]);

export function parseDecimalRupeesToPaise(raw: string | number): number {
  const s = typeof raw === 'number' ? String(raw) : String(raw ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    throw new BadRequestException(`Invalid monetary value or precision: "${s}"`);
  }
  const [whole, frac = ''] = s.split('.');
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise <= 0) {
    throw new BadRequestException(`Monetary amount out of safe integer paise bounds: "${s}"`);
  }
  return paise;
}

export function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const escaped = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${escaped.replaceAll('"', '""')}"`;
}

export interface NormalizedImportRowInput {
  externalTransactionId?: string | null;
  originalTransactionRef?: string | null;
  providerPayoutRef?: string | null;
  bankTransactionRef?: string | null;
  utrOrRrn?: string | null;
  classification: StatementTransactionClassification;
  direction: 'DEBIT' | 'CREDIT';
  amountPaise: number;
  currency: 'INR';
  feePaise?: number | null;
  taxPaise?: number | null;
  transactionAt: Date;
  valueDate?: Date | null;
  bookingDate?: Date | null;
  relatedOriginalRef?: string | null;
  reversalRef?: string | null;
}

@Injectable()
export class StatementReconciliationService {
  constructor(
    @InjectModel(StatementSource.name) private readonly sources: Model<StatementSourceDocument>,
    @InjectModel(StatementImportBatch.name) private readonly batches: Model<StatementImportBatchDocument>,
    @InjectModel(StatementTransaction.name) private readonly statementTxns: Model<StatementTransactionDocument>,
    @InjectModel(ReconciliationRun.name) private readonly runs: Model<ReconciliationRunDocument>,
    @InjectModel(ReconciliationMatch.name) private readonly matches: Model<ReconciliationMatchDocument>,
    @InjectModel(ReconciliationPeriodClosure.name) private readonly closures: Model<ReconciliationPeriodClosureDocument>,
    @InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>,
    @InjectModel(PayoutFinancialPostingRecord.name) private readonly postings: Model<PayoutFinancialPostingRecordDocument>,
    @InjectModel(PayoutEvidenceInbox.name) private readonly inbox: Model<PayoutEvidenceInboxDocument>,
    private readonly transactions: TransactionRunner,
    private readonly outbox: OutboxService,
    private readonly exceptions: PayoutFinancialExceptionService,
    @Optional() private readonly accounting?: PayoutAccountingService,
    @Optional() @InjectModel(AdminCredential.name) private readonly adminCredentials?: Model<AdminCredentialDocument>,
    @Optional() private readonly recovery?: PayoutRecoveryService,
    @Optional() private readonly financialSecurity?: FinancialSecurityService,
  ) {}

  private async assertFinanceAccess(actor: CurrentUserPayload, requireSuperAdminForGlobal = false, divisionId?: string): Promise<void> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Super Admin or Accountant authorization is required for financial reconciliation.');
    }
    if (requireSuperAdminForGlobal && actor.staffRole !== StaffRole.SUPER_ADMIN) {
      if (!divisionId) {
        throw new ForbiddenException('Company-wide statement access requires Super Admin or an assigned Service Location scope.');
      }
      if (this.adminCredentials) {
        const cred = await this.adminCredentials.findOne({ userId: actor.userId }).select('divisionId').lean().exec();
        if (!cred?.divisionId || String(cred.divisionId) !== divisionId) {
          throw new ForbiddenException('Outside assigned Service Location.');
        }
      }
    }
  }

  async registerSource(
    actor: CurrentUserPayload,
    input: {
      sourceId: string;
      sourceType: 'BANK_API' | 'PROVIDER_API' | 'BANK_CSV' | 'PROVIDER_CSV' | 'SYNTHETIC_ISOLATED';
      providerId: string;
      environment: 'SANDBOX' | 'PRODUCTION';
      merchantContext?: string;
      fundingContextId: string;
      maskedAccountRef: string;
      statementFormat: 'CANONICAL_CSV' | 'PROVIDER_JSON' | 'BANK_API_V1';
      supportedTransactionTypes: StatementTransactionClassification[];
      verificationMethod: string;
      capabilities?: Record<string, CapabilityMaturity>;
    },
  ): Promise<StatementSourceDocument> {
    await this.assertFinanceAccess(actor);
    if (!input.sourceId?.trim() || !input.providerId?.trim() || !input.fundingContextId?.trim() || !input.maskedAccountRef?.trim()) {
      throw new BadRequestException('Source identity, provider, funding context, and masked account reference are required.');
    }
    if (/\d{9,}/.test(input.maskedAccountRef)) {
      throw new BadRequestException('Full bank account numbers must not be stored in statement source records.');
    }
    const latest = await this.sources.findOne({ sourceId: input.sourceId.trim() }).sort({ sourceVersion: -1 }).exec();
    const nextVersion = (latest?.sourceVersion ?? 0) + 1;
    // Production statement sources never auto-activate.
    const status = input.environment === 'PRODUCTION' ? 'DRAFT' : 'CONFIGURED';
    return this.sources.create({
      sourceId: input.sourceId.trim(),
      sourceVersion: nextVersion,
      sourceType: input.sourceType,
      providerId: input.providerId.trim(),
      environment: input.environment,
      merchantContext: input.merchantContext?.trim() || 'DEFAULT',
      fundingContextId: input.fundingContextId.trim(),
      currency: 'INR',
      maskedAccountRef: input.maskedAccountRef.trim(),
      statementFormat: input.statementFormat,
      supportedTransactionTypes: input.supportedTransactionTypes,
      verificationMethod: input.verificationMethod.trim(),
      capabilities: input.capabilities ?? {},
      status,
      effectiveFrom: new Date(),
      createdBy: actor.userId,
    });
  }

  async listSources(actor: CurrentUserPayload): Promise<StatementSourceDocument[]> {
    await this.assertFinanceAccess(actor);
    return this.sources.find().sort({ sourceId: 1, sourceVersion: -1 }).limit(100).exec();
  }

  async importCanonicalCsv(
    actor: CurrentUserPayload,
    input: {
      sourceId: string;
      csvContent: string;
      requestedPeriodFrom: Date;
      requestedPeriodTo: Date;
      returnedPeriodFrom?: Date | null;
      returnedPeriodTo?: Date | null;
      paginationComplete?: boolean;
      openingBalancePaise?: number | null;
      closingBalancePaise?: number | null;
      balanceType?: BalanceType | null;
      provenance?: StatementProvenance;
    },
  ) {
    await this.assertFinanceAccess(actor);
    if (!input.csvContent || Buffer.byteLength(input.csvContent, 'utf8') > MAX_CSV_BYTES) {
      throw new BadRequestException('CSV payload is empty or exceeds 2MB maximum size.');
    }
    const lines = input.csvContent
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) {
      throw new BadRequestException('CSV must contain a header row and at least one transaction row.');
    }
    if (lines.length - 1 > MAX_CSV_ROWS) {
      throw new BadRequestException(`CSV exceeds maximum row limit (${MAX_CSV_ROWS}).`);
    }
    const header = lines[0]!.split(',').map((h) => h.trim());
    const required = ['externalTransactionId', 'transactionAt', 'direction', 'amount', 'currency', 'classification'];
    for (const col of required) {
      if (!header.includes(col)) {
        throw new BadRequestException(`Missing required CSV column: ${col}`);
      }
    }
    const rows: NormalizedImportRowInput[] = [];
    for (let i = 1; i < lines.length; i += 1) {
      const cols = lines[i]!.split(',').map((c) => c.trim());
      if (cols.length !== header.length) {
        throw new BadRequestException(`Malformed CSV row ${i}: column count mismatch.`);
      }
      const record: Record<string, string> = {};
      header.forEach((h, idx) => {
        record[h] = cols[idx] ?? '';
      });
      if (record.currency !== 'INR') {
        throw new BadRequestException(`Unsupported currency "${record.currency}" at row ${i}.`);
      }
      const direction = record.direction as 'DEBIT' | 'CREDIT';
      if (direction !== 'DEBIT' && direction !== 'CREDIT') {
        throw new BadRequestException(`Invalid direction "${record.direction}" at row ${i}.`);
      }
      const classification = record.classification as StatementTransactionClassification;
      if (!VALID_CLASSIFICATIONS.has(classification)) {
        throw new BadRequestException(`Unsupported classification "${record.classification}" at row ${i}.`);
      }
      const txAt = new Date(record.transactionAt);
      if (!Number.isFinite(txAt.getTime())) {
        throw new BadRequestException(`Invalid transactionAt date "${record.transactionAt}" at row ${i}.`);
      }
      const amountPaise = parseDecimalRupeesToPaise(record.amount);
      const feePaise = record.fee ? parseDecimalRupeesToPaise(record.fee) : null;
      const taxPaise = record.tax ? parseDecimalRupeesToPaise(record.tax) : null;
      rows.push({
        externalTransactionId: record.externalTransactionId || null,
        originalTransactionRef: record.originalTransactionRef || null,
        providerPayoutRef: record.providerPayoutRef || null,
        bankTransactionRef: record.bankTransactionRef || null,
        utrOrRrn: record.utrOrRrn || null,
        classification,
        direction,
        amountPaise,
        currency: 'INR',
        feePaise,
        taxPaise,
        transactionAt: txAt,
        relatedOriginalRef: record.relatedOriginalRef || null,
        reversalRef: record.reversalRef || null,
      });
    }
    const fileFingerprint = createHash('sha256').update(input.csvContent).digest('hex');
    // Uploaded CSV is always UNVERIFIED_UPLOAD unless explicitly synthetic in non-production.
    const provenance: StatementProvenance =
      input.provenance === 'SYNTHETIC_ISOLATED' && process.env.NODE_ENV !== 'production'
        ? 'SYNTHETIC_ISOLATED'
        : 'UNVERIFIED_UPLOAD';
    return this.importNormalizedBatch(actor, {
      sourceId: input.sourceId,
      fileFingerprint,
      provenance,
      requestedPeriodFrom: input.requestedPeriodFrom,
      requestedPeriodTo: input.requestedPeriodTo,
      returnedPeriodFrom: input.returnedPeriodFrom ?? input.requestedPeriodFrom,
      returnedPeriodTo: input.returnedPeriodTo ?? input.requestedPeriodTo,
      paginationComplete: input.paginationComplete ?? true,
      openingBalancePaise: input.openingBalancePaise ?? null,
      closingBalancePaise: input.closingBalancePaise ?? null,
      balanceType: input.balanceType ?? null,
      rows,
    });
  }

  async importNormalizedBatch(
    actor: CurrentUserPayload,
    input: {
      sourceId: string;
      fileFingerprint: string;
      provenance: StatementProvenance;
      requestedPeriodFrom: Date;
      requestedPeriodTo: Date;
      returnedPeriodFrom?: Date | null;
      returnedPeriodTo?: Date | null;
      paginationComplete?: boolean;
      openingBalancePaise?: number | null;
      closingBalancePaise?: number | null;
      balanceType?: BalanceType | null;
      rows: NormalizedImportRowInput[];
    },
  ): Promise<{ batch: StatementImportBatchDocument; duplicate: boolean; balanceReconciliation: { status: string; differencePaise: number | null } }> {
    await this.assertFinanceAccess(actor);
    if (this.recovery) {
      await this.recovery.assertNotSuspended({
        providerId: undefined,
        fundingSourceReference: undefined,
        actionScope: 'STATEMENT_IMPORT',
      });
    }
    const source = await this.sources.findOne({ sourceId: input.sourceId, status: { $ne: 'REVOKED' } }).sort({ sourceVersion: -1 }).exec();
    if (!source) throw new NotFoundException('Configured statement source not found.');
    if (input.provenance === 'SYNTHETIC_ISOLATED' && process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('Synthetic statement imports are prohibited in production.');
    }

    const importKey = `stmt:${source.sourceId}:v${source.sourceVersion}:${input.fileFingerprint}`;
    const existingBatch = await this.batches.findOne({ importKey }).exec();
    if (existingBatch) {
      return { batch: existingBatch, duplicate: true, balanceReconciliation: { status: 'ALREADY_IMPORTED', differencePaise: null } };
    }

    const paginationComplete = input.paginationComplete ?? true;
    const returnedTo = input.returnedPeriodTo ?? input.requestedPeriodTo;
    const coverageStatus =
      !paginationComplete || returnedTo.getTime() < input.requestedPeriodTo.getTime()
        ? 'INCOMPLETE'
        : 'COMPLETE';
    const isAuthoritativeProvenance =
      input.provenance === 'AUTHENTICATED_BANK_API' ||
      input.provenance === 'AUTHENTICATED_PROVIDER_API' ||
      input.provenance === 'INDEPENDENTLY_VERIFIED_BANK' ||
      input.provenance === 'INDEPENDENTLY_VERIFIED_PROVIDER' ||
      (input.provenance === 'SYNTHETIC_ISOLATED' && process.env.NODE_ENV !== 'production');

    return this.transactions.runInTransaction(async (session) => {
      const [batch] = await this.batches.create(
        [
          {
            importKey,
            sourceId: source.sourceId,
            sourceVersion: source.sourceVersion,
            providerId: source.providerId,
            environment: source.environment,
            merchantContext: source.merchantContext,
            fundingContextId: source.fundingContextId,
            maskedAccountRef: source.maskedAccountRef,
            provenance: input.provenance,
            verificationStatus: isAuthoritativeProvenance ? 'VERIFIED' : 'UNVERIFIED',
            status: 'NORMALIZATION_PENDING',
            fileFingerprint: input.fileFingerprint,
            requestedPeriodFrom: input.requestedPeriodFrom,
            requestedPeriodTo: input.requestedPeriodTo,
            returnedPeriodFrom: input.returnedPeriodFrom ?? input.requestedPeriodFrom,
            returnedPeriodTo: returnedTo,
            paginationComplete,
            openingBalancePaise: input.openingBalancePaise ?? null,
            closingBalancePaise: input.closingBalancePaise ?? null,
            balanceType: input.balanceType ?? null,
            coverageStatus,
            originalRowCount: input.rows.length,
            importedBy: actor.userId,
          },
        ],
        { session, ordered: true },
      );

      let accepted = 0;
      let duplicate = 0;
      let credits = 0;
      let debits = 0;

      for (const row of input.rows) {
        if (!Number.isSafeInteger(row.amountPaise) || row.amountPaise <= 0 || row.currency !== 'INR') {
          throw new BadRequestException('Normalized statement transaction requires positive integer INR paise.');
        }
        const rowFingerprint = createHash('sha256')
          .update(
            JSON.stringify({
              providerId: source.providerId,
              environment: source.environment,
              fundingContextId: source.fundingContextId,
              externalTransactionId: row.externalTransactionId ?? null,
              direction: row.direction,
              amountPaise: row.amountPaise,
              classification: row.classification,
              transactionAt: row.transactionAt.toISOString(),
              providerPayoutRef: row.providerPayoutRef ?? null,
              bankTransactionRef: row.bankTransactionRef ?? null,
            }),
          )
          .digest('hex');

        const dupByFingerprint = await this.statementTxns.findOne({ rowFingerprint }).session(session).exec();
        if (dupByFingerprint) {
          duplicate += 1;
          continue;
        }

        if (row.externalTransactionId) {
          const sameExternalId = await this.statementTxns
            .findOne({
              providerId: source.providerId,
              environment: source.environment,
              fundingContextId: source.fundingContextId,
              externalTransactionId: row.externalTransactionId,
            })
            .session(session)
            .exec();
          if (sameExternalId) {
            // Preserve material conflict instead of silently overwriting or merging.
            sameExternalId.conflictingPayloads = [
              ...(sameExternalId.conflictingPayloads || []),
              {
                amountPaise: row.amountPaise,
                direction: row.direction,
                classification: row.classification,
                importBatchId: String(batch!._id),
              },
            ];
            sameExternalId.reconciliationStatus = 'DISPUTED';
            sameExternalId.matchConfidence = 'CONFLICTING_MATCH';
            sameExternalId.matchReason = 'Same externalTransactionId arrived with conflicting financial fields.';
            await sameExternalId.save({ session });
            await this.exceptions.createOrUpdateException(
              {
                exceptionKey: `stmt-conflict:${source.providerId}:${row.externalTransactionId}`,
                category: 'PROVIDER_EVIDENCE_CONFLICT',
                severity: 'CRITICAL_FINANCIAL_RISK',
                divisionId: 'GLOBAL',
                providerId: source.providerId,
                providerEnvironment: source.environment,
                fundingContextId: source.fundingContextId,
                amountPaise: Math.max(sameExternalId.amountPaise, row.amountPaise),
                evidenceReference: row.externalTransactionId,
                isMaterialConflict: true,
                reason: 'Conflicting statement transaction content for same externalTransactionId.',
              },
              session,
            );
            duplicate += 1;
            continue;
          }
        }

        await this.statementTxns.create(
          [
            {
              importBatchId: String(batch!._id),
              sourceId: source.sourceId,
              providerId: source.providerId,
              environment: source.environment,
              merchantContext: source.merchantContext,
              fundingContextId: source.fundingContextId,
              externalTransactionId: row.externalTransactionId ?? null,
              originalTransactionRef: row.originalTransactionRef ?? null,
              providerPayoutRef: row.providerPayoutRef ?? null,
              bankTransactionRef: row.bankTransactionRef ?? null,
              utrOrRrn: row.utrOrRrn ?? null,
              classification: row.classification,
              direction: row.direction,
              amountPaise: row.amountPaise,
              currency: 'INR',
              feePaise: row.feePaise ?? null,
              taxPaise: row.taxPaise ?? null,
              transactionAt: row.transactionAt,
              valueDate: row.valueDate ?? null,
              bookingDate: row.bookingDate ?? null,
              relatedOriginalRef: row.relatedOriginalRef ?? null,
              reversalRef: row.reversalRef ?? null,
              rowFingerprint,
              provenance: input.provenance,
              reconciliationStatus: row.classification === 'UNCLASSIFIED_MOVEMENT' ? 'REVIEW_REQUIRED' : 'UNMATCHED',
            },
          ],
          { session, ordered: true },
        );
        accepted += 1;
        if (row.direction === 'CREDIT') credits += row.amountPaise;
        else debits += row.amountPaise;
      }

      let balanceStatus = 'UNAVAILABLE';
      let balanceDiff: number | null = null;
      if (input.openingBalancePaise != null && input.closingBalancePaise != null) {
        const expectedClosing = input.openingBalancePaise + credits - debits;
        balanceDiff = input.closingBalancePaise - expectedClosing;
        balanceStatus = balanceDiff === 0 ? 'MATCHED' : 'MISMATCHED';
        if (balanceDiff !== 0) {
          await this.exceptions.createOrUpdateException(
            {
              exceptionKey: `stmt-bal:${String(batch!._id)}`,
              category: 'FUNDING_TRANSFER_DISCREPANCY',
              severity: 'HIGH_PRIORITY',
              divisionId: 'GLOBAL',
              providerId: source.providerId,
              providerEnvironment: source.environment,
              fundingContextId: source.fundingContextId,
              amountPaise: Math.abs(balanceDiff),
              evidenceReference: String(batch!._id),
              reason: `Opening/closing balance discrepancy of ${balanceDiff} paise.`,
            },
            session,
          );
        }
      }

      batch!.acceptedRowCount = accepted;
      batch!.duplicateRowCount = duplicate;
      batch!.status = isAuthoritativeProvenance ? 'READY_FOR_RECONCILIATION' : 'REVIEW_REQUIRED';
      batch!.completedAt = new Date();
      await batch!.save({ session });

      await this.outbox.createEvent(
        'payout.statement.imported',
        {
          batchId: String(batch!._id),
          sourceId: source.sourceId,
          acceptedRowCount: accepted,
          duplicateRowCount: duplicate,
          provenance: input.provenance,
          coverageStatus,
          balanceStatus,
        },
        session,
      );

      return { batch: batch!, duplicate: false, balanceReconciliation: { status: balanceStatus, differencePaise: balanceDiff } };
    });
  }

  async verifyImportBatch(
    actor: CurrentUserPayload,
    batchId: string,
    approved: boolean,
    reason: string,
  ): Promise<StatementImportBatchDocument> {
    await this.assertFinanceAccess(actor);
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Verification reason (min 10 chars) is required.');
    }
    const batch = await this.batches.findById(batchId).exec();
    if (!batch) throw new NotFoundException('Statement import batch not found.');
    if (batch.importedBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation prohibits verifying your own statement import.');
    }
    batch.verificationStatus = approved ? 'VERIFIED' : 'REJECTED';
    batch.verifiedBy = actor.userId;
    batch.verifiedAt = new Date();
    batch.status = approved ? 'READY_FOR_RECONCILIATION' : 'REJECTED';
    await batch.save();
    await this.outbox.createEvent('payout.statement.verified', {
      batchId: String(batch._id),
      verificationStatus: batch.verificationStatus,
      verifiedBy: actor.userId,
    });
    return batch;
  }

  /** Run deterministic financial matching across normalized statement transactions. */
  async runReconciliation(
    actor: CurrentUserPayload,
    input: {
      sourceId: string;
      fundingContextId: string;
      divisionId?: string;
      periodFrom: Date;
      periodTo: Date;
      triggerType?: 'MANUAL' | 'SCHEDULED';
    },
  ): Promise<ReconciliationRunDocument> {
    await this.assertFinanceAccess(actor);
    const runKey = `recon:${input.sourceId}:${input.fundingContextId}:${input.periodFrom.toISOString()}:${input.periodTo.toISOString()}`;
    const existingCompleted = await this.runs.findOne({ runKey, status: 'COMPLETED' }).exec();
    if (existingCompleted) return existingCompleted;

    const owner = randomUUID();
    const run = await this.runs.create({
      runKey: `${runKey}:${owner.slice(0, 8)}`,
      sourceId: input.sourceId,
      fundingContextId: input.fundingContextId,
      divisionId: input.divisionId ?? null,
      periodFrom: input.periodFrom,
      periodTo: input.periodTo,
      triggerType: input.triggerType ?? 'MANUAL',
      initiatedBy: actor.userId,
      status: 'IN_PROGRESS',
      claimOwner: owner,
      claimVersion: 1,
      claimExpiresAt: new Date(Date.now() + 60_000),
      startedAt: new Date(),
    });

    const txns = await this.statementTxns
      .find({
        sourceId: input.sourceId,
        fundingContextId: input.fundingContextId,
        reconciliationStatus: { $in: ['UNMATCHED', 'REOPENED'] },
      })
      .exec();

    let processed = 0;
    let matched = 0;
    let unmatched = 0;
    let conflicting = 0;
    let correctionRequired = 0;

    for (const txn of txns) {
      processed += 1;
      const batch = await this.batches.findById(txn.importBatchId).lean().exec();
      const isVerifiedSource = batch?.verificationStatus === 'VERIFIED';

      if (txn.classification === 'CUSTOMER_PAYOUT_DEBIT' || txn.classification === 'PROVIDER_PAYOUT_DEBIT') {
        const refCandidates = [txn.providerPayoutRef, txn.originalTransactionRef, txn.externalTransactionId].filter(Boolean) as string[];
        const inst = refCandidates.length
          ? await this.instructions
              .findOne({
                $or: [
                  { providerPayoutReference: { $in: refCandidates } },
                  { providerOperationId: { $in: refCandidates } },
                ],
              })
              .exec()
          : null;

        if (inst) {
          const contextMatch =
            inst.amountPaise === txn.amountPaise &&
            inst.currency === txn.currency &&
            (inst.providerId === txn.providerId || inst.payoutProviderId === txn.providerId) &&
            inst.payoutProviderEnvironment === txn.environment &&
            (!inst.fundingSourceReference || inst.fundingSourceReference === txn.fundingContextId);

          if (!contextMatch) {
            conflicting += 1;
            txn.reconciliationStatus = 'DISPUTED';
            txn.matchConfidence = 'CONFLICTING_MATCH';
            txn.matchReason = 'Amount, provider, environment, or funding context mismatch against instruction.';
            const exc = await this.exceptions.createOrUpdateException({
              exceptionKey: `recon-mismatch:${String(txn._id)}`,
              category: 'CUSTOMER_PAYABLE_MISMATCH',
              severity: 'CRITICAL_FINANCIAL_RISK',
              divisionId: String(inst.divisionId),
              pickupId: String(inst.pickupId),
              instructionId: String(inst._id),
              providerId: txn.providerId,
              providerEnvironment: txn.environment,
              fundingContextId: txn.fundingContextId,
              amountPaise: txn.amountPaise,
              evidenceReference: txn.externalTransactionId || txn.rowFingerprint,
              isMaterialConflict: true,
              reason: txn.matchReason,
            });
            txn.exceptionId = String(exc._id);
            await txn.save();
            continue;
          }

          if (!isVerifiedSource) {
            // Unverified upload can only create a candidate, never auto-match or authorize posting.
            txn.reconciliationStatus = 'MATCH_CANDIDATE';
            txn.matchConfidence = 'PARTIAL_MATCH_CANDIDATE';
            txn.matchReason = 'Matched reference against unverified statement upload; independent verification required.';
            await txn.save();
            continue;
          }

          const existingPosting = await this.postings
            .findOne({ instructionId: String(inst._id), postingCategory: 'PAYOUT_CONFIRMED' })
            .lean()
            .exec();

          await this.recordAutoMatch(run, txn, 'PAYOUT_INSTRUCTION', String(inst._id), String(inst.divisionId), 'EXACT_REFERENCE_MATCH', 'Exact provider reference, amount, currency, and funding context match.');
          matched += 1;

          if (!existingPosting && inst.state === 'SUCCESSFUL') {
            correctionRequired += 1;
            txn.reconciliationStatus = 'FINANCIAL_CORRECTION_PENDING';
            const exc = await this.exceptions.createOrUpdateException({
              exceptionKey: `recon-missing-post:${String(inst._id)}`,
              category: 'EXTERNAL_SUCCESS_INTERNAL_POSTING_PENDING',
              severity: 'HIGH_PRIORITY',
              divisionId: String(inst.divisionId),
              pickupId: String(inst.pickupId),
              instructionId: String(inst._id),
              providerId: txn.providerId,
              providerEnvironment: txn.environment,
              fundingContextId: txn.fundingContextId,
              amountPaise: inst.amountPaise,
              effectivePaidPaise: inst.amountPaise,
              evidenceReference: txn.externalTransactionId || txn.rowFingerprint,
              reason: 'External statement confirms payout, but internal financial posting is missing.',
            });
            txn.exceptionId = String(exc._id);
          } else {
            txn.reconciliationStatus = 'RECONCILED';
          }
          await txn.save();
          continue;
        }

        // Amount-only fallback check creates candidate only (never auto-matches)
        const amountOnlyMatches = await this.instructions
          .find({ amountPaise: txn.amountPaise, payoutProviderEnvironment: txn.environment })
          .limit(3)
          .lean()
          .exec();
        if (amountOnlyMatches.length > 0) {
          txn.reconciliationStatus = 'MATCH_CANDIDATE';
          txn.matchConfidence = amountOnlyMatches.length > 1 ? 'AMBIGUOUS_MATCH' : 'PARTIAL_MATCH_CANDIDATE';
          txn.matchReason = 'Amount match without authoritative external reference; manual review required.';
          await txn.save();
          continue;
        }

        unmatched += 1;
        txn.reconciliationStatus = 'REVIEW_REQUIRED';
        txn.matchConfidence = 'NO_MATCH';
        txn.matchReason = 'No matching internal payout instruction found.';
        const exc = await this.exceptions.createOrUpdateException({
          exceptionKey: `recon-unmatched:${String(txn._id)}`,
          category: 'UNMATCHED_PROVIDER_TRANSACTION',
          severity: 'HIGH_PRIORITY',
          divisionId: input.divisionId || 'GLOBAL',
          providerId: txn.providerId,
          providerEnvironment: txn.environment,
          fundingContextId: txn.fundingContextId,
          amountPaise: txn.amountPaise,
          evidenceReference: txn.externalTransactionId || txn.rowFingerprint,
          reason: txn.matchReason,
        });
        txn.exceptionId = String(exc._id);
        await txn.save();
        continue;
      }

      if (txn.classification === 'PROVIDER_FUNDING_CREDIT' || txn.classification === 'COMPANY_BANK_DEBIT') {
        const ref = txn.originalTransactionRef || txn.bankTransactionRef || txn.externalTransactionId;
        const ft = ref
          ? await this.postings.findOne({ postingCategory: 'FUNDING_TRANSFER', providerReference: ref }).lean().exec()
          : null;
        if (ft && ft.amountPaise === txn.amountPaise && isVerifiedSource) {
          await this.recordAutoMatch(run, txn, 'FUNDING_TRANSFER', String(ft._id), String(ft.divisionId), 'EXACT_REFERENCE_MATCH', 'Matched funding transfer reference and exact amount.');
          txn.reconciliationStatus = 'RECONCILED';
          matched += 1;
        } else {
          unmatched += 1;
          txn.reconciliationStatus = 'REVIEW_REQUIRED';
          txn.matchConfidence = 'NO_MATCH';
          txn.matchReason = 'One-sided or unverified funding movement.';
          const exc = await this.exceptions.createOrUpdateException({
            exceptionKey: `recon-fund:${String(txn._id)}`,
            category: 'FUNDING_TRANSFER_DISCREPANCY',
            severity: 'HIGH_PRIORITY',
            divisionId: input.divisionId || 'GLOBAL',
            providerId: txn.providerId,
            providerEnvironment: txn.environment,
            fundingContextId: txn.fundingContextId,
            amountPaise: txn.amountPaise,
            evidenceReference: txn.externalTransactionId || txn.rowFingerprint,
            reason: txn.matchReason,
          });
          txn.exceptionId = String(exc._id);
        }
        await txn.save();
        continue;
      }

      if (txn.classification === 'PROVIDER_FEE' || txn.classification === 'VERIFICATION_CHARGE') {
        const ref = txn.originalTransactionRef || txn.externalTransactionId;
        const category = txn.classification === 'PROVIDER_FEE' ? 'PROVIDER_FEE' : 'VERIFICATION_FEE';
        const feePosting = ref
          ? await this.postings.findOne({ postingCategory: category, providerReference: ref }).lean().exec()
          : null;
        if (feePosting && feePosting.amountPaise === txn.amountPaise && isVerifiedSource) {
          await this.recordAutoMatch(
            run,
            txn,
            txn.classification === 'PROVIDER_FEE' ? 'PROVIDER_FEE' : 'VERIFICATION_CHARGE',
            String(feePosting._id),
            String(feePosting.divisionId),
            'EXACT_REFERENCE_MATCH',
            'Matched fee/verification charge posting.',
          );
          txn.reconciliationStatus = 'RECONCILED';
          matched += 1;
        } else {
          unmatched += 1;
          txn.reconciliationStatus = 'REVIEW_REQUIRED';
          txn.matchConfidence = feePosting ? 'CONFLICTING_MATCH' : 'NO_MATCH';
          txn.matchReason = feePosting ? 'Fee amount discrepancy detected.' : 'Unmatched provider/verification charge.';
          const exc = await this.exceptions.createOrUpdateException({
            exceptionKey: `recon-fee:${String(txn._id)}`,
            category: txn.classification === 'PROVIDER_FEE' ? 'PROVIDER_FEE_DISCREPANCY' : 'VERIFICATION_CHARGE_DISCREPANCY',
            severity: 'REVIEW_REQUIRED',
            divisionId: input.divisionId || 'GLOBAL',
            providerId: txn.providerId,
            providerEnvironment: txn.environment,
            fundingContextId: txn.fundingContextId,
            amountPaise: txn.amountPaise,
            evidenceReference: txn.externalTransactionId || txn.rowFingerprint,
            reason: txn.matchReason,
          });
          txn.exceptionId = String(exc._id);
        }
        await txn.save();
        continue;
      }

      // Reversals, funds returns, and unclassified movements remain reviewable without auto-authorizing payouts.
      unmatched += 1;
      txn.reconciliationStatus = 'REVIEW_REQUIRED';
      txn.matchConfidence = 'NO_MATCH';
      txn.matchReason = `Classification ${txn.classification} requires review or independent funds-return correlation.`;
      await txn.save();
    }

    run.processedCount = processed;
    run.matchedCount = matched;
    run.unmatchedCount = unmatched;
    run.conflictingCount = conflicting;
    run.correctionRequiredCount = correctionRequired;
    run.status = unmatched > 0 || conflicting > 0 ? 'PARTIAL' : 'COMPLETED';
    run.completedAt = new Date();
    await run.save();

    if (unmatched > 0 || conflicting > 0) {
      await this.financialSecurity?.raiseOperationalAlert({
        alertKey: `recon_discrepancy:${input.sourceId}`,
        category: 'RECONCILIATION_DISCREPANCY',
        severity: conflicting > 0 ? 'HIGH' : 'MEDIUM',
        divisionId: input.divisionId || 'GLOBAL',
        safeSummary: `Reconciliation run ${String(run._id)} reported ${unmatched} unmatched and ${conflicting} conflicting transactions.`,
      });
    }

    await this.outbox.createEvent('payout.reconciliation.completed', {
      runId: String(run._id),
      sourceId: input.sourceId,
      processedCount: processed,
      matchedCount: matched,
      unmatchedCount: unmatched,
      conflictingCount: conflicting,
    });
    return run;
  }

  private async recordAutoMatch(
    run: ReconciliationRunDocument,
    txn: StatementTransactionDocument,
    targetType: ReconciliationMatch['internalTargetType'],
    targetId: string,
    divisionId: string,
    confidence: MatchingConfidence,
    criteria: string,
  ): Promise<void> {
    await this.matches.create({
      runId: String(run._id),
      statementTransactionId: String(txn._id),
      internalTargetType: targetType,
      internalTargetId: targetId,
      divisionId,
      allocatedPaise: txn.amountPaise,
      confidence,
      matchCriteria: criteria,
      status: 'AUTOMATICALLY_MATCHED',
      evidenceReference: txn.externalTransactionId || txn.rowFingerprint,
      reason: criteria,
      proposalHash: createHash('sha256').update(`${String(txn._id)}:${targetType}:${targetId}:${txn.amountPaise}`).digest('hex'),
    });
    txn.allocatedPaise = txn.amountPaise;
    txn.matchConfidence = confidence;
    txn.matchReason = criteria;
  }

  /** Controlled manual matching maker-checker (prevents self-approval & allocation overflow). */
  async proposeManualMatch(
    actor: CurrentUserPayload,
    input: {
      statementTransactionId: string;
      internalTargetType: ReconciliationMatch['internalTargetType'];
      internalTargetId: string;
      divisionId: string;
      allocatedPaise: number;
      evidenceReference: string;
      reason: string;
    },
  ): Promise<ReconciliationMatchDocument> {
    await this.assertFinanceAccess(actor);
    if (!Number.isSafeInteger(input.allocatedPaise) || input.allocatedPaise <= 0) {
      throw new BadRequestException('Allocated amount must be positive integer paise.');
    }
    if (!input.reason?.trim() || input.reason.trim().length < 10) {
      throw new BadRequestException('Manual match reason (min 10 chars) is required.');
    }
    return this.transactions.runInTransaction(async (session) => {
      const txn = await this.statementTxns.findById(input.statementTransactionId).session(session).exec();
      if (!txn) throw new NotFoundException('Statement transaction not found.');
      if ((txn.allocatedPaise || 0) + input.allocatedPaise > txn.amountPaise) {
        throw new ConflictException('Cumulative allocated amount cannot exceed statement transaction amount.');
      }
      const proposalHash = createHash('sha256')
        .update(`${input.statementTransactionId}:${input.internalTargetType}:${input.internalTargetId}:${input.allocatedPaise}:${input.evidenceReference}`)
        .digest('hex');

      const [match] = await this.matches.create(
        [
          {
            runId: 'MANUAL',
            statementTransactionId: String(txn._id),
            internalTargetType: input.internalTargetType,
            internalTargetId: input.internalTargetId,
            divisionId: input.divisionId,
            allocatedPaise: input.allocatedPaise,
            confidence: 'EXACT_CORRELATED_MATCH',
            matchCriteria: 'MANUAL_MAKER_CHECKER',
            status: 'MANUAL_MATCH_PROPOSED',
            proposedBy: actor.userId,
            evidenceReference: input.evidenceReference.trim(),
            reason: input.reason.trim(),
            proposalHash,
          },
        ],
        { session, ordered: true },
      );
      txn.reconciliationStatus = 'MANUAL_MATCH_PROPOSED';
      await txn.save({ session });
      return match!;
    });
  }

  async approveManualMatch(actor: CurrentUserPayload, matchId: string, expectedProposalHash?: string): Promise<ReconciliationMatchDocument> {
    await this.assertFinanceAccess(actor);
    return this.transactions.runInTransaction(async (session) => {
      const proposal = await this.matches.findById(matchId).session(session).exec();
      if (!proposal) throw new NotFoundException('Manual match proposal not found.');
      if (proposal.status !== 'MANUAL_MATCH_PROPOSED') {
        throw new ConflictException('Only MANUAL_MATCH_PROPOSED records can be approved.');
      }
      if (proposal.proposedBy === actor.userId) {
        throw new ForbiddenException('Maker-checker separation prohibits approving your own manual match proposal.');
      }
      if (expectedProposalHash && proposal.proposalHash !== expectedProposalHash) {
        throw new ConflictException('Manual match proposal changed since review; approval invalidated.');
      }

      const txn = await this.statementTxns.findById(proposal.statementTransactionId).session(session).exec();
      if (!txn) throw new NotFoundException('Statement transaction not found.');
      if ((txn.allocatedPaise || 0) + proposal.allocatedPaise > txn.amountPaise) {
        throw new ConflictException('Concurrent allocation would exceed statement transaction amount.');
      }

      const approved = await this.matches
        .findOneAndUpdate(
          { _id: matchId, status: 'MANUAL_MATCH_PROPOSED' },
          { $set: { status: 'MANUAL_MATCH_APPROVED', approvedBy: actor.userId, approvedAt: new Date() } },
          { new: true },
        )
        .session(session)
        .exec();
      if (!approved) throw new ConflictException('Manual match proposal state changed concurrently.');

      txn.allocatedPaise = (txn.allocatedPaise || 0) + proposal.allocatedPaise;
      txn.reconciliationStatus = txn.allocatedPaise === txn.amountPaise ? 'RECONCILED' : 'MANUAL_MATCH_APPROVED';
      await txn.save({ session });

      await this.outbox.createEvent(
        'payout.reconciliation.manual_match_approved',
        { matchId: String(approved._id), statementTransactionId: String(txn._id), allocatedPaise: proposal.allocatedPaise },
        session,
      );
      return approved;
    });
  }

  async rejectManualMatch(actor: CurrentUserPayload, matchId: string, reason: string): Promise<ReconciliationMatchDocument> {
    await this.assertFinanceAccess(actor);
    const note = reason?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Rejection reason (min 10 chars) is required.');
    }
    const proposal = await this.matches.findById(matchId).exec();
    if (!proposal) throw new NotFoundException('Manual match proposal not found.');
    if (proposal.status !== 'MANUAL_MATCH_PROPOSED') {
      throw new ConflictException('Only MANUAL_MATCH_PROPOSED records can be rejected.');
    }
    if (proposal.proposedBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation prohibits rejecting your own proposal.');
    }
    proposal.status = 'MANUAL_MATCH_REJECTED';
    proposal.rejectedBy = actor.userId;
    proposal.reason = `${proposal.reason} | Rejected: ${note}`;
    await proposal.save();
    await this.statementTxns.updateOne({ _id: proposal.statementTransactionId }, { $set: { reconciliationStatus: 'REVIEW_REQUIRED' } }).exec();
    return proposal;
  }

  async closePeriod(
    actor: CurrentUserPayload,
    input: { sourceId: string; fundingContextId: string; divisionId?: string; periodFrom: Date; periodTo: Date; notes: string },
  ): Promise<ReconciliationPeriodClosureDocument> {
    await this.assertFinanceAccess(actor, true, input.divisionId);
    const note = input.notes?.trim();
    if (!note || note.length < 10) {
      throw new BadRequestException('Period closure notes (min 10 chars) are required.');
    }
    const incompleteBatches = await this.batches
      .countDocuments({ sourceId: input.sourceId, coverageStatus: { $ne: 'COMPLETE' } })
      .exec();
    if (incompleteBatches > 0) {
      throw new ConflictException('Cannot mark period fully reconciled while statement coverage is incomplete.');
    }
    const openDiscrepancies = await this.statementTxns
      .countDocuments({
        sourceId: input.sourceId,
        fundingContextId: input.fundingContextId,
        reconciliationStatus: { $in: ['UNMATCHED', 'REVIEW_REQUIRED', 'DISPUTED', 'FINANCIAL_CORRECTION_PENDING', 'MANUAL_MATCH_PROPOSED'] },
      })
      .exec();
    if (openDiscrepancies > 0) {
      throw new ConflictException(`Cannot close reconciliation period with ${openDiscrepancies} unresolved transaction(s).`);
    }
    const periodKey = `period:${input.sourceId}:${input.fundingContextId}:${input.periodFrom.toISOString()}:${input.periodTo.toISOString()}`;
    return this.closures.create({
      periodKey,
      sourceId: input.sourceId,
      fundingContextId: input.fundingContextId,
      divisionId: input.divisionId ?? null,
      periodFrom: input.periodFrom,
      periodTo: input.periodTo,
      status: 'FULLY_RECONCILED',
      closedBy: actor.userId,
      closedAt: new Date(),
      notes: note,
    });
  }

  async getOverview(actor: CurrentUserPayload, divisionId?: string) {
    await this.assertFinanceAccess(actor, true, divisionId);
    const batchRows = await this.batches.find().sort({ createdAt: -1 }).limit(50).lean().exec();
    const txns = await this.statementTxns.find().limit(500).lean().exec();
    const latestRun = await this.runs.findOne().sort({ createdAt: -1 }).lean().exec();
    const matched = txns.filter((t) => t.reconciliationStatus === 'RECONCILED' || t.reconciliationStatus === 'AUTOMATICALLY_MATCHED');
    const unmatched = txns.filter((t) => ['UNMATCHED', 'REVIEW_REQUIRED', 'MATCH_CANDIDATE', 'MANUAL_MATCH_PROPOSED'].includes(t.reconciliationStatus));
    const conflicting = txns.filter((t) => t.reconciliationStatus === 'DISPUTED');
    const correctionsPending = txns.filter((t) => t.reconciliationStatus === 'FINANCIAL_CORRECTION_PENDING');

    const sumPaise = (list: typeof txns) => list.reduce((acc, r) => acc + Number(r.amountPaise || 0), 0);
    return {
      coverage: {
        totalBatches: batchRows.length,
        completeBatches: batchRows.filter((b) => b.coverageStatus === 'COMPLETE').length,
        incompleteBatches: batchRows.filter((b) => b.coverageStatus !== 'COMPLETE').length,
      },
      counts: {
        importedTransactions: txns.length,
        matchedCount: matched.length,
        unmatchedCount: unmatched.length,
        conflictingCount: conflicting.length,
        pendingCorrectionsCount: correctionsPending.length,
      },
      totalsPaise: {
        matchedPaise: sumPaise(matched),
        unmatchedPaise: sumPaise(unmatched),
        debitTotalPaise: sumPaise(txns.filter((t) => t.direction === 'DEBIT')),
        creditTotalPaise: sumPaise(txns.filter((t) => t.direction === 'CREDIT')),
      },
      latestRun,
      batches: batchRows,
    };
  }

  async listTransactions(
    actor: CurrentUserPayload,
    filter: { sourceId?: string; status?: string; classification?: string; divisionId?: string } = {},
  ) {
    await this.assertFinanceAccess(actor, true, filter.divisionId);
    const q: Record<string, unknown> = {};
    if (filter.sourceId) q.sourceId = filter.sourceId;
    if (filter.status) q.reconciliationStatus = filter.status;
    if (filter.classification) q.classification = filter.classification;
    return this.statementTxns.find(q).sort({ transactionAt: -1 }).limit(200).lean().exec();
  }

  async getTransactionDetails(actor: CurrentUserPayload, statementTransactionId: string, divisionId?: string) {
    await this.assertFinanceAccess(actor, true, divisionId);
    const txn = await this.statementTxns.findById(statementTransactionId).lean().exec();
    if (!txn) throw new NotFoundException('Statement transaction not found.');
    const txnMatches = await this.matches.find({ statementTransactionId }).lean().exec();
    return { transaction: txn, matches: txnMatches };
  }

  async exportReconciliationCsv(actor: CurrentUserPayload, divisionId?: string): Promise<string> {
    await this.assertFinanceAccess(actor, true, divisionId);
    const rows = await this.statementTxns.find().sort({ transactionAt: -1 }).limit(500).lean().exec();
    const header = ['transactionAt', 'sourceId', 'classification', 'direction', 'amountPaise', 'currency', 'externalTransactionId', 'reconciliationStatus', 'matchConfidence'];
    const lines = [
      header.map(sanitizeCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.transactionAt ? new Date(r.transactionAt).toISOString() : '',
          r.sourceId,
          r.classification,
          r.direction,
          r.amountPaise,
          r.currency,
          r.externalTransactionId || '',
          r.reconciliationStatus,
          r.matchConfidence || '',
        ]
          .map(sanitizeCsvCell)
          .join(','),
      ),
    ];
    return lines.join('\n');
  }

  async runScheduledReconciliationBatch(
    options?: { forceEnableInTest?: boolean },
  ): Promise<Array<{ sourceId: string; runId: string; status: string }>> {
    if (!options?.forceEnableInTest && (process.env.NODE_ENV === 'production' || process.env.PAYOUT_RECONCILIATION_WORKER_ENABLED !== 'true')) {
      return [];
    }
    const readyBatches = await this.batches.find({ status: 'READY_FOR_RECONCILIATION' }).limit(10).lean().exec();
    const results: Array<{ sourceId: string; runId: string; status: string }> = [];
    for (const batch of readyBatches) {
      const run = await this.runReconciliation(
        { userId: 'SYSTEM_RECON_WORKER', roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN },
        {
          sourceId: batch.sourceId,
          fundingContextId: batch.fundingContextId,
          periodFrom: batch.requestedPeriodFrom,
          periodTo: batch.requestedPeriodTo,
          triggerType: 'SCHEDULED',
        },
      );
      results.push({ sourceId: batch.sourceId, runId: String(run._id), status: run.status });
    }
    return results;
  }
}
