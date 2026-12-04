import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type TimeSlotDocument = HydratedDocument<TimeSlot>;

@Schema({ collection: 'timeslots', timestamps: true })
export class TimeSlot {
  @Prop({ required: true, trim: true })
  startTime: string; // "09:00"

  @Prop({ required: true, trim: true })
  endTime: string; // "12:00"

  @Prop({ min: 0, max: 1439 })
  startMinutes?: number;

  @Prop({ min: 1, max: 1440 })
  endMinutes?: number;

  @Prop({ default: 'Asia/Kolkata', trim: true })
  timezone: string;

  @Prop({ required: true, trim: true })
  displayLabel: string; // "09:00 AM - 12:00 PM"

  @Prop({ required: true, default: 10, min: 1 })
  maxPickups: number; // Maximum pickup capacity for this slot

  @Prop({ default: 0 })
  displayOrder: number;

  @Prop({ default: true })
  isActive: boolean;

  @Prop({ default: false })
  isArchived: boolean;

  @Prop({ default: 1, min: 1 })
  revision: number;
}

export const TimeSlotSchema = SchemaFactory.createForClass(TimeSlot);
TimeSlotSchema.index({ startMinutes: 1, endMinutes: 1, _id: 1 });
TimeSlotSchema.index({ displayOrder: 1 });
