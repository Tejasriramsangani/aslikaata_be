import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type YardCountSessionDocument = HydratedDocument<YardCountSession>;

@Schema({ _id: false })
export class YardCountLine {
  @Prop({ required: true }) movementRequestId: string;
  @Prop({ required: true }) lineKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: true }) productId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', required: true }) categoryId: string;
  @Prop({ required: true }) productNameSnapshot: string;
  @Prop({ required: true }) categoryNameSnapshot: string;
  @Prop({ required: true }) classification: string;
  @Prop({ required: true, min: 0 }) expectedKg: number;
  @Prop({ type: Number, min: 0, default: null }) countedKg?: number | null;
  @Prop({ required: true, min: 0 }) costBasisPaisePerKg: number;
  @Prop({ type: Number, default: null }) varianceKg?: number | null;
  @Prop({ type: Number, default: null }) varianceValuePaise?: number | null;
  @Prop({ type: Number, default: null }) grossVarianceKg?: number | null;
  @Prop({ type: Number, default: null }) grossVarianceValuePaise?: number | null;
  @Prop({ type: String, default: null }) investigationNote?: string | null;
}
export const YardCountLineSchema = SchemaFactory.createForClass(YardCountLine);

@Schema({ collection: 'operations_yard_count_sessions', timestamps: true })
export class YardCountSession {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true }) divisionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardLocation', required: true, index: true, immutable: true }) yardId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'YardBin', required: true, index: true, immutable: true }) binId: string;
  @Prop({ required: true, unique: true, index: true, immutable: true }) requestId: string;
  @Prop({ required: true, immutable: true }) payloadHash: string;
  @Prop({ required: true, trim: true, unique: true }) sessionCode: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true }) assignedEmployeeUserId: string;
  @Prop({ required: true }) assignedEmployeeNameSnapshot: string;
  @Prop({ required: true, enum: ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'FINALIZED'], index: true, default: 'DRAFT' }) status: string;
  @Prop({ type: [YardCountLineSchema], required: true, default: [] }) lines: YardCountLine[];
  @Prop({ required: true, default: 0 }) expectedTotalKg: number;
  @Prop({ type: Number, default: null }) countedTotalKg?: number | null;
  @Prop({ type: Number, default: null }) varianceKg?: number | null;
  @Prop({ type: Number, default: null }) varianceValuePaise?: number | null;
  @Prop({ type: Number, default: 0 }) grossVarianceKg: number;
  @Prop({ type: Number, default: 0 }) grossVarianceValuePaise: number;
  @Prop({ required: true, default: false }) approvalRequired: boolean;
  @Prop({ type: String, default: null }) countNotes?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) createdById: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) submittedById?: string | null;
  @Prop({ type: Date, default: null }) submittedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) approvedById?: string | null;
  @Prop({ type: Date, default: null }) approvedAt?: Date | null;
  @Prop({ type: String, default: null }) approvalReason?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) rejectedById?: string | null;
  @Prop({ type: String, default: null }) rejectionReason?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) finalizedById?: string | null;
  @Prop({ type: Date, default: null }) finalizedAt?: Date | null;
}

export const YardCountSessionSchema = SchemaFactory.createForClass(YardCountSession);
YardCountSessionSchema.index({ divisionId: 1, status: 1, createdAt: -1 });
YardCountSessionSchema.index({ requestId: 1 }, { unique: true, name: 'unique_yard_count_request' });
