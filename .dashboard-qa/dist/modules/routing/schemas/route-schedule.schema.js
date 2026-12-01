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
import { Schema as MongooseSchema } from 'mongoose';
let RouteSchedule = class RouteSchedule {
    vehicleId;
    divisionId;
    weekday;
    windowStart;
    windowEnd;
    defaultEmployeeId;
    isActive;
    effectiveFrom;
    effectiveTo;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Vehicle', required: true, index: true }),
    __metadata("design:type", String)
], RouteSchedule.prototype, "vehicleId", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true }),
    __metadata("design:type", String)
], RouteSchedule.prototype, "divisionId", void 0);
__decorate([
    Prop({ type: Number, required: true, min: 1, max: 7, index: true }),
    __metadata("design:type", Number)
], RouteSchedule.prototype, "weekday", void 0);
__decorate([
    Prop({ type: String, required: true, default: '09:00' }),
    __metadata("design:type", String)
], RouteSchedule.prototype, "windowStart", void 0);
__decorate([
    Prop({ type: String, required: true, default: '13:00' }),
    __metadata("design:type", String)
], RouteSchedule.prototype, "windowEnd", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', default: null }),
    __metadata("design:type", Object)
], RouteSchedule.prototype, "defaultEmployeeId", void 0);
__decorate([
    Prop({ default: true, index: true }),
    __metadata("design:type", Boolean)
], RouteSchedule.prototype, "isActive", void 0);
__decorate([
    Prop({ type: Date, required: true, default: () => new Date() }),
    __metadata("design:type", Date)
], RouteSchedule.prototype, "effectiveFrom", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], RouteSchedule.prototype, "effectiveTo", void 0);
RouteSchedule = __decorate([
    Schema({ collection: 'routeschedules', timestamps: true })
], RouteSchedule);
export { RouteSchedule };
export const RouteScheduleSchema = SchemaFactory.createForClass(RouteSchedule);
RouteScheduleSchema.index({ vehicleId: 1, weekday: 1, effectiveFrom: 1 }, { unique: true });
RouteScheduleSchema.index({ divisionId: 1, weekday: 1 });
RouteScheduleSchema.index({ vehicleId: 1, weekday: 1 });
//# sourceMappingURL=route-schedule.schema.js.map