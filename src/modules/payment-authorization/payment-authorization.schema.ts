import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type { PayoutExecutionState } from './payout-execution.js';

export type TransactionAuthorizationDocument = HydratedDocument<TransactionAuthorization>;
export type PaymentInstructionDocument = HydratedDocument<PaymentInstruction>;
export type PaymentAuthorizationEventDocument = HydratedDocument<PaymentAuthorizationEvent>;
export type PayoutProviderEventDocument = HydratedDocument<PayoutProviderEvent>;
export type PayoutRuntimeEventDocument = HydratedDocument<PayoutRuntimeEvent>;
export type PayoutEvidenceInboxDocument = HydratedDocument<PayoutEvidenceInbox>;
export type AuthorizationPurpose = 'ONLINE_PAYOUT_AUTHORIZATION' | 'CASH_RECEIPT_ACKNOWLEDGMENT';

@Schema({ collection: 'transactionauthorizations', timestamps: true, optimisticConcurrency: true })
export class TransactionAuthorization {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, immutable: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) customerId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, immutable: true }) employeeProfileId: string;
  @Prop({ type: Date, required: true, immutable: true }) assignedAt: Date;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: String, required: true, immutable: true }) summaryHash: string;
  @Prop({ type: Number, required: true, min: 0, immutable: true }) amountPaise: number;
  @Prop({ type: String, required: true, default: 'INR', immutable: true }) currency: 'INR';
  @Prop({ type: String, required: true, enum: ['CASH', 'UPI', 'BANK_TRANSFER'], immutable: true }) method: 'CASH' | 'UPI' | 'BANK_TRANSFER';
  @Prop({ type: String, required: true, enum: ['ONLINE_PAYOUT_AUTHORIZATION', 'CASH_RECEIPT_ACKNOWLEDGMENT'], immutable: true }) purpose: AuthorizationPurpose;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PickupBeneficiarySelection', default: null, immutable: true }) selectionId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Beneficiary', default: null, immutable: true }) beneficiaryId?: string | null;
  @Prop({ type: Number, default: null, immutable: true }) beneficiaryVersion?: number | null;
  @Prop({ type: String, select: false, default: null, immutable: true }) encryptedDestinationSnapshot?: string | null;
  @Prop({ type: Number, default: null, immutable: true }) destinationKeyVersion?: number | null;
  @Prop({ type: String, default: null, immutable: true }) maskedDestination?: string | null;
  @Prop({ type: String, default: null, immutable: true }) verificationReference?: string | null;
  @Prop({ type: Date, default: null, immutable: true }) verifiedAt?: Date | null;
  @Prop({ type: Date, default: null, immutable: true }) customerApprovedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'FundReservation', default: null, immutable: true }) reservationId?: string | null;
  /** P7.3 physical cash reservation; never aliases the online fund reservation above. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PickupCashReservation', default: null, immutable: true }) cashReservationId?: string | null;
  /** Durable physical handover intent bound to the customer OTP. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'CashHandover', default: null, immutable: true }) cashHandoverId?: string | null;
  @Prop({ type: Number, default: null, immutable: true }) employeePolicyRevision?: number | null;
  @Prop({ type: Number, default: null, immutable: true }) companyPolicyRevision?: number | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'FundApproval', default: null, immutable: true }) approvalId?: string | null;
  @Prop({ type: String, required: true, unique: true, immutable: true }) correlationKey: string;
  @Prop({ type: String, required: true, enum: ['CHALLENGED', 'COMMITTED', 'INVALIDATED'] }) status: 'CHALLENGED' | 'COMMITTED' | 'INVALIDATED';
  @Prop({ type: Boolean, required: true, default: true }) active: boolean;
  @Prop({ type: Date, required: true }) expiresAt: Date;
  @Prop({ type: Date, default: null }) committedAt?: Date | null;
  @Prop({ type: String, default: null }) invalidationReason?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const TransactionAuthorizationSchema = SchemaFactory.createForClass(TransactionAuthorization);
// Concurrent challenge issuance is serialized by a write to the pickup in the same
// transaction. A unique active index cannot be reused after invalidating an old
// challenge inside that transaction (MongoDB retains its index key until commit).
TransactionAuthorizationSchema.index({ pickupId: 1, createdAt: -1 });
TransactionAuthorizationSchema.index({ divisionId: 1, createdAt: -1 });

@Schema({ collection: 'paymentinstructions', timestamps: { createdAt: true, updatedAt: false }, optimisticConcurrency: true })
export class PaymentInstruction {
  @Prop({ type: String, required: true, unique: true, immutable: true }) idempotencyKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, unique: true, immutable: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Settlement', required: true, immutable: true }) settlementId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'TransactionAuthorization', required: true, unique: true, immutable: true }) authorizationId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'FundReservation', required: true, immutable: true }) reservationId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) customerId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, immutable: true }) employeeProfileId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: Number, required: true, min: 1, immutable: true }) amountPaise: number;
  @Prop({ type: String, required: true, default: 'INR', immutable: true }) currency: 'INR';
  @Prop({ type: String, required: true, enum: ['UPI', 'BANK_TRANSFER'], immutable: true }) method: 'UPI' | 'BANK_TRANSFER';
  @Prop({ type: String, required: true, select: false, immutable: true }) encryptedDestinationSnapshot: string;
  @Prop({ type: Number, required: true, immutable: true }) destinationKeyVersion: number;
  @Prop({ type: String, required: true, immutable: true }) maskedDestination: string;
  /** Selected at commitment. Unselected legacy instructions cannot be automatically released. */
  @Prop({ type: String, default: null, immutable: true }) payoutProviderId?: string | null;
  @Prop({ type: String, default: null, immutable: true }) payoutProviderEnvironment?: string | null;
  @Prop({ type: String, default: null, immutable: true }) fundingSourceReference?: string | null;
  @Prop({ type: String, default: null, immutable: true }) fundingSourceFingerprint?: string | null;
  @Prop({ type: String, required: true, default: 'COMMITTED_NOT_DISPATCHABLE', enum: ['COMMITTED_NOT_DISPATCHABLE', 'DISPATCH_ELIGIBLE', 'DISPATCH_CLAIMED', 'SUBMISSION_IN_PROGRESS', 'PROVIDER_ACCEPTED', 'PROCESSING', 'PENDING_CONFIRMATION', 'SUCCESSFUL', 'DEFINITIVELY_FAILED', 'UNKNOWN_OUTCOME', 'REVERSED', 'RECONCILIATION_REQUIRED'] }) state: PayoutExecutionState;
  @Prop({ type: Boolean, required: true, default: false }) dispatchEligible: boolean;
  @Prop({ type: String, required: true, default: 'P5_PROVIDER_DISABLED' }) dispatchBlockReason: string;
  @Prop({ type: String, default: null }) releaseReference?: string | null;
  @Prop({ type: String, default: null }) fundingEvidenceId?: string | null;
  @Prop({ type: Number, default: null }) fundingPolicyVersion?: number | null;
  @Prop({ type: Date, default: null }) dispatchDecisionAt?: Date | null;
  @Prop({ type: String, default: null }) claimOwner?: string | null;
  @Prop({ type: Date, default: null }) claimExpiresAt?: Date | null;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) claimVersion: number;
  @Prop({ type: Date, default: null }) nextAttemptAt?: Date | null;
  @Prop({ type: Number, required: true, default: 0, min: 0 }) attemptCount: number;
  @Prop({ type: Date, default: null }) submissionIntentAt?: Date | null;
  @Prop({ type: String, default: null }) providerOperationId?: string | null;
  @Prop({ type: String, default: null }) lastProviderOutcome?: string | null;
  @Prop({ type: Date, default: null }) lastProviderObservedAt?: Date | null;
  @Prop({ type: Date, default: null }) lastEnquiryAt?: Date | null;
  @Prop({ type: String, default: null }) providerId?: string | null;
  @Prop({ type: String, default: null }) providerPayoutReference?: string | null;
  @Prop({ type: Date, default: null }) confirmedAt?: Date | null;
  @Prop({ type: Date, default: null }) reconciledAt?: Date | null;
  createdAt?: Date;
}
export const PaymentInstructionSchema = SchemaFactory.createForClass(PaymentInstruction);
PaymentInstructionSchema.index({ divisionId: 1, createdAt: -1 });
PaymentInstructionSchema.index({ employeeProfileId: 1, state: 1 });
PaymentInstructionSchema.index({ state: 1, dispatchEligible: 1, nextAttemptAt: 1, claimExpiresAt: 1 });
PaymentInstructionSchema.index({ providerId: 1, providerPayoutReference: 1 }, { unique: true, partialFilterExpression: { providerId: { $type: 'string' }, providerPayoutReference: { $type: 'string' } } });

/** Immutable processing receipt. Created in the same transaction as its effects. */
@Schema({ collection: 'payoutproviderevents', timestamps: { createdAt: true, updatedAt: false } })
export class PayoutProviderEvent {
  @Prop({ type: String, required: true, immutable: true }) providerId: string;
  @Prop({ type: String, default: null, immutable: true }) providerEnvironment?: string | null;
  @Prop({ type: String, required: true, immutable: true }) eventId: string;
  @Prop({ type: String, default: null, immutable: true }) evidenceFingerprint?: string | null;
  @Prop({ type: String, default: null, immutable: true }) evidenceSource?: string | null;
  @Prop({ type: String, default: null, immutable: true }) providerStatus?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PaymentInstruction', required: true, immutable: true }) instructionId: string;
  @Prop({ type: String, required: true, immutable: true }) providerPayoutReference: string;
  @Prop({ type: String, required: true, immutable: true }) outcome: string;
  @Prop({ type: Number, required: true, immutable: true }) amountPaise: number;
  @Prop({ type: String, required: true, immutable: true }) currency: string;
  @Prop({ type: String, required: true, immutable: true }) evidenceReference: string;
  @Prop({ type: String, default: null, immutable: true }) fundingContextId?: string | null;
  @Prop({ type: String, default: null, immutable: true }) operationId?: string | null;
  @Prop({ type: String, default: null, immutable: true }) authenticationMethod?: string | null;
  @Prop({ type: String, default: null, immutable: true }) paymentMethod?: string | null;
  @Prop({ type: Date, required: true, immutable: true }) occurredAt: Date;
  @Prop({ type: String, required: true, immutable: true }) priorState: string;
  @Prop({ type: String, required: true, immutable: true }) resultingState: string;
  createdAt?: Date;
}
export const PayoutProviderEventSchema = SchemaFactory.createForClass(PayoutProviderEvent);
PayoutProviderEventSchema.index({ providerId: 1, eventId: 1 }, { unique: true });
PayoutProviderEventSchema.index({ instructionId: 1, occurredAt: -1 });

/** Authenticated, sanitized evidence is durable before payout effects are attempted. */
@Schema({ collection: 'payoutevidenceinbox', timestamps: { createdAt: true, updatedAt: true }, optimisticConcurrency: true })
export class PayoutEvidenceInbox {
  @Prop({ type: String, required: true, immutable: true }) providerId: string;
  @Prop({ type: String, required: true, immutable: true, enum: ['SANDBOX', 'PRODUCTION'] }) environment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, required: true, immutable: true }) eventId: string;
  @Prop({ type: String, required: true, immutable: true }) evidenceFingerprint: string;
  @Prop({ type: String, required: true, immutable: true, enum: ['WEBHOOK', 'STATUS_ENQUIRY', 'SUBMISSION_RESPONSE'] }) source: 'WEBHOOK' | 'STATUS_ENQUIRY' | 'SUBMISSION_RESPONSE';
  @Prop({ type: String, required: true, immutable: true }) fundingContextId: string;
  @Prop({ type: String, default: null, immutable: true }) operationId?: string | null;
  @Prop({ type: String, required: true, immutable: true }) authenticationMethod: string;
  @Prop({ type: String, required: true, immutable: true }) providerStatus: string;
  @Prop({ type: String, required: true, immutable: true }) outcome: string;
  @Prop({ type: String, required: true, immutable: true }) instructionId: string;
  @Prop({ type: String, required: true, immutable: true }) providerPayoutReference: string;
  @Prop({ type: String, required: true, immutable: true }) evidenceReference: string;
  @Prop({ type: String, required: true, immutable: true }) paymentMethod: string;
  @Prop({ type: Number, required: true, immutable: true }) amountPaise: number;
  @Prop({ type: String, required: true, immutable: true }) currency: string;
  @Prop({ type: Date, required: true, immutable: true }) occurredAt: Date;
  @Prop({ type: Date, required: true, immutable: true }) authenticatedAt: Date;
  @Prop({ type: String, required: true, immutable: true, default: 'AUTHENTICATED' }) authenticationResult: string;
  @Prop({ type: String, required: true, enum: ['RECEIVED', 'PROCESSING', 'PROCESSED', 'RETRYABLE', 'RECONCILIATION_REQUIRED'], default: 'RECEIVED' }) processingStatus: string;
  @Prop({ type: Number, required: true, default: 0 }) processingAttempts: number;
  @Prop({ type: String, default: null }) lastErrorCode?: string | null;
  @Prop({ type: Date, default: null }) processedAt?: Date | null;
  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] }) conflictingEvidence: Record<string, unknown>[];
  @Prop({ type: [String], default: [] }) conflictingEvidenceFingerprints: string[];
  createdAt?: Date;
  updatedAt?: Date;
}
export const PayoutEvidenceInboxSchema = SchemaFactory.createForClass(PayoutEvidenceInbox);
PayoutEvidenceInboxSchema.index({ providerId: 1, environment: 1, eventId: 1 }, { unique: true });
PayoutEvidenceInboxSchema.index({ processingStatus: 1, createdAt: 1 });
PayoutEvidenceInboxSchema.index({ instructionId: 1, createdAt: -1 });

/** Internal runtime audit. Contains identifiers and states, never destination or provider payloads. */
@Schema({ collection: 'payoutruntimeevents', timestamps: { createdAt: true, updatedAt: false } })
export class PayoutRuntimeEvent {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PaymentInstruction', required: true, immutable: true }) instructionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: String, required: true, immutable: true }) action: string;
  @Prop({ type: String, required: true, immutable: true }) priorState: string;
  @Prop({ type: String, required: true, immutable: true }) resultingState: string;
  @Prop({ type: String, required: true, immutable: true }) operationId: string;
  @Prop({ type: Number, required: true, immutable: true }) claimVersion: number;
  @Prop({ type: Date, required: true, immutable: true }) occurredAt: Date;
  createdAt?: Date;
}
export const PayoutRuntimeEventSchema = SchemaFactory.createForClass(PayoutRuntimeEvent);

@Schema({ collection: 'paymentauthorizationevents', timestamps: { createdAt: true, updatedAt: false } })
export class PaymentAuthorizationEvent {
  @Prop({ type: String, required: true, unique: true }) correlationKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'TransactionAuthorization', required: true }) authorizationId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) actorId: string;
  @Prop({ type: String, required: true }) action: string;
  @Prop({ type: String, required: true }) reason: string;
  @Prop({ type: String, required: true }) summaryHash: string;
  @Prop({ type: Number, required: true }) amountPaise: number;
  @Prop({ type: String, required: true }) method: string;
  createdAt?: Date;
}
export const PaymentAuthorizationEventSchema = SchemaFactory.createForClass(PaymentAuthorizationEvent);
PaymentAuthorizationEventSchema.index({ pickupId: 1, createdAt: -1 });
