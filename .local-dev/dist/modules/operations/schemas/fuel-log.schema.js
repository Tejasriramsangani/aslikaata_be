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
let FuelLog = class FuelLog {
    vehicleReg;
    driverName;
    fuelType;
    quantity;
    ratePerUnit;
    totalCostRupees;
    odometerReading;
    kmSinceLastRefuel;
    calculatedMileage;
    stationName;
    incurredAt;
};
__decorate([
    Prop({ required: true, uppercase: true, trim: true, index: true }),
    __metadata("design:type", String)
], FuelLog.prototype, "vehicleReg", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], FuelLog.prototype, "driverName", void 0);
__decorate([
    Prop({ required: true, enum: ['DIESEL', 'CNG', 'ELECTRICITY'], default: 'DIESEL' }),
    __metadata("design:type", String)
], FuelLog.prototype, "fuelType", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], FuelLog.prototype, "quantity", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], FuelLog.prototype, "ratePerUnit", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], FuelLog.prototype, "totalCostRupees", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], FuelLog.prototype, "odometerReading", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], FuelLog.prototype, "kmSinceLastRefuel", void 0);
__decorate([
    Prop({ default: '12.0 km/L' }),
    __metadata("design:type", String)
], FuelLog.prototype, "calculatedMileage", void 0);
__decorate([
    Prop({ default: 'Local Station' }),
    __metadata("design:type", String)
], FuelLog.prototype, "stationName", void 0);
__decorate([
    Prop({ default: () => new Date().toISOString() }),
    __metadata("design:type", String)
], FuelLog.prototype, "incurredAt", void 0);
FuelLog = __decorate([
    Schema({ collection: 'operations_fuel_logs', timestamps: true })
], FuelLog);
export { FuelLog };
export const FuelLogSchema = SchemaFactory.createForClass(FuelLog);
FuelLogSchema.index({ vehicleReg: 1, createdAt: -1 });
//# sourceMappingURL=fuel-log.schema.js.map