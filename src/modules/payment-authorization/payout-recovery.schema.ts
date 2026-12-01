import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type PayoutRetryPolicyDocument = HydratedDocument<PayoutRetryPolicy>;
export type PayoutRecoveryRecordDocument = HydratedDocument<PayoutRecoveryRecord>;
export type PayoutSuspensionScopeDocument = HydratedDocument<PayoutSuspensionScope>;
export type PayoutRecoveryEventDocument = HydratedDocument<PayoutRecoveryEvent>;

export type PayoutFailureCategory =
  | 'TRANSIENT_PROVIDER_ERROR'
  | 'RATE_LIMITED'
  | 'TIMEOUT_OR_LOST_RESPONSE'
  | 'WORKER_CRASH_OR_STALE_CLAIM'
  | 'INSUFFICIENT_FUNDING'
  | 'PROVIDER_OUTAGE'
  | 'DEFINITIVE_REJECTION'
  | 'REVERSED_FULL'
  | 'REVERSED_PARTIAL'
  | 'INTERNAL_POSTING_FAILURE'
  | 'EVIDENCE_CONFLICT'
  | 'SUSPENDED_SCOPE';

export type PayoutRecoveryState =
  | 'ELIGIBLE_FOR_ENQUIRY'
  | 'ELIGIBLE_FOR_SAME_OP_RETRY'
  | 'ELIGIBLE_FOR_INTERNAL_RETRY'
  | 'WAITING_FUNDING'
  | 'WAITING_OUTAGE_CLEARANCE'
  | 'DEAD_LETTER'
  | 'RECONCILIATION_REQUIRED'
  | 'REPLACEMENT_REVIEW_REQUIRED'
  | 'REPLACEMENT_APPROVED'
  | 'RESOLVED_SUCCESSFUL'
  | 'RESOLVED_FAILED'
  | 'RESOLVED_REVERSED';

export type ReplacementLifecycleStatus =
  | 'NONE'
  | 'REPLACEMENT_REQUESTED'
  | 'UNDER_INVESTIGATION'
  | 'EVIDENCE_VERIFIED'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'CONSUMED'
  | 'SUPERSEDED';

export type SuspensionScopeType =
  | 'COMPANY'
  | 'PROVIDER'
  | 'FUNDING_SOURCE'
  | 'PAYMENT_METHOD'
  | 'SERVICE_LOCATION'
  | 'EMPLOYEE'
  | 'BENEFICIARY'
  | 'NEW_COMMITMENT'
  | 'EXTERNAL_DISPATCH'
  | 'COMMUNICATION_DELIVERY'
  | 'STATEMENT_IMPORT';

@Schema({ collection: 'payoutretrypolicies', timestamps: true, optimisticConcurrency: true })
export class PayoutRetryPolicy {
  @Prop({ type: Number, required: true, min: 1 }) policyVersion: number;
  @Prop({ type: String, required: true }) providerId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'] }) providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, required: true, enum: ['UPI', 'BANK_TRANSFER'] }) method: 'UPI' | 'BANK_TRANSFER';
  @Prop({ type: Number, required: true, min: 0, max: 10, default: 2 }) maxSubmissionRetries: number;
  @Prop({ type: Number, required: true, min: 1, max: 50, default: 10 }) maxStatusEnquiryAttempts: number;
  @Prop({ type: Number, required: true, min: 60_000, default: 86_400_000 }) idempotencyWindowMs: number;
  @Prop({ type: Number, required: true, min: 1_000, default: 5_000 }) baseBackoffMs: number;
  @Prop({ type: Number, required: true, min: 5_000, default: 300_000 }) maxBackoffMs: number;
  @Prop({ type: Number, required: true, min: 0, max: 0.5, default: 0.2 }) jitterRatio: number;
  @Prop({ type: Boolean, required: true, default: false }) providerSupportsSameOperationRetry: boolean;
  @Prop({ type: Boolean, required: true, default: false }) allowControlledReplacementReview: boolean;
  @Prop({ type: String, required: true, enum: ['APPROVED', 'SUSPENDED', 'REVOKED'], default: 'APPROVED' })
  status: 'APPROVED' | 'SUSPENDED' | 'REVOKED';
  @Prop({ type: String, default: 'DEFAULT' }) merchantContext?: string;
  @Prop({ type: Date, default: null }) effectiveFrom?: Date | null;
  @Prop({ type: Date, default: null }) effectiveTo?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) createdBy?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) approvedBy: string;
  @Prop({ type: Date, required: true }) approvedAt: Date;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) revokedBy?: string | null;
  @Prop({ type: Date, default: null }) revokedAt?: Date | null;
  @Prop({ type: String, default: null }) revokeReason?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const PayoutRetryPolicySchema = SchemaFactory.createForClass(PayoutRetryPolicy);
PayoutRetryPolicySchema.index(
  { providerId: 1, providerEnvironment: 1, method: 1, policyVersion: 1 },
  { unique: true },
);

@Schema({ collection: 'payoutrecoveryrecords', timestamps: true, optimisticConcurrency: true })
export class PayoutRecoveryRecord {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PaymentInstruction', required: true, unique: true, immutable: true })
  instructionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, immutable: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Settlement', required: true, immutable: true }) settlementId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) customerId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, immutable: true })
  employeeProfileId: string;
  @Prop({ type: String, required: true, immutable: true }) providerId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'], immutable: true })
  providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, required: true, immutable: true }) fundingSourceReference: string;
  @Prop({ type: String, required: true, immutable: true }) originalOperationId: string;
  @Prop({ type: String, required: true, enum: ['UPI', 'BANK_TRANSFER'], immutable: true }) method: 'UPI' | 'BANK_TRANSFER';
  @Prop({ type: Number, required: true, min: 1, immutable: true }) amountPaise: number;
  @Prop({ type: String, required: true, default: 'INR', immutable: true }) currency: 'INR';
  @Prop({ type: String, required: true }) failureCategory: PayoutFailureCategory;
  @Prop({ type: Boolean, required: true }) submissionMayHaveOccurred: boolean;
  @Prop({ type: String, required: true }) recoveryState: PayoutRecoveryState;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) submissionAttemptCount: number;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) enquiryAttemptCount: number;
  @Prop({ type: Date, default: null }) nextRetryAt?: Date | null;
  @Prop({ type: Date, default: null }) idempotencyExpiresAt?: Date | null;
  @Prop({ type: String, default: null }) claimOwner?: string | null;
  @Prop({ type: Date, default: null }) claimExpiresAt?: Date | null;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) claimVersion: number;
  @Prop({ type: Date, default: null }) deadLetteredAt?: Date | null;
  @Prop({ type: String, default: null }) deadLetterReason?: string | null;
  @Prop({ type: Date, default: null }) deadLetterAlertEmittedAt?: Date | null;
  @Prop({ type: String, default: null }) lastEvidenceId?: string | null;
  @Prop({ type: String, default: 'NONE' }) replacementStatus?: ReplacementLifecycleStatus;
  @Prop({ type: String, default: null }) replacementInstructionId?: string | null;
  @Prop({ type: String, default: null }) replacementEvidenceId?: string | null;
  @Prop({ type: String, default: null }) replacementEvidenceReference?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) replacementApprovedBy?: string | null;
  @Prop({ type: Date, default: null }) replacementApprovedAt?: Date | null;
  @Prop({ type: Date, default: null }) replacementExpiresAt?: Date | null;
  @Prop({ type: Date, default: null }) replacementConsumedAt?: Date | null;
  @Prop({ type: String, default: null }) replacesInstructionId?: string | null;
  @Prop({ type: String, default: null }) replacedByInstructionId?: string | null;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) confirmedReversalPaise: number;
  @Prop({ type: [String], default: [] }) appliedReversalEventIds: string[];
  @Prop({ type: [String], default: [] }) appliedReversalIds: string[];
  @Prop({ type: String, default: null }) financialExceptionReason?: string | null;
  @Prop({ type: String, required: true, enum: ['NONE', 'OPEN', 'ESCALATED', 'CLOSED'], default: 'NONE' })
  investigationStatus: 'NONE' | 'OPEN' | 'ESCALATED' | 'CLOSED';
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) assignedInvestigatorId?: string | null;
  @Prop({ type: String, default: null }) investigationNotes?: string | null;
  @Prop({ type: String, default: null }) lastErrorCode?: string | null;
  @Prop({ type: Boolean, required: true, default: false }) disasterRecoveryHold: boolean;
  @Prop({ type: Date, default: null }) disasterRecoveryClearedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) disasterRecoveryClearedBy?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const PayoutRecoveryRecordSchema = SchemaFactory.createForClass(PayoutRecoveryRecord);
PayoutRecoveryRecordSchema.index({ recoveryState: 1, nextRetryAt: 1 });
PayoutRecoveryRecordSchema.index({ divisionId: 1, recoveryState: 1 });

@Schema({ collection: 'payoutsuspensionscopes', timestamps: true, optimisticConcurrency: true })
export class PayoutSuspensionScope {
  @Prop({
    type: String,
    required: true,
    enum: [
      'COMPANY',
      'PROVIDER',
      'FUNDING_SOURCE',
      'PAYMENT_METHOD',
      'SERVICE_LOCATION',
      'EMPLOYEE',
      'BENEFICIARY',
      'NEW_COMMITMENT',
      'EXTERNAL_DISPATCH',
      'COMMUNICATION_DELIVERY',
      'STATEMENT_IMPORT',
    ],
  })
  scopeType: SuspensionScopeType;
  @Prop({ type: String, required: true }) scopeKey: string;
  @Prop({ type: Boolean, required: true, default: true }) active: boolean;
  @Prop({ type: String, required: true }) reason: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) suspendedBy: string;
  @Prop({ type: Date, required: true }) suspendedAt: Date;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) resumedBy?: string | null;
  @Prop({ type: Date, default: null }) resumedAt?: Date | null;
  @Prop({ type: String, default: null }) resumptionReason?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const PayoutSuspensionScopeSchema = SchemaFactory.createForClass(PayoutSuspensionScope);
PayoutSuspensionScopeSchema.index({ scopeType: 1, scopeKey: 1, active: 1 });

@Schema({ collection: 'payoutrecoveryevents', timestamps: { createdAt: true, updatedAt: false } })
export class PayoutRecoveryEvent {
  @Prop({ type: String, required: true, unique: true }) correlationKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PaymentInstruction', required: true }) instructionId: string;
  @Prop({ type: String, required: true }) action: string;
  @Prop({ type: String, required: true }) priorState: string;
  @Prop({ type: String, required: true }) resultingState: string;
  @Prop({ type: String, required: true }) actorId: string;
  @Prop({ type: String, required: true }) actorRole: string;
  @Prop({ type: String, required: true }) reason: string;
  @Prop({ type: Date, required: true }) occurredAt: Date;
  createdAt?: Date;
}
export const PayoutRecoveryEventSchema = SchemaFactory.createForClass(PayoutRecoveryEvent);
PayoutRecoveryEventSchema.index({ instructionId: 1, occurredAt: -1 });
