import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardLocationDocument = HydratedDocument<YardLocation>;

@Schema({ collection: 'operations_yards', timestamps: true })
export class YardLocation {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true })
  divisionId: string;

  @Prop({ required: true, uppercase: true, trim: true })
  code: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, min: 0 })
  capacityKg: number;

  @Prop({ default: 0, min: 0 })
  currentKg: number;

  @Prop({ default: 0, min: 0 })
  configurationVersion: number;

  @Prop({ type: [MongooseSchema.Types.ObjectId], ref: 'User', default: [] })
  authorizedStaffUserIds: string[];

  @Prop({ default: true, index: true })
  isActive: boolean;
}

export const YardLocationSchema = SchemaFactory.createForClass(YardLocation);
YardLocationSchema.index({ divisionId: 1, code: 1 }, { unique: true, name: 'unique_yard_code_per_location' });
