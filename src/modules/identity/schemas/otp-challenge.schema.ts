import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type OtpChallengeDocument = HydratedDocument<OtpChallenge>;

export enum OtpPurpose {
  LOGIN = 'LOGIN',
  PICKUP_COMPLETION = 'PICKUP_COMPLETION',
}

@Schema({ collection: 'otpchallenges', timestamps: true })
export class OtpChallenge {
  @Prop({ required: true, index: true })
  mobile: string;

  @Prop({ type: String, required: true, enum: OtpPurpose })
  purpose: OtpPurpose;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', default: null })
  pickupId?: string | null;

  /**
   * For the pickup completion code: the weighing summary the customer was looking at when the code was
   * issued. Sharing the code confirms exactly that summary, so if the amounts change afterwards the code
   * stops working and a new one is issued.
   */
  @Prop({ type: String, default: null })
  summaryHash?: string | null;

  /** Server snapshot: a changed amount, method or recipient invalidates this code. */
  @Prop({ type: Number, default: null }) amountPaise?: number | null;
  @Prop({ type: String, default: null }) settlementMethod?: string | null;
  @Prop({ type: String, default: null }) donationRecipientId?: string | null;
  @Prop({ type: Date, default: null }) customerAcknowledgedAt?: Date | null;

  /** P5: binds the existing completion code to one immutable transaction authorization. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'TransactionAuthorization', default: null })
  transactionAuthorizationId?: string | null;

  @Prop({ required: true })
  codeHash: string;

  /** SMS for login and gated transaction codes; APP for the legacy in-app completion code. */
  @Prop({ default: 'SMS' })
  channel: string;

  /**
   * AES-encrypted copy for completion challenges. Legacy APP codes can be shown
   * to the customer; gated SMS authorization codes are never returned by the API.
   */
  @Prop({ type: String, default: null })
  codeEnc?: string | null;

  @Prop({ default: 0 })
  attempts: number;

  @Prop({ default: 3 })
  maxAttempts: number;

  @Prop({ required: true })
  expiresAt: Date;

  @Prop({ required: true })
  resendCooldownUntil: Date;

  @Prop({ type: Date, default: null })
  consumedAt?: Date | null;
}

export const OtpChallengeSchema = SchemaFactory.createForClass(OtpChallenge);
OtpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
OtpChallengeSchema.index({ mobile: 1, purpose: 1, consumedAt: 1 });
