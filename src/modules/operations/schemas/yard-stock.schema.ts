import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type { StockAgeSource } from '../yard-stock-aging.js';

export type YardStockDocument = HydratedDocument<YardStock>;

@Schema({ _id: false })
export class YardStockAgeCohort {
  @Prop({ required: true, immutable: true }) cohortId: string;
  @Prop({ type: Date, default: null, immutable: true }) receivedAt: Date | null;
  @Prop({ required: true, min: 0, immutable: true }) receivedGrams: number;
  @Prop({ required: true, min: 0 }) remainingGrams: number;
  @Prop({ required: true, default: false, immutable: true }) ageKnown: boolean;
  @Prop({ type: String, required: true, enum: ['PURCHASE_RECEIPT', 'TRANSFER', 'PROCESSING_OUTPUT', 'SALE_RETURN', 'ADJUSTMENT', 'COUNT_RECONCILIATION', 'LEGACY_UNKNOWN'], immutable: true }) sourceType: StockAgeSource;
  @Prop({ type: String, default: null, immutable: true }) sourceMovementId: string | null;
  @Prop({ type: String, default: null, immutable: true }) sourceReference: string | null;
  @Prop({ type: String, default: null, immutable: true }) parentCohortId: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, immutable: true }) divisionId: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardLocation', default: null, immutable: true }) yardId: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardBin', default: null, immutable: true }) binId: string | null;
  @Prop({ type: String, default: null, immutable: true }) classification: string | null;
}
export const YardStockAgeCohortSchema = SchemaFactory.createForClass(YardStockAgeCohort);

@Schema({ collection: 'operations_yard_stock', timestamps: true })
export class YardStock {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true })
  divisionId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', default: null, index: true })
  categoryId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', default: null, index: true })
  productId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardLocation', default: null, index: true })
  yardId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardBin', default: null, index: true })
  binId?: string | null;

  @Prop({ type: String, enum: ['KG'], default: 'KG' })
  quantityUnit: 'KG';
  @Prop({ required: true, trim: true })
  categoryName: string;

  @Prop({ required: true, trim: true })
  productName: string;

  @Prop({
    default: 'BALED_READY_FOR_SALE',
    enum: ['RAW_UNSORTED', 'SEGREGATED', 'PROCESSED_GRADED', 'REJECTED_DAMAGED', 'REUSABLE_RESALE_READY', 'SORTING_IN_PROGRESS', 'BALED_READY_FOR_SALE'],
  })
  stage: string;

  @Prop({ default: 'Vijayawada Central - Bay A1' })
  yardLocation: string;

  @Prop({ required: true, default: 0 })
  currentTonnageKg: number;

  @Prop({ type: [YardStockAgeCohortSchema], default: [] })
  ageCohorts: YardStockAgeCohort[];

  @Prop({ required: true, default: 0 })
  averageInwardCostPerKgRupees: number;

  @Prop({ required: true, default: 0 })
  marketWholesaleRatePerKgRupees: number;

  @Prop({ required: true, default: 0 })
  unrealizedGrossMarginRupees: number;

  @Prop({ default: () => new Date().toISOString() })
  lastUpdated: string;
}

export const YardStockSchema = SchemaFactory.createForClass(YardStock);

YardStockSchema.index({ divisionId: 1, categoryName: 1, productName: 1, stage: 1, yardLocation: 1 }, { unique: true, partialFilterExpression: { divisionId: { $type: 'objectId' } }, name: 'location_stock_balance' });
