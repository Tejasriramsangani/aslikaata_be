import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type FundingPolicyDocument = HydratedDocument<FundingPolicy>;
export type FundingEvidenceDocument = HydratedDocument<FundingEvidence>;

export type FundingCapabilityMode =
  | 'OBSERVED_BALANCE'
  | 'EXTERNAL_RESERVATION'
  | 'PREFUNDED_ARRANGEMENT'
  | 'ALTERNATIVE_ASSURANCE';

export type FundingPolicyStatus = 'APPROVED' | 'SUSPENDED' | 'REVOKED';
export type FundingEvidenceStatus = 'VALID' | 'STALE' | 'REJECTED' | 'CONSUMED';

@Schema({ collection: 'fundingpolicies', timestamps: true, optimisticConcurrency: true })
export class FundingPolicy {
  @Prop({ type: Number, required: true, min: 1 }) policyVersion: number;
  @Prop({ type: String, required: true }) fundingConnectivityProviderId: string;
  @Prop({ type: String, required: true }) payoutProviderId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'] }) providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, required: true }) fundingSourceId: string;
  @Prop({ type: String, required: true }) merchantContext: string;
  @Prop({ type: String, required: true, default: 'INR' }) currency: 'INR';
  @Prop({
    type: String,
    required: true,
    enum: ['OBSERVED_BALANCE', 'EXTERNAL_RESERVATION', 'PREFUNDED_ARRANGEMENT', 'ALTERNATIVE_ASSURANCE'],
    default: 'OBSERVED_BALANCE',
  })
  capabilityMode: FundingCapabilityMode;
  @Prop({ type: Boolean, required: true, default: false }) supportsExternalReservation: boolean;
  @Prop({ type: Number, required: true, min: 1000, max: 3_600_000, default: 300_000 }) maxEvidenceAgeMs: number;
  @Prop({ type: Number, default: null, min: 1 }) maxSinglePayoutPaise?: number | null;
  @Prop({ type: Number, default: null, min: 1 }) maxTotalCommittedPaise?: number | null;
  @Prop({ type: Boolean, required: true, default: false }) suspended: boolean;
  @Prop({ type: String, required: true, enum: ['APPROVED', 'SUSPENDED', 'REVOKED'], default: 'APPROVED' })
  status: FundingPolicyStatus;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) approvedBy: string;
  @Prop({ type: Date, required: true }) approvedAt: Date;
  @Prop({ type: String, default: null }) statusReason?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const FundingPolicySchema = SchemaFactory.createForClass(FundingPolicy);
FundingPolicySchema.index(
  { fundingConnectivityProviderId: 1, payoutProviderId: 1, providerEnvironment: 1, fundingSourceId: 1, policyVersion: 1 },
  { unique: true },
);

@Schema({ collection: 'fundingevidences', timestamps: { createdAt: true, updatedAt: true }, optimisticConcurrency: true })
export class FundingEvidence {
  @Prop({ type: String, required: true, unique: true, immutable: true }) evidenceId: string;
  @Prop({ type: String, required: true, immutable: true }) fundingConnectivityProviderId: string;
  @Prop({ type: String, required: true, immutable: true }) payoutProviderId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'], immutable: true })
  providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, required: true, immutable: true }) fundingSourceId: string;
  @Prop({ type: String, required: true, immutable: true }) merchantContext: string;
  @Prop({ type: String, required: true, default: 'INR', immutable: true }) currency: 'INR';
  @Prop({ type: Number, required: true, min: 0, immutable: true }) reportedAvailableBalancePaise: number;
  @Prop({ type: Date, required: true, immutable: true }) observedAt: Date;
  @Prop({ type: Date, required: true, immutable: true }) retrievedAt: Date;
  @Prop({ type: Date, required: true, immutable: true }) validUntil: Date;
  @Prop({ type: String, default: null, immutable: true }) providerResponseReference?: string | null;
  @Prop({ type: String, required: true, immutable: true }) evidenceFingerprint: string;
  @Prop({ type: MongooseSchema.Types.Mixed, default: {}, immutable: true }) correlationMetadata: Record<string, string>;
  @Prop({ type: Number, required: true, immutable: true }) fundingPolicyVersion: number;
  @Prop({
    type: String,
    required: true,
    enum: ['OBSERVED_BALANCE', 'EXTERNAL_RESERVATION', 'PREFUNDED_ARRANGEMENT', 'ALTERNATIVE_ASSURANCE'],
    immutable: true,
  })
  capabilityMode: FundingCapabilityMode;
  @Prop({ type: String, default: null, immutable: true }) externalReservationReference?: string | null;
  @Prop({ type: String, required: true, enum: ['VALID', 'STALE', 'REJECTED', 'CONSUMED'], default: 'VALID' })
  status: FundingEvidenceStatus;
  @Prop({ type: String, required: true, immutable: true }) auditReference: string;
  createdAt?: Date;
  updatedAt?: Date;
}
export const FundingEvidenceSchema = SchemaFactory.createForClass(FundingEvidence);
FundingEvidenceSchema.index({ fundingSourceId: 1, providerEnvironment: 1, observedAt: -1 });
FundingEvidenceSchema.index({ status: 1, validUntil: 1 });
