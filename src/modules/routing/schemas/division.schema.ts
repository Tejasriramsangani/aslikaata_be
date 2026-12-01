import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { Schema as MongooseSchema } from 'mongoose';

export type DivisionDocument = HydratedDocument<Division>;

@Schema({ _id: false })
export class GeoPolygon {
  @Prop({ type: String, enum: ['Polygon'], default: 'Polygon' })
  type: string;

  @Prop({ type: [[[Number]]], required: true }) // Coordinates array [ [ [lng, lat], ... ] ]
  coordinates: number[][][];
}
export const GeoPolygonSchema = SchemaFactory.createForClass(GeoPolygon);

@Schema({ collection: 'divisions', timestamps: true })
export class Division {
  @Prop({ required: true, trim: true })
  name: string; // e.g. "Vijayawada Central", "Benz Circle Division"

  @Prop({ required: true, unique: true, uppercase: true, trim: true, index: true })
  code: string; // e.g. "DIV-VJA-01"

  @Prop({ type: String, trim: true, default: '' })
  city?: string;

  @Prop({ type: String, trim: true, default: '' })
  state?: string;

  @Prop({ type: String, trim: true, default: 'India' })
  country?: string;

  @Prop({ type: Boolean, default: false })
  isDefault: boolean;

  @Prop({ type: GeoPolygonSchema, required: false })
  boundary?: GeoPolygon;

  @Prop({ type: [String], default: [], index: true })
  pincodes: string[]; // e.g. ["520001", "520002", "520010"]

  @Prop({ default: true, index: true })
  isActive: boolean;

  /** Effective owner for open operational records whose original division is archived. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true })
  operationalOwnerDivisionId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null })
  operationalOwnerMappedById?: string | null;

  @Prop({ type: Date, default: null })
  operationalOwnerMappedAt?: Date | null;

  @Prop({ type: String, default: null, maxlength: 500 })
  operationalOwnerMappingReason?: string | null;
}

export const DivisionSchema = SchemaFactory.createForClass(Division);
DivisionSchema.index({ boundary: '2dsphere' });
DivisionSchema.index({ isDefault: 1 }, { unique: true, partialFilterExpression: { isDefault: true }, name: 'one_default_service_location' });
