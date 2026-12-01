import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type { PricingModel } from '../pricing.js';

export type ScrapRateDocument = HydratedDocument<ScrapRate>;

@Schema({ collection: 'scraprates', timestamps: { createdAt: true, updatedAt: false } })
export class ScrapRate {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: true, index: true })
  productId: string;

  /**
   * Rate per kilogram in integer paise.
   * e.g., 25.50 Rs/kg = 2550 paise.
   */
  @Prop({ type: Number, default: null, min: 0 })
  ratePerKg?: number | null;

  /** Optional, informational estimate bounds. Never used for operational valuation. */
  @Prop({ type: Number, default: null, min: 0 })
  indicativeMinPerKgPaise?: number | null;

  @Prop({ type: Number, default: null, min: 0 })
  indicativeMaxPerKgPaise?: number | null;

  @Prop({ type: String, enum: ['FIXED_PER_KG', 'FIXED_PER_PIECE', 'RANGE_PER_PIECE'], default: 'FIXED_PER_KG' })
  pricingModel: PricingModel;

  @Prop({ type: Number, default: null, min: 1 })
  ratePerPiece?: number | null;

  @Prop({ type: Number, default: null, min: 1 })
  minimumPerPiece?: number | null;

  @Prop({ type: Number, default: null, min: 1 })
  maximumPerPiece?: number | null;

  @Prop({ type: String, default: '' })
  changeReason?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', default: null })
  categoryIdSnapshot?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapSubcategory', default: null })
  subcategoryIdSnapshot?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapRate', default: null })
  previousRateId?: string | null;

  @Prop({ type: Object, default: null })
  previousRateSnapshot?: {
    pricingModel: PricingModel; ratePerKg: number | null; indicativeMinPerKgPaise?: number | null; indicativeMaxPerKgPaise?: number | null; ratePerPiece: number | null;
    minimumPerPiece: number | null; maximumPerPiece: number | null;
  } | null;

  @Prop({ type: String, enum: ['KG', 'PIECE'], default: 'KG' })
  measurementUnit?: 'KG' | 'PIECE';

  @Prop({ type: String, default: 'ADMIN' })
  publishingSource?: string;

  @Prop({ type: String, default: 'ADMIN' })
  actorRoleSnapshot?: string;

  /** Test-only display price; excluded from booking, settlement and inventory valuation. */
  @Prop({ type: Boolean, default: false, immutable: true })
  isSyntheticTestRate?: boolean;

  @Prop({ required: true, default: () => new Date() })
  effectiveFrom: Date;

  /**
   * Effective end date. If null, this is the currently active rate.
   */
  @Prop({ type: Date, default: null })
  effectiveTo?: Date | null;

  @Prop({ type: Number, default: 0 })
  marketBenchmarkRate?: number;

  @Prop({ type: Number, default: 0 })
  marginDelta?: number;

  @Prop({ type: String, default: 'FLAT' })
  marginType?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User' })
  createdById: string;
}

export const ScrapRateSchema = SchemaFactory.createForClass(ScrapRate);
ScrapRateSchema.pre('validate', function () {
  if (!this.isSyntheticTestRate && !this.createdById) {
    throw new Error('A published rate requires an authorized actor.');
  }
  const model = this.pricingModel ?? 'FIXED_PER_KG';
  if (model === 'FIXED_PER_KG' && (!Number.isSafeInteger(this.ratePerKg) || this.ratePerKg! < 0)) {
    throw new Error('A valid integer paise rate per kilogram is required.');
  }
  if (model === 'FIXED_PER_PIECE' && (!Number.isSafeInteger(this.ratePerPiece) || this.ratePerPiece! < 1 || this.ratePerKg != null)) {
    throw new Error('A fixed piece rate in integer paise is required.');
  }
  if (model === 'RANGE_PER_PIECE' && (!Number.isSafeInteger(this.minimumPerPiece) || !Number.isSafeInteger(this.maximumPerPiece) || this.minimumPerPiece! < 1 || this.minimumPerPiece! > this.maximumPerPiece! || this.ratePerKg != null)) {
    throw new Error('A valid minimum and maximum piece rate in integer paise is required.');
  }
});
ScrapRateSchema.index({ productId: 1, effectiveFrom: -1 });
ScrapRateSchema.index({ productId: 1, effectiveTo: 1 });
ScrapRateSchema.index(
  { productId: 1 },
  { unique: true, partialFilterExpression: { effectiveTo: null }, name: 'one_active_rate_per_product' },
);
