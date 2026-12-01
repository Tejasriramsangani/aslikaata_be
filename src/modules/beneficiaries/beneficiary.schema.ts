import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type { BeneficiaryMethod } from './beneficiary-data.js';

export type BeneficiaryDocument = HydratedDocument<Beneficiary>;
export type PickupBeneficiarySelectionDocument = HydratedDocument<PickupBeneficiarySelection>;
export type BeneficiaryEventDocument = HydratedDocument<BeneficiaryEvent>;

@Schema({ collection: 'customerbeneficiaries', timestamps: true, optimisticConcurrency: true })
export class Beneficiary {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true }) customerId: string;
  @Prop({ type: String, required: true, enum: ['UPI', 'BANK_TRANSFER'] }) method: BeneficiaryMethod;
  @Prop({ type: String, required: true, maxlength: 100 }) displayName: string;
  @Prop({ type: String, required: true, select: false }) encryptedDestination: string;
  @Prop({ type: Number, required: true }) keyVersion: number;
  @Prop({ type: String, required: true, select: false }) fingerprint: string;
  @Prop({ type: String, required: true }) maskedDestination: string;
  @Prop({ type: String, required: true, enum: ['PENDING', 'VERIFIED', 'FAILED'], default: 'PENDING' }) verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED';
  @Prop({ type: String, required: true, default: 'NOT_CONFIGURED' }) verificationSource: string;
  @Prop({ type: String, default: null }) verificationReference?: string | null;
  @Prop({ type: Number, default: null }) verificationVersion?: number | null;
  @Prop({ type: String, select: false, default: null }) verificationFingerprint?: string | null;
  @Prop({ type: String, default: null }) verificationEnvironment?: string | null;
  @Prop({ type: String, default: null, enum: ['UPI', 'BANK_TRANSFER', null] }) verificationMethod?: 'UPI' | 'BANK_TRANSFER' | null;
  @Prop({ type: String, default: null }) verificationRecipientReference?: string | null;
  /** Legacy RazorpayX registration reference, retained for old verification evidence. */
  @Prop({ type: String, default: null }) verificationFundAccountId?: string | null;
  @Prop({ type: String, default: null }) verificationNameDecision?: string | null;
  /** Actual normalized provider outcome saved for later evidence review; never client supplied. */
  @Prop({ type: String, default: null }) verificationProviderState?: string | null;
  @Prop({ type: Date, default: null }) verificationObservedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) verificationNameReviewedBy?: string | null;
  @Prop({ type: Date, default: null }) verificationNameReviewedAt?: Date | null;
  @Prop({ type: String, default: null }) verificationNameReviewReason?: string | null;
  @Prop({ type: String, select: false, default: null }) verificationRegisteredNameEncrypted?: string | null;
  @Prop({ type: Number, default: null }) verificationRegisteredNameKeyVersion?: number | null;
  @Prop({ type: String, default: null }) verificationNamePolicyVersion?: string | null;
  @Prop({ type: String, default: null }) verificationRequestToken?: string | null;
  @Prop({ type: String, default: null }) verificationRequestState?: string | null;
  @Prop({ type: Date, default: null }) verificationRequestedAt?: Date | null;
  @Prop({ type: Date, default: null }) verifiedAt?: Date | null;
  @Prop({ type: Date, default: null }) verificationExpiresAt?: Date | null;
  @Prop({ type: String, default: null }) verificationFailureReason?: string | null;
  @Prop({ type: String, required: true, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' }) approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  @Prop({ type: Date, default: null }) approvedAt?: Date | null;
  @Prop({ type: Boolean, required: true, default: true }) active: boolean;
  @Prop({ type: Boolean, required: true, default: false }) blocked: boolean;
  @Prop({ type: Boolean, required: true, default: false }) isDefault: boolean;
  @Prop({ type: Number, required: true, default: 1 }) version: number;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Beneficiary', default: null }) replacesId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Beneficiary', default: null }) replacedById?: string | null;
  @Prop({ type: String, required: true, enum: ['CUSTOMER', 'EMPLOYEE_ASSISTED'] }) origin: 'CUSTOMER' | 'EMPLOYEE_ASSISTED';
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) createdBy: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', default: null }) proposedForPickupId?: string | null;
  @Prop({ type: Date, default: null }) deactivatedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const BeneficiarySchema = SchemaFactory.createForClass(Beneficiary);
BeneficiarySchema.index({ customerId: 1, method: 1, fingerprint: 1 }, { unique: true, partialFilterExpression: { active: true } });
BeneficiarySchema.index({ customerId: 1, isDefault: 1 }, { unique: true, partialFilterExpression: { isDefault: true, active: true } });
BeneficiarySchema.index({ proposedForPickupId: 1, active: 1 });

@Schema({ collection: 'pickupbeneficiaryselections', timestamps: true, optimisticConcurrency: true })
export class PickupBeneficiarySelection {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, index: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) customerId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true }) employeeProfileId: string;
  @Prop({ type: Date, required: true }) assignedAt: Date;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true }) divisionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Beneficiary', required: true }) beneficiaryId: string;
  @Prop({ type: Number, required: true }) beneficiaryVersion: number;
  @Prop({ type: String, required: true, enum: ['UPI', 'BANK_TRANSFER'] }) method: BeneficiaryMethod;
  @Prop({ type: String, required: true, select: false }) encryptedDestinationSnapshot: string;
  @Prop({ type: Number, required: true }) keyVersion: number;
  @Prop({ type: String, required: true }) maskedDestination: string;
  @Prop({ type: String, required: true }) verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED';
  @Prop({ type: String, required: true }) approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  @Prop({ type: String, required: true }) summaryHash: string;
  @Prop({ type: Number, required: true, min: 0 }) amountPaise: number;
  @Prop({ type: Number, required: true }) revision: number;
  @Prop({ type: Boolean, required: true, default: true }) active: boolean;
  @Prop({ type: Date, default: null }) approvedAt?: Date | null;
  @Prop({ type: Date, default: null }) committedAt?: Date | null;
  @Prop({ type: String, required: true, enum: ['CUSTOMER', 'EMPLOYEE'] }) selectedByRole: 'CUSTOMER' | 'EMPLOYEE';
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) selectedBy: string;
  createdAt?: Date;
  updatedAt?: Date;
}
export const PickupBeneficiarySelectionSchema = SchemaFactory.createForClass(PickupBeneficiarySelection);
PickupBeneficiarySelectionSchema.index({ pickupId: 1 }, { unique: true, partialFilterExpression: { active: true } });
PickupBeneficiarySelectionSchema.index({ customerId: 1, pickupId: 1, revision: -1 });

@Schema({ collection: 'beneficiaryevents', timestamps: { createdAt: true, updatedAt: false } })
export class BeneficiaryEvent {
  @Prop({ type: String, required: true, unique: true }) correlationKey: string;
  @Prop({ type: String, required: true }) action: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) actorId: string;
  @Prop({ type: String, required: true }) actorRole: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) customerId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Beneficiary', default: null }) beneficiaryId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', default: null }) pickupId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null }) divisionId?: string | null;
  @Prop({ type: Number, default: null }) beneficiaryVersion?: number | null;
  @Prop({ type: String, default: null }) providerId?: string | null;
  @Prop({ type: String, default: null }) providerEnvironment?: string | null;
  @Prop({ type: String, default: null }) providerReference?: string | null;
  @Prop({ type: String, default: null }) destinationFingerprint?: string | null;
  @Prop({ type: String, default: null }) verificationState?: string | null;
  @Prop({ type: String, default: null }) nameDecision?: string | null;
  @Prop({ type: String, default: null }) summaryHash?: string | null;
  @Prop({ type: String, required: true }) reason: string;
  createdAt?: Date;
}
export const BeneficiaryEventSchema = SchemaFactory.createForClass(BeneficiaryEvent);
BeneficiaryEventSchema.index({ customerId: 1, createdAt: -1 });
BeneficiaryEventSchema.index({ pickupId: 1, createdAt: -1 });
