import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type InwardVoucherDocument = HydratedDocument<InwardVoucher>;

export interface InwardItemSubdoc {
  productId: string;
  categoryId?: string;
  rateRevisionId?: string;
  publishedRatePaise?: number;
  unitRatePaise?: number;
  negotiatedRatePaise?: number;
  rateDifferencePaise?: number;
  rateDifferencePercent?: number;
  rateOverrideReason?: string | null;
  rateOverrideById?: string | null;
  rateOverrideApprovedById?: string | null;
  rateOverrideApprovedAt?: Date | null;
  lineTotalPaise?: number;
  categoryName: string;
  productName: string;
  ratePerKgRupees: number;
  grossWeightKg: number;
  deductionKg: number;
  deductionReason: string;
  netWeightKg: number;
  lineTotalRupees: number;
}

@Schema({ collection: 'operations_inward_vouchers', timestamps: true })
export class InwardVoucher {
  @Prop({ required: true, unique: true, uppercase: true, trim: true, index: true })
  voucherNumber: string;

  @Prop({ type: String, trim: true, default: null })
  purchaseRequestId?: string | null;

  @Prop({ type: String, trim: true, default: null })
  purchasePayloadHash?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null, index: true })
  createdById?: string | null;

  @Prop({
    required: true,
    enum: ['DOORSTEP_PICKUP', 'YARD_WALK_IN', 'B2B_COMMERCIAL'],
    default: 'YARD_WALK_IN',
    index: true,
  })
  channel: string;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null, index: true })
  divisionId: string;

  @Prop({ default: 'Vijayawada Central Yard' })
  divisionName: string;

  @Prop({ required: true, trim: true })
  sellerName: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardSupplier', default: null, index: true, immutable: true })
  supplierId?: string | null;

  @Prop({ default: '' })
  sellerPhone: string;

  @Prop({
    default: 'LOCAL_KABADIS',
    enum: ['HOUSEHOLD', 'LOCAL_KABADIS', 'TRADESMAN', 'CORPORATE_B2B', 'FIELD_PICKER'],
  })
  sellerType: string;

  @Prop({ default: '' })
  vehicleReg: string;

  @Prop({ default: '' })
  assignedCollectorName: string;

  @Prop({ default: 0 })
  truckGrossWeightKg: number;

  @Prop({ default: 0 })
  truckTareWeightKg: number;

  @Prop({ default: '' })
  gstin: string;

  @Prop({ default: '' })
  eWayBillNumber: string;

  @Prop({ type: Array, default: [] })
  items: InwardItemSubdoc[];

  @Prop({ required: true, default: 0 })
  totalGrossKg: number;

  @Prop({ default: 0 })
  totalDeductionKg: number;

  @Prop({ required: true, default: 0 })
  totalNetKg: number;

  @Prop({ required: true, default: 0 })
  grandTotalRupees: number;

  @Prop({ type: Number, default: 0, min: 0 })
  grandTotalPaise: number;

  @Prop({ type: Number, default: 0, min: 0 })
  paidAmountPaise: number;

  @Prop({ type: Number, default: 0, min: 0 })
  pendingPaymentPaise: number;

  @Prop({ type: Number, default: 0, min: 0 })
  outstandingPayablePaise: number;

  @Prop({ default: 'CASH', enum: ['CASH', 'UPI_INSTANT', 'NEFT_RTGS'] })
  paymentMethod: string;

  @Prop({ default: 'PAID', enum: ['UNPAID', 'PENDING_RECONCILIATION', 'PARTIAL', 'PAID'] })
  paymentStatus: string;

  @Prop({ default: 'System Operator' })
  operatorName: string;

  @Prop({
    default: 'RECEIVED_VERIFIED',
    enum: ['RECEIVED_VERIFIED', 'PENDING_WEIGHBRIDGE_TARE', 'SHORTAGE_FLAGGED'],
  })
  status: string;

  @Prop({ default: '' })
  reconciliationNotes: string;

  @Prop({ default: () => new Date().toLocaleTimeString() })
  timestamp: string;
}

export const InwardVoucherSchema = SchemaFactory.createForClass(InwardVoucher);
InwardVoucherSchema.index({ channel: 1, createdAt: -1 });
InwardVoucherSchema.index({ purchaseRequestId: 1 }, { unique: true, partialFilterExpression: { purchaseRequestId: { $type: 'string' } }, name: 'unique_purchase_request_id' });
