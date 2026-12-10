import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { randomUUID } from 'node:crypto';

export type ScrapPhotoEvidenceDocument = HydratedDocument<ScrapPhotoEvidence>;
export const SCRAP_EVIDENCE_STATUSES = ['PENDING', 'UPLOADED', 'VERIFIED', 'FAILED', 'REMOVED', 'FINALIZED'] as const;
export type ScrapEvidenceStatus = typeof SCRAP_EVIDENCE_STATUSES[number];

@Schema({ collection: 'scrap_photo_evidence', timestamps: true, optimisticConcurrency: true })
export class ScrapPhotoEvidence {
  @Prop({ type: String, required: true, unique: true, default: () => randomUUID() }) evidenceId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, index: true }) pickupId: string;
  @Prop({ type: String, required: true }) lineItemId: string;
  @Prop({ type: String, default: undefined }) pieceId?: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: false, default: null }) productId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) employeeId: string;
  @Prop({ type: String, enum: ['EMPLOYEE_CAMERA'], required: true }) mediaSource: 'EMPLOYEE_CAMERA';
  // Omit these fields while pending; a sparse index with explicit nulls would collide.
  @Prop({ type: String, default: undefined }) cloudinaryAssetId?: string;
  @Prop({ type: String, default: undefined }) cloudinaryProviderAssetId?: string;
  @Prop({ type: String, default: undefined }) secureUrl?: string;
  @Prop({ type: Number, default: undefined }) cloudinaryVersion?: number;
  @Prop({ type: String, default: undefined }) cloudinaryFormat?: string;
  @Prop({ type: Number, default: undefined }) cloudinaryBytes?: number;
  @Prop({ type: Number, default: undefined }) cloudinaryWidth?: number;
  @Prop({ type: Number, default: undefined }) cloudinaryHeight?: number;
  @Prop({ type: String, default: undefined }) cloudinaryResourceType?: string;
  @Prop({ type: String, default: undefined }) cloudinaryDeliveryType?: string;
  @Prop({ type: Number, default: undefined }) cloudinaryUploadTimestamp?: number;
  @Prop({ type: Date, default: null }) uploadAuthorizationIssuedAt?: Date | null;
  @Prop({ type: Date, default: null }) uploadAuthorizationExpiresAt?: Date | null;
  @Prop({ type: Number, default: 0 }) uploadAuthorizationAttempts: number;
  @Prop({ type: String, default: undefined }) verificationLeaseId?: string;
  @Prop({ type: Date, default: null }) verificationLeaseExpiresAt?: Date | null;
  @Prop({ type: Number, default: 0 }) verificationAttempts: number;
  @Prop({ type: Date, default: null }) lastVerificationAttemptAt?: Date | null;
  @Prop({ type: String, default: undefined }) lastVerificationFailureCode?: string;
  @Prop({ type: Number, default: 0 }) recoveryCount: number;
  @Prop({ type: String, default: undefined }) supersedesEvidenceId?: string;
  @Prop({ type: String, default: undefined }) replacesEvidenceId?: string;
  @Prop({ type: String, enum: ['NOT_REQUIRED', 'PENDING', 'COMPLETE', 'FAILED'], default: 'NOT_REQUIRED' }) cleanupStatus: 'NOT_REQUIRED' | 'PENDING' | 'COMPLETE' | 'FAILED';
  @Prop({ type: Date, default: null }) cleanupAttemptedAt?: Date | null;
  @Prop({ type: [{ status: { type: String, enum: SCRAP_EVIDENCE_STATUSES, required: true }, at: { type: Date, required: true }, actorId: { type: String, required: true }, reasonCode: { type: String, default: null } }], default: [] }) lifecycleHistory: Array<{ status: ScrapEvidenceStatus; at: Date; actorId: string; reasonCode?: string | null }>;
  @Prop({ type: String, required: true }) idempotencyKey: string;
  @Prop({ type: String, enum: SCRAP_EVIDENCE_STATUSES, default: 'PENDING', required: true }) status: ScrapEvidenceStatus;
  @Prop({ type: Date, required: true, default: () => new Date() }) createdAtServer: Date;
  @Prop({ type: Date, default: null }) uploadedAtServer: Date | null;
  @Prop({ type: Date, default: null }) verifiedAtServer: Date | null;
  @Prop({ type: Date, default: null }) finalizedAtServer: Date | null;
  @Prop({ type: Date, default: null }) removedAtServer: Date | null;
}
export const ScrapPhotoEvidenceSchema = SchemaFactory.createForClass(ScrapPhotoEvidence);

ScrapPhotoEvidenceSchema.index({ pickupId: 1, lineItemId: 1, idempotencyKey: 1 }, { unique: true });
ScrapPhotoEvidenceSchema.index({ cloudinaryAssetId: 1 }, {
  unique: true,
  partialFilterExpression: { cloudinaryAssetId: { $type: 'string' } },
});
ScrapPhotoEvidenceSchema.index({ supersedesEvidenceId: 1 }, { unique: true, partialFilterExpression: { supersedesEvidenceId: { $type: 'string' } } });
ScrapPhotoEvidenceSchema.index({ pickupId: 1, lineItemId: 1, employeeId: 1, status: 1 });
ScrapPhotoEvidenceSchema.index({ pickupId: 1, employeeId: 1, status: 1 });
ScrapPhotoEvidenceSchema.index({ status: 1, uploadAuthorizationExpiresAt: 1, cleanupStatus: 1 });
