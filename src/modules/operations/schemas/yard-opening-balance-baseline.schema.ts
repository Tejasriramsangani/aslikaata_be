import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardOpeningBalanceBaselineDocument = HydratedDocument<YardOpeningBalanceBaseline>;

@Schema({ _id: false })
export class YardOpeningBalanceLine {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: true, immutable: true }) productId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', required: true, immutable: true }) categoryId: string;
  @Prop({ required: true, immutable: true }) productNameSnapshot: string;
  @Prop({ required: true, immutable: true }) categoryNameSnapshot: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardLocation', required: true, immutable: true }) yardId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardBin', required: true, immutable: true }) binId: string;
  @Prop({ required: true, immutable: true }) yardCodeSnapshot: string;
  @Prop({ required: true, immutable: true }) binCodeSnapshot: string;
  @Prop({ required: true, immutable: true }) classification: string;
  @Prop({ required: true, min: 0, immutable: true }) quantityKg: number;
  @Prop({ required: true, min: 0, immutable: true }) averageCostPaisePerKg: number;
  @Prop({ required: true, min: 0, immutable: true }) acquisitionValuePaise: number;
  @Prop({ required: true, enum: ['UNKNOWN_LEGACY_AGE'], immutable: true }) ageStatus: 'UNKNOWN_LEGACY_AGE';
}
export const YardOpeningBalanceLineSchema = SchemaFactory.createForClass(YardOpeningBalanceLine);

@Schema({ collection: 'operations_yard_opening_baselines', timestamps: true })
export class YardOpeningBalanceBaseline {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true }) divisionId: string;
  @Prop({ required: true, unique: true, trim: true, immutable: true }) requestId: string;
  @Prop({ required: true, immutable: true }) payloadHash: string;
  @Prop({ required: true, unique: true, immutable: true }) baselineCode: string;
  @Prop({ required: true, trim: true, immutable: true }) reason: string;
  @Prop({ required: true, immutable: true }) effectiveAt: Date;
  @Prop({ type: [YardOpeningBalanceLineSchema], required: true, immutable: true }) lines: YardOpeningBalanceLine[];
  @Prop({ required: true, min: 0, immutable: true }) totalQuantityKg: number;
  @Prop({ required: true, min: 0, immutable: true }) totalAcquisitionValuePaise: number;
  @Prop({ required: true, immutable: true }) lineCount: number;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) createdById: string;
  @Prop({ required: true, immutable: true }) createdByRole: string;
}

export const YardOpeningBalanceBaselineSchema = SchemaFactory.createForClass(YardOpeningBalanceBaseline);
YardOpeningBalanceBaselineSchema.index({ divisionId: 1 }, { unique: true, name: 'one_opening_baseline_per_service_location' });
YardOpeningBalanceBaselineSchema.index({ divisionId: 1, effectiveAt: -1 });
