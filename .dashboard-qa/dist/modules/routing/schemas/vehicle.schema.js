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
export var VehicleStatus;
(function (VehicleStatus) {
    VehicleStatus["ACTIVE"] = "ACTIVE";
    VehicleStatus["MAINTENANCE"] = "MAINTENANCE";
    VehicleStatus["RETIRED"] = "RETIRED";
})(VehicleStatus || (VehicleStatus = {}));
let Vehicle = class Vehicle {
    divisionId;
    registrationNumber;
    name;
    vehicleType;
    capacityKg;
    maxStops;
    status;
    ownership;
    ownershipDetails;
    compliance;
    currentOdometer;
    assignedDivision;
    defaultDriver;
    defaultEmployeeId;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true }),
    __metadata("design:type", Object)
], Vehicle.prototype, "divisionId", void 0);
__decorate([
    Prop({ required: true, unique: true, uppercase: true, trim: true, index: true }),
    __metadata("design:type", String)
], Vehicle.prototype, "registrationNumber", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], Vehicle.prototype, "name", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], Vehicle.prototype, "vehicleType", void 0);
__decorate([
    Prop({ required: true, min: 50, default: 500 }),
    __metadata("design:type", Number)
], Vehicle.prototype, "capacityKg", void 0);
__decorate([
    Prop({ required: true, min: 1, default: 20 }),
    __metadata("design:type", Number)
], Vehicle.prototype, "maxStops", void 0);
__decorate([
    Prop({ type: String, enum: VehicleStatus, default: VehicleStatus.ACTIVE, index: true }),
    __metadata("design:type", String)
], Vehicle.prototype, "status", void 0);
__decorate([
    Prop({ type: String, default: 'OWNED' }),
    __metadata("design:type", String)
], Vehicle.prototype, "ownership", void 0);
__decorate([
    Prop({ type: Object, default: {} }),
    __metadata("design:type", Object)
], Vehicle.prototype, "ownershipDetails", void 0);
__decorate([
    Prop({ type: Object, default: {} }),
    __metadata("design:type", Object)
], Vehicle.prototype, "compliance", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], Vehicle.prototype, "currentOdometer", void 0);
__decorate([
    Prop({ type: String, default: 'Vijayawada Central' }),
    __metadata("design:type", String)
], Vehicle.prototype, "assignedDivision", void 0);
__decorate([
    Prop({ type: Object, default: {} }),
    __metadata("design:type", Object)
], Vehicle.prototype, "defaultDriver", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', default: null }),
    __metadata("design:type", Object)
], Vehicle.prototype, "defaultEmployeeId", void 0);
Vehicle = __decorate([
    Schema({ collection: 'vehicles', timestamps: true })
], Vehicle);
export { Vehicle };
export const VehicleSchema = SchemaFactory.createForClass(Vehicle);
VehicleSchema.index({ defaultEmployeeId: 1 });
//# sourceMappingURL=vehicle.schema.js.map