import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { randomUUID } from 'node:crypto';

export type PickupEvidenceReviewDocument = HydratedDocument<PickupEvidenceReview>;

@Schema({ collection: 'pickup_evidence_reviews', timestamps: true })
export class PickupEvidenceReview {
  @Prop({ type: String, required: true, unique: true, default: () => randomUUID() })
  reviewId: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, index: true })
  pickupId: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true })
  divisionId: string;

  @Prop({ type: String, required: true })
  exceptionCode: string;

  @Prop({ type: String, enum: ['REVIEWED', 'INVESTIGATING', 'RESOLVED_NO_ACTION'], required: true })
  outcome: 'REVIEWED' | 'INVESTIGATING' | 'RESOLVED_NO_ACTION';

  @Prop({ type: String, required: true, maxlength: 500 })
  notes: string;

  @Prop({ type: String, required: true })
  reviewerUserId: string;

  @Prop({ type: String, required: true })
  reviewerRole: string;

  @Prop({ type: Date, required: true, default: () => new Date() })
  reviewedAtServer: Date;
}

export const PickupEvidenceReviewSchema = SchemaFactory.createForClass(PickupEvidenceReview);
PickupEvidenceReviewSchema.index({ pickupId: 1, reviewedAtServer: -1 });
