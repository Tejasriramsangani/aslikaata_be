import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import type { CatalogImageAsset } from '../../../common/utils/cloudinary.util.js';

export type ScrapCategoryDocument = HydratedDocument<ScrapCategory>;

@Schema({ collection: 'scrapcategories', timestamps: true })
export class ScrapCategory {
  @Prop({ required: true, trim: true })
  name: string; // Paper, Plastic, Metal, E-Waste, Rubber, Others

  @Prop({ required: true, unique: true, uppercase: true, trim: true })
  code: string; // PAPER, PLASTIC, METAL, etc.

  @Prop({ type: String, default: null })
  iconUrl?: string | null;

  @Prop({ type: String, default: '' })
  description?: string;

  @Prop({ type: Object, default: null })
  iconAsset?: CatalogImageAsset | null;

  /** Emoji shown in customer & employee apps. Empty = apps fall back to a generic icon. */
  @Prop({ type: String, default: '' })
  emoji?: string;

  @Prop({ default: 0 })
  displayOrder: number;

  @Prop({ default: true })
  isActive: boolean;

  @Prop({ type: Date, default: null, index: true })
  archivedAt?: Date | null;
}

export const ScrapCategorySchema = SchemaFactory.createForClass(ScrapCategory);
ScrapCategorySchema.index({ displayOrder: 1 });
