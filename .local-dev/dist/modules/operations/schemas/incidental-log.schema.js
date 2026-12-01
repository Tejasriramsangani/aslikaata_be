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
let IncidentalLog = class IncidentalLog {
    vehicleReg;
    driverName;
    expenseType;
    amountRupees;
    notes;
    incurredAt;
};
__decorate([
    Prop({ required: true, uppercase: true, trim: true, index: true }),
    __metadata("design:type", String)
], IncidentalLog.prototype, "vehicleReg", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], IncidentalLog.prototype, "driverName", void 0);
__decorate([
    Prop({
        required: true,
        enum: ['TOLL_PLAZA', 'PUNCTURE_REPAIR', 'MUNICIPAL_PARKING', 'VEHICLE_WASH'],
        default: 'TOLL_PLAZA',
    }),
    __metadata("design:type", String)
], IncidentalLog.prototype, "expenseType", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], IncidentalLog.prototype, "amountRupees", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], IncidentalLog.prototype, "notes", void 0);
__decorate([
    Prop({ default: () => new Date().toISOString() }),
    __metadata("design:type", String)
], IncidentalLog.prototype, "incurredAt", void 0);
IncidentalLog = __decorate([
    Schema({ collection: 'operations_incidental_logs', timestamps: true })
], IncidentalLog);
export { IncidentalLog };
export const IncidentalLogSchema = SchemaFactory.createForClass(IncidentalLog);
//# sourceMappingURL=incidental-log.schema.js.map