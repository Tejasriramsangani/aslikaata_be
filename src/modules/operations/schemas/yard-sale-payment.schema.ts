import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardSalePaymentDocument = HydratedDocument<YardSalePayment>;

@Schema({ collection: 'operations_yard_sale_payments', timestamps: true })
export class YardSalePayment {
  @Prop({ required: true, unique: true, index: true, immutable: true }) paymentRequestId: string;
  @Prop({ required: true, immutable: true }) payloadHash: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true }) divisionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardSale', required: true, index: true, immutable: true }) saleId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardBuyer', required: true, index: true, immutable: true }) buyerId: string;
  @Prop({ required: true, enum: ['CASH', 'UPI', 'BANK_TRANSFER'], immutable: true }) paymentMethod: string;
  @Prop({ required: true, min: 1, immutable: true }) amountPaise: number;
  @Prop({ type: String, default: null, trim: true, immutable: true }) paymentReference?: string | null;
  /** Normalized reference fingerprints retained across reconciliation to prevent reuse. */
  @Prop({ type: [String], default: undefined }) referenceHashes: string[];
  @Prop({ type: String, default: null, trim: true }) reconciliationReference?: string | null;
  @Prop({ required: true, enum: ['PENDING_RECONCILIATION', 'COMPLETED', 'REVERSED', 'REFUNDED'], index: true }) status: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) recordedById: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) reconciledById?: string | null;
  @Prop({ type: Date, default: null }) reconciledAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) reversedById?: string | null;
  @Prop({ type: Date, default: null }) reversedAt?: Date | null;
  @Prop({ type: String, default: null }) reversalReason?: string | null;
  @Prop({ type: String, default: null }) reversalReference?: string | null;
}

export const YardSalePaymentSchema = SchemaFactory.createForClass(YardSalePayment);
YardSalePaymentSchema.index({ divisionId: 1, saleId: 1, createdAt: -1 });
YardSalePaymentSchema.index({ divisionId: 1, buyerId: 1, status: 1 });
YardSalePaymentSchema.index({ referenceHashes: 1 }, { unique: true, name: 'uniq_yard_sale_payment_reference_hashes', partialFilterExpression: { referenceHashes: { $exists: true } } });
