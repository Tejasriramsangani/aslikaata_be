import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardBuyerDocument = HydratedDocument<YardBuyer>;

@Schema({ collection: 'operations_yard_buyers', timestamps: true })
export class YardBuyer {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true })
  divisionId: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, lowercase: true, trim: true, index: true })
  normalizedName: string;

  @Prop({ required: true, enum: ['INDIVIDUAL', 'BUSINESS', 'DEALER', 'THIRD_PARTY'], index: true })
  buyerType: string;

  @Prop({ type: String, default: null, trim: true })
  phone?: string | null;

  @Prop({ type: String, default: null, lowercase: true, trim: true })
  email?: string | null;

  @Prop({ type: String, default: null, trim: true })
  businessName?: string | null;

  @Prop({ type: String, default: null, trim: true, uppercase: true })
  gstin?: string | null;

  @Prop({ type: String, default: null, trim: true })
  address?: string | null;

  @Prop({ default: 'ACTIVE', enum: ['ACTIVE', 'INACTIVE', 'ARCHIVED'], index: true })
  status: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true })
  createdById: string;
}

export const YardBuyerSchema = SchemaFactory.createForClass(YardBuyer);
YardBuyerSchema.index({ divisionId: 1, normalizedName: 1, phone: 1 }, { unique: true, name: 'unique_yard_buyer_per_location' });
YardBuyerSchema.index({ divisionId: 1, status: 1, buyerType: 1, name: 1 });
