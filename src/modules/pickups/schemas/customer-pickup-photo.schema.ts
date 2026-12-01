import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { randomUUID } from 'node:crypto';

export type CustomerPickupPhotoDocument = HydratedDocument<CustomerPickupPhoto>;
export const CUSTOMER_PHOTO_STATUSES = [
  'PENDING',
  'AUTHORIZED',
  'UPLOADED',
  'VERIFIED',
  'FAILED',
  'REMOVED',
  'SUPERSEDED',
  'EXPIRED',
] as const;
export type CustomerPhotoStatus = typeof CUSTOMER_PHOTO_STATUSES[number];

@Schema({ collection: 'customer_pickup_photos', timestamps: true, optimisticConcurrency: true })
export class CustomerPickupPhoto {
  @Prop({ type: String, required: true, unique: true, default: () => randomUUID() }) photoId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, index: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true }) customerId: string;
  @Prop({ type: String, enum: ['CUSTOMER_UPLOAD'], required: true, default: 'CUSTOMER_UPLOAD' }) mediaSource: 'CUSTOMER_UPLOAD';
  @Prop({ type: String, required: true }) idempotencyKey: string;
  @Prop({ type: Number, required: true, default: 0 }) displayOrder: number;

  // Omit provider identifiers while pending; partial unique index ignores undefined values.
  @Prop({ type: String, default: undefined }) cloudinaryAssetId?: string;
  @Prop({ type: String, default: undefined }) cloudinaryProviderAssetId?: string;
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

  @Prop({ type: String, default: undefined }) replacesPhotoId?: string;
  @Prop({ type: String, default: undefined }) replacedByPhotoId?: string;

  @Prop({ type: String, enum: ['NOT_REQUIRED', 'PENDING', 'COMPLETE', 'FAILED'], default: 'NOT_REQUIRED' })
  cleanupStatus: 'NOT_REQUIRED' | 'PENDING' | 'COMPLETE' | 'FAILED';
  @Prop({ type: Date, default: null }) cleanupAttemptedAt?: Date | null;

  @Prop({
    type: [{
      status: { type: String, enum: CUSTOMER_PHOTO_STATUSES, required: true },
      at: { type: Date, required: true },
      actorId: { type: String, required: true },
      reasonCode: { type: String, default: null },
    }],
    default: [],
  })
  lifecycleHistory: Array<{ status: CustomerPhotoStatus; at: Date; actorId: string; reasonCode?: string | null }>;

  @Prop({ type: String, enum: CUSTOMER_PHOTO_STATUSES, default: 'PENDING', required: true }) status: CustomerPhotoStatus;
  @Prop({ type: Date, required: true, default: () => new Date() }) createdAtServer: Date;
  @Prop({ type: Date, default: null }) uploadedAtServer: Date | null;
  @Prop({ type: Date, default: null }) verifiedAtServer: Date | null;
  @Prop({ type: Date, default: null }) removedAtServer: Date | null;
  @Prop({ type: Date, default: null }) supersededAtServer: Date | null;
}

export const CustomerPickupPhotoSchema = SchemaFactory.createForClass(CustomerPickupPhoto);

CustomerPickupPhotoSchema.index({ pickupId: 1, idempotencyKey: 1 }, { unique: true });
CustomerPickupPhotoSchema.index({ cloudinaryAssetId: 1 }, {
  unique: true,
  partialFilterExpression: { cloudinaryAssetId: { $type: 'string' } },
});
CustomerPickupPhotoSchema.index({ pickupId: 1, customerId: 1, status: 1, displayOrder: 1 });
CustomerPickupPhotoSchema.index({ status: 1, uploadAuthorizationExpiresAt: 1, cleanupStatus: 1 });
CustomerPickupPhotoSchema.index({ replacesPhotoId: 1 }, {
  partialFilterExpression: { replacesPhotoId: { $type: 'string' } },
});
