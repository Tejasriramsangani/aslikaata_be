import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type SupportTicketDocument = HydratedDocument<SupportTicket>;
export type SupportTicketEventDocument = HydratedDocument<SupportTicketEvent>;

@Schema({ collection: 'supporttickets', timestamps: true })
export class SupportTicket {
  @Prop({ required: true, index: true }) customerId: string;
  @Prop({ required: true, unique: true, index: true }) ticketCode: string;
  @Prop({ required: true, trim: true, maxlength: 160 }) subject: string;
  @Prop({ required: true, trim: true, maxlength: 80 }) category: string;
  @Prop({ required: true, enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], default: 'NORMAL' }) priority: string;
  @Prop({ required: true, trim: true, maxlength: 4000 }) description: string;
  @Prop({ required: true, enum: ['OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED'], default: 'OPEN', index: true }) status: string;
  @Prop({ required: true }) createdBy: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) assignedTo?: string | null;
}
export const SupportTicketSchema = SchemaFactory.createForClass(SupportTicket);

@Schema({ collection: 'supportticketevents', timestamps: { createdAt: 'occurredAt', updatedAt: false } })
export class SupportTicketEvent {
  @Prop({ required: true, index: true }) customerId: string;
  @Prop({ required: true, index: true }) ticketId: string;
  @Prop({ required: true }) eventType: string;
  @Prop({ type: Object, required: true }) actor: { userId?: string; name?: string; role: string };
  @Prop({ type: Object, default: {} }) changes?: Record<string, unknown>;
}
export const SupportTicketEventSchema = SchemaFactory.createForClass(SupportTicketEvent);
SupportTicketEventSchema.index({ customerId: 1, occurredAt: -1 });
