import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardSaleDocument = HydratedDocument<YardSale>;

@Schema({ _id: false })
export class YardSaleLine {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: true }) productId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', required: true }) categoryId: string;
  @Prop({ required: true }) productNameSnapshot: string;
  @Prop({ required: true }) categoryNameSnapshot: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardLocation', required: true }) yardId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardBin', required: true }) binId: string;
  @Prop({ required: true }) yardCodeSnapshot: string;
  @Prop({ required: true }) binCodeSnapshot: string;
  @Prop({ required: true, enum: ['RAW_UNSORTED', 'SEGREGATED', 'PROCESSED_GRADED', 'REJECTED_DAMAGED', 'REUSABLE_RESALE_READY', 'SORTING_IN_PROGRESS', 'BALED_READY_FOR_SALE'] }) classification: string;
  @Prop({ required: true, enum: ['KG'] }) quantityUnit: 'KG';
  @Prop({ required: true, min: 0.001 }) quantityKg: number;
  @Prop({ required: true, min: 0 }) sellingRatePaisePerKg: number;
  @Prop({ required: true, min: 0 }) referenceMarketRatePaisePerKg: number;
  @Prop({ required: true, min: 0 }) lineSubtotalPaise: number;
  @Prop({ required: true, min: 0 }) taxPaise: number;
  @Prop({ required: true, min: 0 }) costBasisPaisePerKg: number;
  @Prop({ required: true, min: 0 }) costOfGoodsSoldPaise: number;
  @Prop({ type: String, default: null }) rateOverrideReason?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) rateOverrideById?: string | null;
}
export const YardSaleLineSchema = SchemaFactory.createForClass(YardSaleLine);

@Schema({ collection: 'operations_yard_sales', timestamps: true })
export class YardSale {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true }) divisionId: string;
  @Prop({ required: true, unique: true, index: true, immutable: true }) draftRequestId: string;
  @Prop({ required: true, immutable: true }) draftPayloadHash: string;
  @Prop({ type: String, default: null, immutable: true }) confirmationRequestId?: string | null;
  @Prop({ type: String, default: null, immutable: true }) confirmationPayloadHash?: string | null;
  @Prop({ required: true, trim: true, unique: true, immutable: true }) saleCode: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardBuyer', required: true, index: true, immutable: true }) buyerId: string;
  @Prop({ required: true, immutable: true }) buyerNameSnapshot: string;
  @Prop({ required: true, immutable: true }) buyerTypeSnapshot: string;
  @Prop({ type: String, default: null, immutable: true }) buyerGstinSnapshot?: string | null;
  @Prop({ required: true, enum: ['DRAFT', 'CONFIRMED', 'CANCELLED', 'REVERSED'], index: true }) status: string;
  @Prop({ type: [YardSaleLineSchema], required: true, default: [] }) lines: YardSaleLine[];
  @Prop({ required: true, min: 0, default: 0 }) subtotalPaise: number;
  @Prop({ required: true, min: 0, default: 0, immutable: true }) taxPaise: number;
  @Prop({ required: true, min: 0, default: 0 }) totalPaise: number;
  @Prop({ required: true, min: 0, default: 0 }) paidAmountPaise: number;
  @Prop({ required: true, min: 0, default: 0 }) pendingPaymentPaise: number;
  @Prop({ required: true, min: 0, default: 0 }) outstandingReceivablePaise: number;
  @Prop({ required: true, min: 0, default: 0 }) costOfGoodsSoldPaise: number;
  @Prop({ required: true, default: 0 }) grossMarginPaise: number;
  @Prop({ type: String, default: null }) notes?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) createdById: string;
  @Prop({ type: String, default: null }) createdByRole?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) confirmedById?: string | null;
  @Prop({ type: String, default: null }) confirmedByRole?: string | null;
  @Prop({ type: Date, default: null }) confirmedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) cancelledById?: string | null;
  @Prop({ type: String, default: null }) cancellationReason?: string | null;
  @Prop({ type: Date, default: null }) cancelledAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) reversedById?: string | null;
  @Prop({ type: String, default: null }) reversalReason?: string | null;
  @Prop({ type: Date, default: null }) reversedAt?: Date | null;
  @Prop({ type: String, default: null }) reversalRequestId?: string | null;
  @Prop({ type: String, default: null }) reversalPayloadHash?: string | null;
}

export const YardSaleSchema = SchemaFactory.createForClass(YardSale);
YardSaleSchema.index({ divisionId: 1, status: 1, createdAt: -1 });
YardSaleSchema.index({ divisionId: 1, buyerId: 1, createdAt: -1 });
YardSaleSchema.index({ confirmationRequestId: 1 }, { unique: true, partialFilterExpression: { confirmationRequestId: { $type: 'string' } }, name: 'unique_yard_sale_confirmation_request' });
