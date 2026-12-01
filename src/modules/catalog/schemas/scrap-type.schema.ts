import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type ScrapTypeDocument = HydratedDocument<ScrapType>;

export type ScrapTypeImageSource =
  | 'CUSTOM_UPLOAD'
  | 'CATALOG_PRODUCT'
  | 'CATALOG_CATEGORY'
  | 'DEFAULT';

export type ScrapTypeMappingMode =
  | 'CATEGORIES'
  | 'PRODUCTS'
  | 'HYBRID'
  | 'INDEPENDENT';

@Schema({ timestamps: true, collection: 'scraptypes' })
export class ScrapType {
  @Prop({ required: true, unique: true, trim: true, lowercase: true })
  code: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ default: '', trim: true })
  description: string;

  @Prop({ type: String, default: null })
  imageUrl: string | null;

  @Prop({
    type: String,
    enum: ['CUSTOM_UPLOAD', 'CATALOG_PRODUCT', 'CATALOG_CATEGORY', 'DEFAULT'],
    default: 'DEFAULT',
  })
  imageSource: ScrapTypeImageSource;

  @Prop({ type: String, default: '♻️' })
  fallbackEmoji: string;

  @Prop({
    type: String,
    enum: ['CATEGORIES', 'PRODUCTS', 'HYBRID', 'INDEPENDENT'],
    default: 'INDEPENDENT',
  })
  mappingMode: ScrapTypeMappingMode;

  @Prop({ type: [String], default: [] })
  mappedCategoryIds: string[];

  @Prop({ type: [String], default: [] })
  mappedProductIds: string[];

  @Prop({ type: Number, default: 0 })
  displayOrder: number;

  @Prop({ type: Boolean, default: true })
  isActive: boolean;

  @Prop({ type: Date, default: null })
  archivedAt: Date | null;

  @Prop({ type: String, default: null })
  createdBy: string | null;

  @Prop({ type: String, default: null })
  updatedBy: string | null;

  @Prop({ type: Number, default: 1 })
  version: number;
}

export const ScrapTypeSchema = SchemaFactory.createForClass(ScrapType);
ScrapTypeSchema.index({ isActive: 1, archivedAt: 1, displayOrder: 1 });
