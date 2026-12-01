import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type StatementSourceDocument = HydratedDocument<StatementSource>;
export type StatementImportBatchDocument = HydratedDocument<StatementImportBatch>;
export type StatementTransactionDocument = HydratedDocument<StatementTransaction>;
export type ReconciliationRunDocument = HydratedDocument<ReconciliationRun>;
export type ReconciliationMatchDocument = HydratedDocument<ReconciliationMatch>;
export type ReconciliationPeriodClosureDocument = HydratedDocument<ReconciliationPeriodClosure>;

export type StatementProvenance =
  | 'AUTHENTICATED_BANK_API'
  | 'AUTHENTICATED_PROVIDER_API'
  | 'INDEPENDENTLY_VERIFIED_BANK'
  | 'INDEPENDENTLY_VERIFIED_PROVIDER'
  | 'UNVERIFIED_UPLOAD'
  | 'SYNTHETIC_ISOLATED';

export type StatementImportStatus =
  | 'RECEIVED'
  | 'VALIDATION_PENDING'
  | 'VALIDATED'
  | 'VALIDATION_FAILED'
  | 'NORMALIZATION_PENDING'
  | 'NORMALIZED'
  | 'REVIEW_REQUIRED'
  | 'READY_FOR_RECONCILIATION'
  | 'RECONCILIATION_IN_PROGRESS'
  | 'RECONCILED'
  | 'PARTIALLY_RECONCILED'
  | 'REJECTED';

export type StatementTransactionClassification =
  | 'CUSTOMER_PAYOUT_DEBIT'
  | 'COMPANY_BANK_DEBIT'
  | 'COMPANY_BANK_CREDIT'
  | 'PROVIDER_FUNDING_DEBIT'
  | 'PROVIDER_FUNDING_CREDIT'
  | 'PROVIDER_PAYOUT_DEBIT'
  | 'PROVIDER_PAYOUT_REVERSAL'
  | 'PAYOUT_FUNDS_RETURN'
  | 'PROVIDER_FEE'
  | 'PROVIDER_FEE_REFUND'
  | 'VERIFICATION_CHARGE'
  | 'VERIFICATION_CHARGE_REFUND'
  | 'TAX_COMPONENT'
  | 'FUNDING_WITHDRAWAL'
  | 'INTERNAL_ACCOUNT_TRANSFER'
  | 'UNCLASSIFIED_MOVEMENT';

export type ReconciliationLifecycleStatus =
  | 'UNMATCHED'
  | 'MATCH_CANDIDATE'
  | 'AUTOMATICALLY_MATCHED'
  | 'REVIEW_REQUIRED'
  | 'MANUAL_MATCH_PROPOSED'
  | 'MANUAL_MATCH_APPROVED'
  | 'MANUAL_MATCH_REJECTED'
  | 'FINANCIAL_CORRECTION_PENDING'
  | 'FINANCIAL_CORRECTION_COMPLETED'
  | 'RECONCILED'
  | 'DISPUTED'
  | 'REOPENED';

export type MatchingConfidence =
  | 'EXACT_REFERENCE_MATCH'
  | 'EXACT_CORRELATED_MATCH'
  | 'GROUPED_MATCH_CANDIDATE'
  | 'PARTIAL_MATCH_CANDIDATE'
  | 'AMBIGUOUS_MATCH'
  | 'NO_MATCH'
  | 'CONFLICTING_MATCH';

export type BalanceType =
  | 'AVAILABLE'
  | 'LEDGER'
  | 'PENDING'
  | 'RESERVED'
  | 'PROVIDER_WALLET'
  | 'BANK_ACCOUNT';

export type CapabilityMaturity =
  | 'DOCUMENTED'
  | 'IMPLEMENTED'
  | 'CONFIGURED'
  | 'MERCHANT_ENTITLED'
  | 'EXTERNALLY_ACCEPTED'
  | 'UNSUPPORTED'
  | 'UNVERIFIED';

@Schema({ timestamps: true })
export class StatementSource {
  @Prop({ required: true, trim: true })
  sourceId!: string;

  @Prop({ required: true, min: 1 })
  sourceVersion!: number;

  @Prop({ required: true, enum: ['BANK_API', 'PROVIDER_API', 'BANK_CSV', 'PROVIDER_CSV', 'SYNTHETIC_ISOLATED'] })
  sourceType!: 'BANK_API' | 'PROVIDER_API' | 'BANK_CSV' | 'PROVIDER_CSV' | 'SYNTHETIC_ISOLATED';

  @Prop({ required: true, trim: true })
  providerId!: string;

  @Prop({ required: true, enum: ['SANDBOX', 'PRODUCTION'] })
  environment!: 'SANDBOX' | 'PRODUCTION';

  @Prop({ required: true, trim: true, default: 'DEFAULT' })
  merchantContext!: string;

  @Prop({ required: true, trim: true })
  fundingContextId!: string;

  @Prop({ required: true, default: 'INR' })
  currency!: 'INR';

  @Prop({ required: true, trim: true })
  maskedAccountRef!: string;

  @Prop({ required: true, enum: ['CANONICAL_CSV', 'PROVIDER_JSON', 'BANK_API_V1'] })
  statementFormat!: 'CANONICAL_CSV' | 'PROVIDER_JSON' | 'BANK_API_V1';

  @Prop({ type: [String], default: [] })
  supportedTransactionTypes!: StatementTransactionClassification[];

  @Prop({ required: true, trim: true })
  verificationMethod!: string;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  capabilities!: Record<string, CapabilityMaturity>;

  @Prop({ required: true, enum: ['DRAFT', 'CONFIGURED', 'SUSPENDED', 'REVOKED'], default: 'CONFIGURED' })
  status!: 'DRAFT' | 'CONFIGURED' | 'SUSPENDED' | 'REVOKED';

  @Prop({ type: Date, default: () => new Date() })
  effectiveFrom!: Date;

  @Prop({ required: true })
  createdBy!: string;
}

export const StatementSourceSchema = SchemaFactory.createForClass(StatementSource);
StatementSourceSchema.index({ sourceId: 1, sourceVersion: -1 }, { unique: true });

@Schema({ timestamps: true })
export class StatementImportBatch {
  @Prop({ required: true, unique: true })
  importKey!: string;

  @Prop({ required: true })
  sourceId!: string;

  @Prop({ required: true })
  sourceVersion!: number;

  @Prop({ required: true })
  providerId!: string;

  @Prop({ required: true, enum: ['SANDBOX', 'PRODUCTION'] })
  environment!: 'SANDBOX' | 'PRODUCTION';

  @Prop({ required: true, default: 'DEFAULT' })
  merchantContext!: string;

  @Prop({ required: true })
  fundingContextId!: string;

  @Prop({ required: true })
  maskedAccountRef!: string;

  @Prop({ type: String, required: true })
  provenance!: StatementProvenance;

  @Prop({ required: true, enum: ['UNVERIFIED', 'VERIFIED', 'REJECTED'], default: 'UNVERIFIED' })
  verificationStatus!: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';

  @Prop({ type: String, default: null })
  verifiedBy?: string | null;

  @Prop({ type: Date, default: null })
  verifiedAt?: Date | null;

  @Prop({ type: String, required: true, default: 'RECEIVED' })
  status!: StatementImportStatus;

  @Prop({ required: true })
  fileFingerprint!: string;

  @Prop({ type: Date, required: true })
  requestedPeriodFrom!: Date;

  @Prop({ type: Date, required: true })
  requestedPeriodTo!: Date;

  @Prop({ type: Date, default: null })
  returnedPeriodFrom?: Date | null;

  @Prop({ type: Date, default: null })
  returnedPeriodTo?: Date | null;

  @Prop({ default: true })
  paginationComplete!: boolean;

  @Prop({ type: Number, default: null })
  openingBalancePaise?: number | null;

  @Prop({ type: Number, default: null })
  closingBalancePaise?: number | null;

  @Prop({ type: String, default: null })
  balanceType?: BalanceType | null;

  @Prop({ required: true, enum: ['COMPLETE', 'INCOMPLETE', 'GAP_DETECTED'], default: 'COMPLETE' })
  coverageStatus!: 'COMPLETE' | 'INCOMPLETE' | 'GAP_DETECTED';

  @Prop({ default: 0 })
  originalRowCount!: number;

  @Prop({ default: 0 })
  acceptedRowCount!: number;

  @Prop({ default: 0 })
  rejectedRowCount!: number;

  @Prop({ default: 0 })
  duplicateRowCount!: number;

  @Prop({ type: [String], default: [] })
  validationErrors!: string[];

  @Prop({ required: true })
  importedBy!: string;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;
}

export const StatementImportBatchSchema = SchemaFactory.createForClass(StatementImportBatch);
StatementImportBatchSchema.index({ sourceId: 1, fileFingerprint: 1 });

@Schema({ timestamps: true })
export class StatementTransaction {
  @Prop({ required: true, index: true })
  importBatchId!: string;

  @Prop({ required: true })
  sourceId!: string;

  @Prop({ required: true })
  providerId!: string;

  @Prop({ required: true, enum: ['SANDBOX', 'PRODUCTION'] })
  environment!: 'SANDBOX' | 'PRODUCTION';

  @Prop({ required: true, default: 'DEFAULT' })
  merchantContext!: string;

  @Prop({ required: true })
  fundingContextId!: string;

  @Prop({ type: String, default: null })
  externalTransactionId?: string | null;

  @Prop({ type: String, default: null })
  originalTransactionRef?: string | null;

  @Prop({ type: String, default: null })
  providerPayoutRef?: string | null;

  @Prop({ type: String, default: null })
  bankTransactionRef?: string | null;

  @Prop({ type: String, default: null })
  utrOrRrn?: string | null;

  @Prop({ type: String, required: true })
  classification!: StatementTransactionClassification;

  @Prop({ required: true, enum: ['DEBIT', 'CREDIT'] })
  direction!: 'DEBIT' | 'CREDIT';

  @Prop({ required: true, min: 1 })
  amountPaise!: number;

  @Prop({ required: true, default: 'INR' })
  currency!: 'INR';

  @Prop({ type: Number, default: null })
  feePaise?: number | null;

  @Prop({ type: Number, default: null })
  taxPaise?: number | null;

  @Prop({ type: Date, required: true })
  transactionAt!: Date;

  @Prop({ type: Date, default: null })
  valueDate?: Date | null;

  @Prop({ type: Date, default: null })
  bookingDate?: Date | null;

  @Prop({ type: String, default: null })
  relatedOriginalRef?: string | null;

  @Prop({ type: String, default: null })
  reversalRef?: string | null;

  @Prop({ required: true })
  rowFingerprint!: string;

  @Prop({ type: String, required: true })
  provenance!: StatementProvenance;

  @Prop({ required: true, default: '1.0' })
  normalizationVersion!: string;

  @Prop({ type: String, required: true, default: 'UNMATCHED' })
  reconciliationStatus!: ReconciliationLifecycleStatus;

  @Prop({ default: 0, min: 0 })
  allocatedPaise!: number;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  conflictingPayloads!: Record<string, unknown>[];

  @Prop({ type: String, default: null })
  exceptionId?: string | null;

  @Prop({ type: String, default: null })
  matchConfidence?: MatchingConfidence | null;

  @Prop({ type: String, default: null })
  matchReason?: string | null;
}

export const StatementTransactionSchema = SchemaFactory.createForClass(StatementTransaction);
StatementTransactionSchema.index(
  { providerId: 1, environment: 1, fundingContextId: 1, externalTransactionId: 1 },
  { unique: true, partialFilterExpression: { externalTransactionId: { $type: 'string' } } },
);
StatementTransactionSchema.index({ rowFingerprint: 1 }, { unique: true });

@Schema({ timestamps: true })
export class ReconciliationRun {
  @Prop({ required: true, unique: true })
  runKey!: string;

  @Prop({ required: true })
  sourceId!: string;

  @Prop({ required: true })
  fundingContextId!: string;

  @Prop({ type: String, default: null })
  divisionId?: string | null;

  @Prop({ type: Date, required: true })
  periodFrom!: Date;

  @Prop({ type: Date, required: true })
  periodTo!: Date;

  @Prop({ required: true, enum: ['MANUAL', 'SCHEDULED'] })
  triggerType!: 'MANUAL' | 'SCHEDULED';

  @Prop({ required: true })
  initiatedBy!: string;

  @Prop({ required: true, default: '1.0' })
  matchingPolicyVersion!: string;

  @Prop({ required: true, enum: ['QUEUED', 'CLAIMED', 'IN_PROGRESS', 'COMPLETED', 'PARTIAL', 'FAILED'], default: 'QUEUED' })
  status!: 'QUEUED' | 'CLAIMED' | 'IN_PROGRESS' | 'COMPLETED' | 'PARTIAL' | 'FAILED';

  @Prop({ type: String, default: null })
  claimOwner?: string | null;

  @Prop({ default: 0 })
  claimVersion!: number;

  @Prop({ type: Date, default: null })
  claimExpiresAt?: Date | null;

  @Prop({ type: Date, default: null })
  startedAt?: Date | null;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;

  @Prop({ default: 0 })
  processedCount!: number;

  @Prop({ default: 0 })
  matchedCount!: number;

  @Prop({ default: 0 })
  unmatchedCount!: number;

  @Prop({ default: 0 })
  conflictingCount!: number;

  @Prop({ default: 0 })
  correctionRequiredCount!: number;

  @Prop({ type: String, default: null })
  failureReason?: string | null;
}

export const ReconciliationRunSchema = SchemaFactory.createForClass(ReconciliationRun);

@Schema({ timestamps: true })
export class ReconciliationMatch {
  @Prop({ required: true, index: true })
  runId!: string;

  @Prop({ required: true, index: true })
  statementTransactionId!: string;

  @Prop({
    required: true,
    enum: ['PAYOUT_INSTRUCTION', 'FUNDING_TRANSFER', 'PROVIDER_FEE', 'VERIFICATION_CHARGE', 'REVERSAL', 'FUNDS_RETURN'],
  })
  internalTargetType!: 'PAYOUT_INSTRUCTION' | 'FUNDING_TRANSFER' | 'PROVIDER_FEE' | 'VERIFICATION_CHARGE' | 'REVERSAL' | 'FUNDS_RETURN';

  @Prop({ required: true })
  internalTargetId!: string;

  @Prop({ type: String, default: null })
  divisionId?: string | null;

  @Prop({ required: true, min: 1 })
  allocatedPaise!: number;

  @Prop({ type: String, required: true })
  confidence!: MatchingConfidence;

  @Prop({ required: true })
  matchCriteria!: string;

  @Prop({
    required: true,
    enum: ['AUTOMATICALLY_MATCHED', 'MANUAL_MATCH_PROPOSED', 'MANUAL_MATCH_APPROVED', 'MANUAL_MATCH_REJECTED', 'REOPENED'],
  })
  status!: 'AUTOMATICALLY_MATCHED' | 'MANUAL_MATCH_PROPOSED' | 'MANUAL_MATCH_APPROVED' | 'MANUAL_MATCH_REJECTED' | 'REOPENED';

  @Prop({ type: String, default: null })
  proposedBy?: string | null;

  @Prop({ type: String, default: null })
  approvedBy?: string | null;

  @Prop({ type: String, default: null })
  rejectedBy?: string | null;

  @Prop({ type: Date, default: null })
  approvedAt?: Date | null;

  @Prop({ type: String, default: null })
  evidenceReference?: string | null;

  @Prop({ required: true })
  reason!: string;

  @Prop({ required: true })
  proposalHash!: string;
}

export const ReconciliationMatchSchema = SchemaFactory.createForClass(ReconciliationMatch);
ReconciliationMatchSchema.index({ statementTransactionId: 1, internalTargetType: 1, internalTargetId: 1 }, { unique: true });

@Schema({ timestamps: true })
export class ReconciliationPeriodClosure {
  @Prop({ required: true, unique: true })
  periodKey!: string;

  @Prop({ required: true })
  sourceId!: string;

  @Prop({ required: true })
  fundingContextId!: string;

  @Prop({ type: String, default: null })
  divisionId?: string | null;

  @Prop({ type: Date, required: true })
  periodFrom!: Date;

  @Prop({ type: Date, required: true })
  periodTo!: Date;

  @Prop({
    required: true,
    enum: [
      'FULLY_RECONCILED',
      'PARTIALLY_RECONCILED',
      'STATEMENT_INCOMPLETE',
      'DISCREPANCIES_OPEN',
      'CORRECTIONS_PENDING',
      'CLOSED_WITH_APPROVED_EXCEPTIONS',
    ],
  })
  status!:
    | 'FULLY_RECONCILED'
    | 'PARTIALLY_RECONCILED'
    | 'STATEMENT_INCOMPLETE'
    | 'DISCREPANCIES_OPEN'
    | 'CORRECTIONS_PENDING'
    | 'CLOSED_WITH_APPROVED_EXCEPTIONS';

  @Prop({ required: true })
  closedBy!: string;

  @Prop({ type: Date, required: true })
  closedAt!: Date;

  @Prop({ type: Date, default: null })
  reopenedAt?: Date | null;

  @Prop({ required: true })
  notes!: string;
}

export const ReconciliationPeriodClosureSchema = SchemaFactory.createForClass(ReconciliationPeriodClosure);
