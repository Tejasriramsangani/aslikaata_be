import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type SessionDocument = HydratedDocument<Session>;

@Schema({ collection: 'sessions', timestamps: true })
export class Session {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true })
  userId: string;

  @Prop({ required: true })
  refreshTokenHash: string;

  @Prop({ required: true, index: true })
  familyId: string;

  @Prop({ enum: ['CUSTOMER', 'EMPLOYEE', 'ADMIN'], default: 'CUSTOMER' })
  sessionRole?: 'CUSTOMER' | 'EMPLOYEE' | 'ADMIN';

  /** Stable across refresh-token rotation; used for absolute and financial recency limits. */
  @Prop({ type: Date, default: null })
  familyCreatedAt?: Date | null;

  /** Only updated by foreground, user-initiated activity, never by refresh itself. */
  @Prop({ type: Date, default: null })
  lastActivityAt?: Date | null;

  @Prop({ type: Date, default: null })
  absoluteExpiresAt?: Date | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  deviceInfo?: Record<string, any>;

  @Prop({ required: true })
  expiresAt: Date;

  @Prop({ type: Date, default: null })
  revokedAt?: Date | null;

  @Prop({ type: Date, default: null })
  reauthenticatedAt?: Date | null;

  /** Idempotent refresh recovery metadata. The response is AES-GCM encrypted at rest. */
  @Prop({ type: String, default: null })
  refreshRequestIdHash?: string | null;

  @Prop({ type: String, default: null })
  refreshResponseCiphertext?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Session', default: null })
  refreshSuccessorSessionId?: string | null;

  createdAt?: Date;
}

export const SessionSchema = SchemaFactory.createForClass(Session);
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
