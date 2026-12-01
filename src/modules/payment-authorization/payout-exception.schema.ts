import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type PayoutFinancialExceptionDocument = HydratedDocument<PayoutFinancialException>;
export type PayoutFinancialExceptionEventDocument = HydratedDocument<PayoutFinancialExceptionEvent>;

export type FinancialExceptionCategory =
  | 'EXTERNAL_PAYMENT_OUTCOME_UNKNOWN'
  | 'EXTERNAL_PAYMENT_DEFINITIVELY_FAILED'
  | 'EXTERNAL_SUCCESS_INTERNAL_POSTING_PENDING'
  | 'PAYOUT_REVERSAL_PENDING_COMPENSATION'
  | 'PARTIAL_REVERSAL'
  | 'FULL_REVERSAL'
  | 'DUPLICATE_PAYMENT_SUSPECTED'
  | 'DUPLICATE_PAYMENT_CONFIRMED'
  | 'PROVIDER_EVIDENCE_CONFLICT'
  | 'UNMATCHED_PROVIDER_TRANSACTION'
  | 'UNMATCHED_BANK_TRANSACTION'
  | 'FUNDING_TRANSFER_DISCREPANCY'
  | 'PROVIDER_FEE_DISCREPANCY'
  | 'VERIFICATION_CHARGE_DISCREPANCY'
  | 'FEE_REFUND_DISCREPANCY'
  | 'ACCOUNTING_MAPPING_MISSING'
  | 'ACCOUNTING_POLICY_CONFLICT'
  | 'CUSTOMER_PAYABLE_MISMATCH'
  | 'REPLACEMENT_PAYMENT_REVIEW_REQUIRED'
  | 'DISASTER_RECOVERY_RECONCILIATION_REQUIRED';

export type FinancialExceptionSeverity =
  | 'INFORMATIONAL'
  | 'REVIEW_REQUIRED'
  | 'HIGH_PRIORITY'
  | 'CRITICAL_FINANCIAL_RISK';

export type FinancialExceptionStatus =
  | 'OPEN'
  | 'UNDER_INVESTIGATION'
  | 'AWAITING_AUTHORITATIVE_EVIDENCE'
  | 'AWAITING_ACCOUNTING_REVIEW'
  | 'AWAITING_APPROVAL'
  | 'APPROVED_FOR_INTERNAL_CORRECTION'
  | 'INTERNAL_CORRECTION_PENDING'
  | 'INTERNAL_CORRECTION_COMPLETED'
  | 'APPROVED_FOR_CONTROLLED_REPAYMENT'
  | 'REPAYMENT_PENDING'
  | 'RECONCILIATION_REQUIRED'
  | 'RESOLVED'
  | 'REJECTED';

@Schema({ collection: 'payoutfinancialexceptions', timestamps: true, optimisticConcurrency: true })
export class PayoutFinancialException {
  @Prop({ type: String, required: true, unique: true, immutable: true }) exceptionKey: string;
  @Prop({ type: String, required: true }) category: FinancialExceptionCategory;
  @Prop({ type: String, required: true, default: 'REVIEW_REQUIRED' }) severity: FinancialExceptionSeverity;
  @Prop({ type: String, required: true, default: 'OPEN' }) status: FinancialExceptionStatus;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true })
  divisionId: string;
  @Prop({ type: String, default: null, index: true }) pickupId?: string | null;
  @Prop({ type: String, default: null }) customerId?: string | null;
  @Prop({ type: String, default: null }) employeeProfileId?: string | null;
  @Prop({ type: String, default: null, index: true }) instructionId?: string | null;
  @Prop({ type: String, default: null }) settlementId?: string | null;
  @Prop({ type: String, default: null }) originalOperationId?: string | null;
  @Prop({ type: String, required: true }) providerId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'] }) providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, default: null }) fundingContextId?: string | null;
  @Prop({ type: Number, required: true, min: 0 }) amountPaise: number;
  @Prop({ type: String, required: true, enum: ['INR'], default: 'INR' }) currency: 'INR';
  @Prop({ type: Number, required: true, default: 0, min: 0 }) effectivePaidPaise: number;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) confirmedReversedPaise: number;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) fundsReturnedPaise: number;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) previouslyReplacedPaise: number;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) activeRepaymentCommitmentPaise: number;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) outstandingObligationPaise: number;
  @Prop({ type: Boolean, required: true, default: false }) nonExecutionConfirmed: boolean;
  @Prop({ type: Boolean, required: true, default: false }) originalOperationLocked: boolean;
  @Prop({ type: String, default: null }) beneficiaryFingerprint?: string | null;
  @Prop({ type: String, default: null }) compensationEvidenceReference?: string | null;
  @Prop({ type: String, default: null }) postingId?: string | null;
  @Prop({ type: String, default: null }) journalId?: string | null;
  @Prop({ type: Number, default: null }) accountingPolicyVersion?: number | null;
  @Prop({ type: [String], default: [] }) evidenceReferences: string[];
  @Prop({ type: [String], default: [] }) appliedFundsReturnRefs: string[];
  @Prop({ type: Number, required: true, default: 0, min: 0 }) conflictingEvidenceCount: number;
  @Prop({ type: Boolean, required: true, default: false }) reversalCompensationCompleted: boolean;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) assignedInvestigatorId?: string | null;
  @Prop({ type: String, default: null }) investigationNotes?: string | null;
  @Prop({ type: Date, default: null }) lastInvestigatedAt?: Date | null;
  @Prop({ type: String, default: null }) proposedCompensationType?: string | null;
  @Prop({ type: Number, default: null }) proposedCompensationPaise?: number | null;
  @Prop({ type: String, default: null }) proposedCompensationDebitCode?: string | null;
  @Prop({ type: String, default: null }) proposedCompensationCreditCode?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) proposedBy?: string | null;
  @Prop({ type: Number, default: null }) requestedRepaymentPaise?: number | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) repaymentRequestedBy?: string | null;
  @Prop({ type: String, default: null }) approvedDestinationSnapshot?: string | null;
  @Prop({ type: Number, default: null }) approvedBeneficiaryVersion?: number | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) approvedBy?: string | null;
  @Prop({ type: Date, default: null }) approvedAt?: Date | null;
  @Prop({ type: Date, default: null }) approvalExpiresAt?: Date | null;
  @Prop({ type: Date, default: null }) approvalConsumedAt?: Date | null;
  @Prop({ type: String, default: null }) replacementInstructionId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) closedBy?: string | null;
  @Prop({ type: Date, default: null }) closedAt?: Date | null;
  @Prop({ type: String, default: null }) closureNotes?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const PayoutFinancialExceptionSchema = SchemaFactory.createForClass(PayoutFinancialException);
PayoutFinancialExceptionSchema.index({ divisionId: 1, status: 1, severity: 1 });
PayoutFinancialExceptionSchema.index({ instructionId: 1, category: 1 });

@Schema({ collection: 'payoutfinancialexceptionevents', timestamps: { createdAt: true, updatedAt: false } })
export class PayoutFinancialExceptionEvent {
  @Prop({ type: String, required: true, unique: true }) correlationKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PayoutFinancialException', required: true, index: true })
  exceptionId: string;
  @Prop({ type: String, required: true }) action: string;
  @Prop({ type: String, required: true }) priorStatus: string;
  @Prop({ type: String, required: true }) resultingStatus: string;
  @Prop({ type: String, required: true }) actorId: string;
  @Prop({ type: String, required: true }) actorRole: string;
  @Prop({ type: String, required: true }) reason: string;
  @Prop({ type: [String], default: [] }) evidenceReferences: string[];
  @Prop({ type: Date, required: true }) occurredAt: Date;
  createdAt?: Date;
}
export const PayoutFinancialExceptionEventSchema = SchemaFactory.createForClass(PayoutFinancialExceptionEvent);
PayoutFinancialExceptionEventSchema.index({ exceptionId: 1, occurredAt: -1 });
