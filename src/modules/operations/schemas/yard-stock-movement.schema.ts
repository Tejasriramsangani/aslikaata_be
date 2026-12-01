import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardStockMovementDocument = HydratedDocument<YardStockMovement>;

/** Immutable physical stock ledger. Financial purchase vouchers remain separate. */
@Schema({ collection: 'operations_yard_stock_movements', timestamps: { createdAt: true, updatedAt: false } })
export class YardStockMovement {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true })
  divisionId: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'InwardVoucher', default: null, index: true, immutable: true })
  purchaseVoucherId?: string | null;

  @Prop({ type: String, default: null, index: true, immutable: true })
  requestId?: string | null;

  @Prop({ type: String, default: null, immutable: true })
  payloadHash?: string | null;

  @Prop({ required: true, default: 'PURCHASE_INWARD', enum: ['PURCHASE_INWARD', 'BIN_ALLOCATION', 'BIN_TRANSFER', 'YARD_TRANSFER', 'CLASSIFICATION_CHANGE', 'ADJUSTMENT', 'COUNT_RECONCILIATION', 'PROCESSING_INPUT', 'PROCESSING_OUTPUT', 'SALE_OUTWARD', 'SALE_RETURN_INWARD'], immutable: true })
  movementType: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardProcessingBatch', default: null, index: true, immutable: true })
  processingBatchId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardSale', default: null, index: true, immutable: true })
  yardSaleId?: string | null;

  @Prop({ type: Number, default: null, immutable: true })
  yardSaleLineNumber?: number | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, immutable: true })
  fromDivisionId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, immutable: true })
  toDivisionId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardLocation', default: null, immutable: true })
  fromYardId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardLocation', default: null, immutable: true })
  toYardId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardBin', default: null, immutable: true })
  fromBinId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardBin', default: null, immutable: true })
  toBinId?: string | null;

  @Prop({ required: true, default: 0, min: 0, immutable: true })
  lineNumber: number;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: true, index: true, immutable: true })
  productId: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', required: true, immutable: true })
  categoryId: string;

  @Prop({ required: true, immutable: true })
  categoryNameSnapshot: string;

  @Prop({ required: true, immutable: true })
  productNameSnapshot: string;

  @Prop({ required: true, enum: ['KG'], immutable: true })
  quantityUnit: 'KG';

  @Prop({ required: true, min: 0, immutable: true })
  quantity: number;

  @Prop({ required: true, min: 0, immutable: true })
  unitRatePaise: number;

  @Prop({ required: true, min: 0, immutable: true })
  acquisitionValuePaise: number;

  /** Physical age allocation audit snapshot; does not affect weighted-average financial costing. */
  @Prop({ type: [MongooseSchema.Types.Mixed], default: [], immutable: true })
  ageAllocations: Record<string, unknown>[];

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapRate', default: null, immutable: true })
  rateRevisionId?: string | null;

  @Prop({ type: String, default: null, enum: ['WALK_IN_PURCHASE', 'B2B_PURCHASE', 'PICKUP_ACQUISITION'], immutable: true })
  sourceType?: 'WALK_IN_PURCHASE' | 'B2B_PURCHASE' | 'PICKUP_ACQUISITION' | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true })
  actorId: string;

  @Prop({ required: true, immutable: true })
  actorRole: string;

  @Prop({ required: true, default: 'RAW_UNSORTED', enum: ['RAW_UNSORTED', 'SEGREGATED', 'PROCESSED_GRADED', 'REJECTED_DAMAGED', 'REUSABLE_RESALE_READY', 'SORTING_IN_PROGRESS', 'BALED_READY_FOR_SALE'], immutable: true })
  stage: string;

  @Prop({ type: String, default: null, immutable: true })
  fromStage?: string | null;

  @Prop({ type: String, default: null, immutable: true })
  reason?: string | null;

  @Prop({ type: Number, default: null, immutable: true })
  countedQuantityKg?: number | null;

  @Prop({ type: Number, default: null, immutable: true })
  systemQuantityBeforeKg?: number | null;

  @Prop({ type: Number, default: null, immutable: true })
  varianceKg?: number | null;

  @Prop({ type: String, enum: ['IN', 'OUT'], default: null, immutable: true })
  direction?: 'IN' | 'OUT' | null;

  @Prop({ required: true, default: 'Receiving', trim: true, immutable: true })
  yardLocation: string;
}

export const YardStockMovementSchema = SchemaFactory.createForClass(YardStockMovement);
YardStockMovementSchema.index({ purchaseVoucherId: 1, lineNumber: 1 }, { unique: true, partialFilterExpression: { purchaseVoucherId: { $type: 'objectId' } }, name: 'unique_purchase_inward_line' });
YardStockMovementSchema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } }, name: 'unique_inventory_movement_request' });
YardStockMovementSchema.index({ divisionId: 1, productId: 1, createdAt: -1 });
