import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type VerificationEntitlementPolicyDocument = HydratedDocument<VerificationEntitlementPolicy>;
export type VerificationChargeAuthorizationDocument = HydratedDocument<VerificationChargeAuthorization>;
export type VerificationPolicyEventDocument = HydratedDocument<VerificationPolicyEvent>;

export type VerificationFeeArrangement = 'NON_CHARGEABLE' | 'FIXED_CHARGE' | 'VARIABLE_UNDER_LIMIT' | 'UNKNOWN';
export type VerificationPolicyStatus = 'DRAFT' | 'APPROVED' | 'SUSPENDED' | 'REVOKED';
export type VerificationChargeStatus =
  | 'REQUIRED'
  | 'AUTHORIZED'
  | 'COMMITTED'
  | 'SUBMITTED'
  | 'CHARGE_OUTCOME_UNKNOWN'
  | 'CONFIRMED_CHARGED'
  | 'DEFINITIVELY_NOT_CHARGED'
  | 'RECONCILIATION_REQUIRED';

@Schema({ collection: 'verificationentitlementpolicies', timestamps: true, optimisticConcurrency: true })
export class VerificationEntitlementPolicy {
  @Prop({ type: Number, required: true, min: 1 }) policyVersion: number;
  @Prop({ type: String, required: true }) providerId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'] }) providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, required: true, enum: ['UPI', 'BANK_TRANSFER'] }) method: 'UPI' | 'BANK_TRANSFER';
  @Prop({ type: String, required: true }) verificationMethod: string;
  @Prop({ type: String, required: true }) merchantContext: string;
  @Prop({ type: Boolean, required: true, default: false }) entitled: boolean;
  @Prop({ type: Boolean, required: true, default: false }) capabilitySupported: boolean;
  @Prop({ type: Boolean, required: true, default: true }) chargeable: boolean;
  @Prop({ type: String, required: true, enum: ['NON_CHARGEABLE', 'FIXED_CHARGE', 'VARIABLE_UNDER_LIMIT', 'UNKNOWN'], default: 'UNKNOWN' })
  feeArrangement: VerificationFeeArrangement;
  @Prop({ type: Number, default: null, min: 0 }) maxApprovedChargePaise?: number | null;
  @Prop({ type: String, required: true, default: 'INR' }) currency: 'INR';
  @Prop({ type: Date, required: true }) effectiveFrom: Date;
  @Prop({ type: Date, default: null }) effectiveUntil?: Date | null;
  @Prop({ type: String, required: true, enum: ['DRAFT', 'APPROVED', 'SUSPENDED', 'REVOKED'], default: 'DRAFT' })
  status: VerificationPolicyStatus;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) createdBy: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) approvedBy?: string | null;
  @Prop({ type: Date, default: null }) approvedAt?: Date | null;
  @Prop({ type: String, default: null }) approvalReference?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) suspendedBy?: string | null;
  @Prop({ type: Date, default: null }) suspendedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) revokedBy?: string | null;
  @Prop({ type: Date, default: null }) revokedAt?: Date | null;
  @Prop({ type: String, default: null }) statusReason?: string | null;
  @Prop({ type: Number, default: null, min: 1 }) maxPerCustomer24h?: number | null;
  @Prop({ type: Number, default: null, min: 1 }) maxPerBeneficiary?: number | null;
  @Prop({ type: Number, default: null, min: 1 }) maxPerProvider24h?: number | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const VerificationEntitlementPolicySchema = SchemaFactory.createForClass(VerificationEntitlementPolicy);
VerificationEntitlementPolicySchema.index(
  { providerId: 1, providerEnvironment: 1, method: 1, merchantContext: 1, policyVersion: 1 },
  { unique: true },
);
VerificationEntitlementPolicySchema.index({ providerId: 1, providerEnvironment: 1, method: 1, status: 1 });

@Schema({ collection: 'verificationchargeauthorizations', timestamps: true, optimisticConcurrency: true })
export class VerificationChargeAuthorization {
  @Prop({ type: String, required: true, unique: true, immutable: true }) operationId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) customerId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Beneficiary', required: true, immutable: true }) beneficiaryId: string;
  @Prop({ type: Number, required: true, immutable: true }) beneficiaryVersion: number;
  @Prop({ type: String, required: true, select: false, immutable: true }) destinationFingerprint: string;
  @Prop({ type: String, required: true, immutable: true }) providerId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'], immutable: true }) providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, required: true, enum: ['UPI', 'BANK_TRANSFER'], immutable: true }) method: 'UPI' | 'BANK_TRANSFER';
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'VerificationEntitlementPolicy', required: true, immutable: true })
  entitlementPolicyId: string;
  @Prop({ type: Number, required: true, immutable: true }) entitlementPolicyVersion: number;
  @Prop({ type: Number, required: true, immutable: true }) chargePolicyVersion: number;
  @Prop({ type: Boolean, required: true, immutable: true }) chargeable: boolean;
  @Prop({ type: String, required: true, enum: ['NON_CHARGEABLE', 'FIXED_CHARGE', 'VARIABLE_UNDER_LIMIT', 'UNKNOWN'], immutable: true })
  feeArrangement: VerificationFeeArrangement;
  @Prop({ type: Number, default: null, min: 0, immutable: true }) maxApprovedChargePaise?: number | null;
  @Prop({ type: String, required: true, default: 'INR', immutable: true }) currency: 'INR';
  @Prop({ type: String, required: true, immutable: true }) approvalReference: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) authorizedBy: string;
  @Prop({ type: Date, required: true, immutable: true }) authorizedAt: Date;
  @Prop({
    type: String,
    required: true,
    enum: [
      'REQUIRED',
      'AUTHORIZED',
      'COMMITTED',
      'SUBMITTED',
      'CHARGE_OUTCOME_UNKNOWN',
      'CONFIRMED_CHARGED',
      'DEFINITIVELY_NOT_CHARGED',
      'RECONCILIATION_REQUIRED',
    ],
    default: 'AUTHORIZED',
  })
  status: VerificationChargeStatus;
  @Prop({ type: Date, default: null }) consumedAt?: Date | null;
  @Prop({ type: Number, default: null, min: 0 }) confirmedChargePaise?: number | null;
  @Prop({ type: String, default: null }) evidenceReference?: string | null;
  @Prop({ type: String, default: null }) reason?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const VerificationChargeAuthorizationSchema = SchemaFactory.createForClass(VerificationChargeAuthorization);
VerificationChargeAuthorizationSchema.index({ beneficiaryId: 1, beneficiaryVersion: 1, status: 1 });
VerificationChargeAuthorizationSchema.index({ customerId: 1, createdAt: -1 });
VerificationChargeAuthorizationSchema.index({ providerId: 1, providerEnvironment: 1, createdAt: -1 });

@Schema({ collection: 'verificationpolicyevents', timestamps: { createdAt: true, updatedAt: false } })
export class VerificationPolicyEvent {
  @Prop({ type: String, required: true, unique: true }) correlationKey: string;
  @Prop({ type: String, required: true }) action: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) actorId: string;
  @Prop({ type: String, required: true }) actorRole: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'VerificationEntitlementPolicy', default: null }) policyId?: string | null;
  @Prop({ type: String, default: null }) operationId?: string | null;
  @Prop({ type: String, default: null }) providerId?: string | null;
  @Prop({ type: String, default: null }) providerEnvironment?: string | null;
  @Prop({ type: String, required: true }) reason: string;
  createdAt?: Date;
}
export const VerificationPolicyEventSchema = SchemaFactory.createForClass(VerificationPolicyEvent);
VerificationPolicyEventSchema.index({ policyId: 1, createdAt: -1 });
VerificationPolicyEventSchema.index({ operationId: 1, createdAt: -1 });
