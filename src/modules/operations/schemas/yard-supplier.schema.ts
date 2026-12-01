import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardSupplierDocument = HydratedDocument<YardSupplier>;

@Schema({ collection: 'operations_yard_suppliers', timestamps: true })
export class YardSupplier {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true })
  divisionId: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, lowercase: true, trim: true, index: true })
  normalizedName: string;

  @Prop({ type: String, default: null, trim: true })
  phone?: string | null;

  @Prop({ type: String, default: null, trim: true, lowercase: true })
  email?: string | null;

  @Prop({ required: true, enum: ['INDIVIDUAL', 'KABADIWALA', 'SCRAP_COLLECTOR', 'BUSINESS', 'THIRD_PARTY_DEALER'], index: true })
  supplierType: string;

  @Prop({ type: String, default: null, trim: true })
  businessName?: string | null;

  @Prop({ type: String, default: null, trim: true, uppercase: true })
  gstin?: string | null;

  @Prop({ type: String, default: null, trim: true })
  address?: string | null;

  /** Store only the last four characters for optional identity lookup; never persist full government IDs. */
  @Prop({ type: String, default: null, trim: true, maxlength: 4 })
  identityLast4?: string | null;

  @Prop({ required: true, trim: true, index: true })
  identityKey: string;

  @Prop({ default: 'ACTIVE', enum: ['ACTIVE', 'INACTIVE', 'ARCHIVED'], index: true })
  status: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true })
  createdById: string;
}

export const YardSupplierSchema = SchemaFactory.createForClass(YardSupplier);
YardSupplierSchema.index({ divisionId: 1, identityKey: 1 }, { unique: true, name: 'unique_yard_supplier_identity_per_location' });
YardSupplierSchema.index({ divisionId: 1, status: 1, name: 1 });
