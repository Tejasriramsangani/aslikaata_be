var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
let TimeSlot = class TimeSlot {
    startTime;
    endTime;
    displayLabel;
    maxPickups;
    displayOrder;
    isActive;
};
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], TimeSlot.prototype, "startTime", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], TimeSlot.prototype, "endTime", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], TimeSlot.prototype, "displayLabel", void 0);
__decorate([
    Prop({ required: true, default: 10, min: 1 }),
    __metadata("design:type", Number)
], TimeSlot.prototype, "maxPickups", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], TimeSlot.prototype, "displayOrder", void 0);
__decorate([
    Prop({ default: true }),
    __metadata("design:type", Boolean)
], TimeSlot.prototype, "isActive", void 0);
TimeSlot = __decorate([
    Schema({ collection: 'timeslots', timestamps: true })
], TimeSlot);
export { TimeSlot };
export const TimeSlotSchema = SchemaFactory.createForClass(TimeSlot);
TimeSlotSchema.index({ displayOrder: 1 });
//# sourceMappingURL=time-slot.schema.js.map