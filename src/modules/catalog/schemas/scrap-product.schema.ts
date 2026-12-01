import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type { CatalogImageAsset } from '../../../common/utils/cloudinary.util.js';
import type { PricingModel } from '../pricing.js';

export type ScrapProductDocument = HydratedDocument<ScrapProduct>;

@Schema({ collection: 'scrapproducts', timestamps: true })
export class ScrapProduct {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', required: true, index: true })
  categoryId: string;

  @Prop({ type: String, enum: ['FIXED_PER_KG', 'FIXED_PER_PIECE', 'RANGE_PER_PIECE'], default: 'FIXED_PER_KG' })
  pricingModel: PricingModel;

  @Prop({ required: true, trim: true })
  name: string; // Iron, Copper, Brass, Newspaper, etc.

  @Prop({ required: true, unique: true, uppercase: true, trim: true })
  code: string; // IRON, COPPER, NEWSPAPER

  @Prop({ type: String, default: '' })
  description?: string | null;

  @Prop({ type: String, default: null })
  imageUrl?: string | null;

  @Prop({ type: Object, default: null })
  imageAsset?: CatalogImageAsset | null;

  /** Optional per-product emoji; apps fall back to the category emoji when empty. */
  @Prop({ type: String, default: '' })
  emoji?: string;

  @Prop({ default: true })
  isActive: boolean;

  @Prop({ default: 0 })
  displayOrder: number;

  @Prop({ type: Date, default: null, index: true })
  archivedAt?: Date | null;
}

export const ScrapProductSchema = SchemaFactory.createForClass(ScrapProduct);
ScrapProductSchema.index({ categoryId: 1, isActive: 1 });
