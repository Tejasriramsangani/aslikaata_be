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
let MaintenanceLog = class MaintenanceLog {
    vehicleReg;
    maintenanceType;
    garageName;
    odometer;
    costRupees;
    description;
    downtimeHours;
    serviceDate;
    invoiceNumber;
};
__decorate([
    Prop({ required: true, uppercase: true, trim: true, index: true }),
    __metadata("design:type", String)
], MaintenanceLog.prototype, "vehicleReg", void 0);
__decorate([
    Prop({
        required: true,
        enum: ['ROUTINE_SERVICE', 'BREAKDOWN_REPAIR', 'TIRE_REPLACEMENT', 'BATTERY_HEALTH'],
        default: 'ROUTINE_SERVICE',
    }),
    __metadata("design:type", String)
], MaintenanceLog.prototype, "maintenanceType", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], MaintenanceLog.prototype, "garageName", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], MaintenanceLog.prototype, "odometer", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], MaintenanceLog.prototype, "costRupees", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], MaintenanceLog.prototype, "description", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], MaintenanceLog.prototype, "downtimeHours", void 0);
__decorate([
    Prop({ default: () => new Date().toISOString().split('T')[0] }),
    __metadata("design:type", String)
], MaintenanceLog.prototype, "serviceDate", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], MaintenanceLog.prototype, "invoiceNumber", void 0);
MaintenanceLog = __decorate([
    Schema({ collection: 'operations_maintenance_logs', timestamps: true })
], MaintenanceLog);
export { MaintenanceLog };
export const MaintenanceLogSchema = SchemaFactory.createForClass(MaintenanceLog);
MaintenanceLogSchema.index({ vehicleReg: 1, createdAt: -1 });
//# sourceMappingURL=maintenance-log.schema.js.map