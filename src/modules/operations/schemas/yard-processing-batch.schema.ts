import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardProcessingBatchDocument = HydratedDocument<YardProcessingBatch>;

/** Immutable record of a KG-only transformation. Cost snapshots use integer paise. */
@Schema({ collection: 'operations_yard_processing_batches', timestamps: { createdAt: true, updatedAt: false } })
export class YardProcessingBatch {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true })
  divisionId: string;

  @Prop({ required: true, immutable: true, index: true })
  requestId: string;

  @Prop({ required: true, immutable: true })
  payloadHash: string;

  @Prop({ required: true, immutable: true })
  batchCode: string;

  @Prop({ required: true, enum: ['SORTING', 'SEGREGATION', 'GRADING', 'RAW_TO_PROCESSED', 'PROCESSING'], immutable: true })
  processType: string;

  @Prop({ required: true, immutable: true })
  reason: string;

  @Prop({ type: String, default: null, immutable: true })
  lossReason?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, immutable: true })
  responsibleEmployeeId: string;

  @Prop({ required: true, immutable: true })
  responsibleEmployeeName: string;

  @Prop({ type: [MongooseSchema.Types.Mixed], required: true, immutable: true })
  inputs: Record<string, unknown>[];

  @Prop({ type: [MongooseSchema.Types.Mixed], required: true, immutable: true })
  outputs: Record<string, unknown>[];

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [], immutable: true })
  lossAgeAllocations: Record<string, unknown>[];

  @Prop({ required: true, min: 0, immutable: true })
  inputKg: number;

  @Prop({ required: true, min: 0, immutable: true })
  outputKg: number;

  @Prop({ required: true, min: 0, immutable: true })
  processingLossKg: number;

  @Prop({ required: true, min: 0, immutable: true })
  inputAcquisitionCostPaise: number;

  @Prop({ required: true, min: 0, immutable: true })
  processingExpensePaise: number;

  @Prop({ required: true, min: 0, immutable: true })
  outputInventoryValuePaise: number;

  @Prop({ required: true, min: 0, immutable: true })
  lossValuePaise: number;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true })
  actorId: string;

  @Prop({ required: true, immutable: true })
  actorRole: string;
}

export const YardProcessingBatchSchema = SchemaFactory.createForClass(YardProcessingBatch);
YardProcessingBatchSchema.index({ divisionId: 1, requestId: 1 }, { unique: true, name: 'unique_processing_request_per_location' });
YardProcessingBatchSchema.index({ divisionId: 1, batchCode: 1 }, { unique: true, name: 'unique_processing_batch_code_per_location' });
YardProcessingBatchSchema.index({ divisionId: 1, createdAt: -1 });
