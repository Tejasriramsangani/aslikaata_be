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
export var RouteRunStatus;
(function (RouteRunStatus) {
    RouteRunStatus["PLANNED"] = "PLANNED";
    RouteRunStatus["FINALIZED"] = "FINALIZED";
    RouteRunStatus["IN_PROGRESS"] = "IN_PROGRESS";
    RouteRunStatus["COMPLETED"] = "COMPLETED";
    RouteRunStatus["CANCELLED"] = "CANCELLED";
})(RouteRunStatus || (RouteRunStatus = {}));
let RouteStop = class RouteStop {
    pickupId;
    sequence;
    plannedMaxKg;
    status;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true }),
    __metadata("design:type", String)
], RouteStop.prototype, "pickupId", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], RouteStop.prototype, "sequence", void 0);
__decorate([
    Prop({ type: Number, required: true, default: 0 }),
    __metadata("design:type", Number)
], RouteStop.prototype, "plannedMaxKg", void 0);
__decorate([
    Prop({ type: String, default: 'SCHEDULED' }),
    __metadata("design:type", String)
], RouteStop.prototype, "status", void 0);
RouteStop = __decorate([
    Schema({ _id: false })
], RouteStop);
export { RouteStop };
export const RouteStopSchema = SchemaFactory.createForClass(RouteStop);
let RouteRun = class RouteRun {
    date;
    vehicleId;
    divisionId;
    employeeProfileId;
    status;
    windowStart;
    windowEnd;
    stops;
    usedKg;
    usedStops;
    originalDate;
};
__decorate([
    Prop({ required: true, index: true }),
    __metadata("design:type", String)
], RouteRun.prototype, "date", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Vehicle', required: true, index: true }),
    __metadata("design:type", String)
], RouteRun.prototype, "vehicleId", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true }),
    __metadata("design:type", String)
], RouteRun.prototype, "divisionId", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', default: null, index: true }),
    __metadata("design:type", Object)
], RouteRun.prototype, "employeeProfileId", void 0);
__decorate([
    Prop({ type: String, enum: RouteRunStatus, default: RouteRunStatus.PLANNED, index: true }),
    __metadata("design:type", String)
], RouteRun.prototype, "status", void 0);
__decorate([
    Prop({ type: String, required: true, default: '09:00' }),
    __metadata("design:type", String)
], RouteRun.prototype, "windowStart", void 0);
__decorate([
    Prop({ type: String, required: true, default: '13:00' }),
    __metadata("design:type", String)
], RouteRun.prototype, "windowEnd", void 0);
__decorate([
    Prop({ type: [RouteStopSchema], default: [] }),
    __metadata("design:type", Array)
], RouteRun.prototype, "stops", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], RouteRun.prototype, "usedKg", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], RouteRun.prototype, "usedStops", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], RouteRun.prototype, "originalDate", void 0);
RouteRun = __decorate([
    Schema({ collection: 'routeruns', timestamps: true })
], RouteRun);
export { RouteRun };
export const RouteRunSchema = SchemaFactory.createForClass(RouteRun);
RouteRunSchema.index({ date: 1, divisionId: 1 });
RouteRunSchema.index({ date: 1, status: 1 });
RouteRunSchema.index({ employeeProfileId: 1, date: 1 });
RouteRunSchema.index({ vehicleId: 1, date: 1 });
//# sourceMappingURL=route-run.schema.js.map