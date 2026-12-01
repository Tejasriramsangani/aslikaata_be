import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardPurchasePaymentDocument = HydratedDocument<YardPurchasePayment>;

@Schema({ _id: false })
export class YardPurchasePaymentAllocation {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'InwardVoucher', required: true })
  purchaseVoucherId: string;

  @Prop({ required: true, min: 1 })
  amountPaise: number;
}
export const YardPurchasePaymentAllocationSchema = SchemaFactory.createForClass(YardPurchasePaymentAllocation);

@Schema({ collection: 'operations_yard_purchase_payments', timestamps: true })
export class YardPurchasePayment {
  @Prop({ required: true, unique: true, trim: true, index: true, immutable: true })
  paymentRequestId: string;

  @Prop({ required: true, trim: true, immutable: true })
  payloadHash: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true })
  divisionId: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardSupplier', required: true, index: true, immutable: true })
  supplierId: string;

  @Prop({ required: true, enum: ['CASH', 'UPI_INSTANT', 'NEFT_RTGS'], immutable: true })
  paymentMethod: string;

  @Prop({ required: true, min: 1, immutable: true })
  amountPaise: number;

  @Prop({ type: String, default: null, trim: true, immutable: true })
  paymentReference?: string | null;

  /** Normalized reference fingerprints retained across reconciliation to prevent reuse. */
  @Prop({ type: [String], default: undefined })
  referenceHashes: string[];

  @Prop({ type: String, default: null, trim: true })
  reconciliationReference?: string | null;

  @Prop({ required: true, enum: ['PENDING_RECONCILIATION', 'COMPLETED', 'REVERSED', 'REFUNDED'], index: true })
  status: string;

  @Prop({ type: [YardPurchasePaymentAllocationSchema], required: true, immutable: true })
  allocations: YardPurchasePaymentAllocation[];

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true })
  recordedById: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null })
  reconciledById?: string | null;

  @Prop({ type: Date, default: null })
  reconciledAt?: Date | null;

  @Prop({ type: Date, default: null })
  reversedAt?: Date | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null })
  reversedById?: string | null;

  @Prop({ type: String, default: null, trim: true })
  reversalReason?: string | null;

  @Prop({ type: String, default: null, trim: true })
  reversalReference?: string | null;
}

export const YardPurchasePaymentSchema = SchemaFactory.createForClass(YardPurchasePayment);
YardPurchasePaymentSchema.index({ divisionId: 1, supplierId: 1, createdAt: -1 });
YardPurchasePaymentSchema.index({ divisionId: 1, status: 1, createdAt: -1 });
YardPurchasePaymentSchema.index({ referenceHashes: 1 }, { unique: true, name: 'uniq_yard_purchase_payment_reference_hashes', partialFilterExpression: { referenceHashes: { $exists: true } } });
