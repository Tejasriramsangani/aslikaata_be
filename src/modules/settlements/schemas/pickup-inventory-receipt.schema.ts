import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type PickupInventoryReceiptDocument = HydratedDocument<PickupInventoryReceipt>;

@Schema({ _id: false })
export class PickupInventoryLine {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: false, default: null }) productId?: string | null;
  @Prop({ type: String, required: true }) productNameSnapshot: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', required: false, default: null }) categoryId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapSubcategory', default: null }) subcategoryId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapRate', required: false, default: null }) rateId?: string | null;
  @Prop({ type: String, enum: ['FIXED_PER_KG', 'FIXED_PER_PIECE', 'RANGE_PER_PIECE'], required: true }) pricingModel: string;
  @Prop({ type: String, enum: ['KG', 'PCS'], required: true }) unit: 'KG' | 'PCS';
  @Prop({ type: Number, required: true, min: 0 }) quantityGrams: number;
  @Prop({ type: Number, required: true, min: 0 }) pieceCount: number;
  @Prop({ type: Number, required: true, min: 0 }) appliedUnitRatePaise: number;
  @Prop({ type: Number, required: true, min: 0 }) acquisitionValuePaise: number;
}
export const PickupInventoryLineSchema = SchemaFactory.createForClass(PickupInventoryLine);

/** Acquisition evidence at pickup completion. Yard stock increases only after separate physical receipt. */
@Schema({ collection: 'operations_pickup_receipts', timestamps: { createdAt: true, updatedAt: false } })
export class PickupInventoryReceipt {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, unique: true, index: true }) pickupId: string;
  @Prop({ type: String, required: true }) pickupCode: string;
  @Prop({ type: String, required: true, unique: true, index: true }) idempotencyKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true }) divisionId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Invoice', required: true }) invoiceId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Settlement', required: true }) settlementId: string;
  @Prop({ type: [PickupInventoryLineSchema], required: true }) lines: PickupInventoryLine[];
  @Prop({ type: Number, required: true, min: 0 }) totalAcquisitionValuePaise: number;
  @Prop({ type: String, required: true, enum: ['AWAITING_YARD_RECEIPT'], default: 'AWAITING_YARD_RECEIPT' }) status: 'AWAITING_YARD_RECEIPT';
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) recordedBy: string;
}
export const PickupInventoryReceiptSchema = SchemaFactory.createForClass(PickupInventoryReceipt);
PickupInventoryReceiptSchema.index({ divisionId: 1, createdAt: -1 });
