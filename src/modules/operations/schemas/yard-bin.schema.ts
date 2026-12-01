import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardBinDocument = HydratedDocument<YardBin>;

@Schema({ collection: 'operations_yard_bins', timestamps: true })
export class YardBin {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true })
  divisionId: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardLocation', required: true, index: true })
  yardId: string;

  @Prop({ required: true, uppercase: true, trim: true })
  code: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, trim: true })
  zoneName: string;

  @Prop({ required: true, trim: true })
  stockArea: string;

  @Prop({ required: true, min: 0 })
  capacityKg: number;

  @Prop({ default: 0, min: 0 })
  currentKg: number;

  /** Incremented with physical stock mutations to serialize legacy baseline captures. */
  @Prop({ default: 0, min: 0 })
  inventoryVersion: number;

  @Prop({ type: [MongooseSchema.Types.ObjectId], ref: 'ScrapCategory', default: [] })
  allowedCategoryIds: string[];

  @Prop({ type: [MongooseSchema.Types.ObjectId], ref: 'ScrapProduct', default: [] })
  allowedProductIds: string[];

  @Prop({ type: [MongooseSchema.Types.ObjectId], ref: 'User', default: [] })
  authorizedStaffUserIds: string[];

  @Prop({ default: true, index: true })
  isActive: boolean;
}

export const YardBinSchema = SchemaFactory.createForClass(YardBin);
YardBinSchema.index({ yardId: 1, code: 1 }, { unique: true, name: 'unique_bin_code_per_yard' });
YardBinSchema.index({ divisionId: 1, isActive: 1 });
