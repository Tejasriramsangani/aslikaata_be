import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type SettlementDocument = HydratedDocument<Settlement>;

export enum SettlementType {
  CASH = 'CASH',
  UPI = 'UPI',
  BANK_TRANSFER = 'BANK_TRANSFER',
  DONATE = 'DONATE',
}

export enum SettlementStatus {
  COMPLETED = 'COMPLETED',
  PENDING = 'PENDING',
  FAILED = 'FAILED',
}

export enum PayoutStatus {
  PENDING_CONFIRMATION = 'PENDING_CONFIRMATION',
  CONFIRMED = 'CONFIRMED',
  FAILED = 'FAILED',
  REVERSED = 'REVERSED',
  NOT_APPLICABLE = 'NOT_APPLICABLE',
}

@Schema({ collection: 'settlements', timestamps: true })
export class Settlement {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, unique: true, index: true })
  pickupId: string;

  @Prop({ type: String, required: true, enum: SettlementType, index: true })
  type: SettlementType;

  /**
   * Settled amount in integer paise.
   */
  @Prop({ type: Number, required: true, min: 0 })
  amount: number;

  @Prop({ type: String, required: true, enum: SettlementStatus, default: SettlementStatus.COMPLETED, index: true })
  status: SettlementStatus;

  @Prop({ type: String, default: null, trim: true })
  upiReference?: string | null;

  /** Payment state is distinct from the pickup's completed settlement/valuation state. */
  @Prop({ type: String, enum: PayoutStatus, default: null, index: true })
  payoutStatus?: PayoutStatus | null;

  @Prop({ type: Date, default: null }) payoutConfirmedAt?: Date | null;
  @Prop({ type: Date, default: null }) customerAcknowledgedAt?: Date | null;
  @Prop({ type: String, default: null }) confirmationBasis?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) payoutConfirmedById?: string | null;
  @Prop({ type: Date, default: null }) payoutFailedAt?: Date | null;
  @Prop({ type: String, default: null, trim: true, maxlength: 500 }) payoutFailureReason?: string | null;

  /**
   * Mandatory unique idempotency key to prevent double settlements on retry.
   */
  @Prop({ type: String, required: true, unique: true, index: true })
  idempotencyKey: string;

  @Prop({ type: String, default: null })
  changedFromType?: string | null;

  @Prop({ type: String, default: null })
  changeReason?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'DonationRecipient', default: null })
  donationRecipientId?: string | null;

  @Prop({ type: String, default: null })
  receiptNumber?: string | null;

  @Prop({ type: Date, required: true, default: () => new Date(), index: true })
  settledAt: Date;
}

export const SettlementSchema = SchemaFactory.createForClass(Settlement);
SettlementSchema.index(
  { upiReference: 1 },
  {
    unique: true,
    partialFilterExpression: { upiReference: { $type: 'string' } },
    name: 'unique_settlement_upi_reference',
  },
);
