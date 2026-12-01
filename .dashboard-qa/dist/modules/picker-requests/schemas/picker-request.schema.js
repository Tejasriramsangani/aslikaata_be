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
export var PickerRequestStatus;
(function (PickerRequestStatus) {
    PickerRequestStatus["PENDING"] = "PENDING";
    PickerRequestStatus["APPROVED"] = "APPROVED";
    PickerRequestStatus["REJECTED"] = "REJECTED";
})(PickerRequestStatus || (PickerRequestStatus = {}));
export var PickerWorkType;
(function (PickerWorkType) {
    PickerWorkType["FIELD_COLLECTOR"] = "FIELD_COLLECTOR";
    PickerWorkType["DRIVER"] = "DRIVER";
})(PickerWorkType || (PickerWorkType = {}));
export var PickerVehicleType;
(function (PickerVehicleType) {
    PickerVehicleType["NONE"] = "NONE";
    PickerVehicleType["BICYCLE"] = "BICYCLE";
    PickerVehicleType["BIKE"] = "BIKE";
    PickerVehicleType["E_RICKSHAW"] = "E_RICKSHAW";
    PickerVehicleType["AUTO"] = "AUTO";
    PickerVehicleType["MINI_TRUCK"] = "MINI_TRUCK";
})(PickerVehicleType || (PickerVehicleType = {}));
export var PickerAvailability;
(function (PickerAvailability) {
    PickerAvailability["FULL_TIME"] = "FULL_TIME";
    PickerAvailability["PART_TIME"] = "PART_TIME";
    PickerAvailability["WEEKENDS"] = "WEEKENDS";
})(PickerAvailability || (PickerAvailability = {}));
export const VEHICLE_LABELS = {
    [PickerVehicleType.NONE]: 'No vehicle',
    [PickerVehicleType.BICYCLE]: 'Bicycle',
    [PickerVehicleType.BIKE]: 'Motorbike / Scooter',
    [PickerVehicleType.E_RICKSHAW]: 'E-Rickshaw / Electric 3-Wheeler',
    [PickerVehicleType.AUTO]: 'Auto / Tata Ace',
    [PickerVehicleType.MINI_TRUCK]: 'Mini Truck',
};
let PickerRequest = class PickerRequest {
    requestCode;
    fullName;
    mobile;
    alternateMobile;
    email;
    address;
    workType;
    vehicleType;
    vehicleNumber;
    experienceYears;
    availability;
    about;
    status;
    reviewedBy;
    reviewedByName;
    reviewedAt;
    rejectionReason;
    userId;
    employeeProfileId;
    employeeCode;
};
__decorate([
    Prop({ required: true, unique: true, index: true }),
    __metadata("design:type", String)
], PickerRequest.prototype, "requestCode", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], PickerRequest.prototype, "fullName", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], PickerRequest.prototype, "mobile", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "alternateMobile", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "email", void 0);
__decorate([
    Prop({
        type: {
            line1: { type: String, required: true },
            area: { type: String, required: true },
            landmark: { type: String, default: null },
            city: { type: String, required: true },
            district: { type: String, default: null },
            state: { type: String, default: 'Andhra Pradesh' },
            pincode: { type: String, required: true },
        },
        required: true,
        _id: false,
    }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "address", void 0);
__decorate([
    Prop({ type: String, enum: PickerWorkType, required: true }),
    __metadata("design:type", String)
], PickerRequest.prototype, "workType", void 0);
__decorate([
    Prop({ type: String, enum: PickerVehicleType, default: PickerVehicleType.NONE }),
    __metadata("design:type", String)
], PickerRequest.prototype, "vehicleType", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "vehicleNumber", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], PickerRequest.prototype, "experienceYears", void 0);
__decorate([
    Prop({ type: String, enum: PickerAvailability, default: PickerAvailability.FULL_TIME }),
    __metadata("design:type", String)
], PickerRequest.prototype, "availability", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "about", void 0);
__decorate([
    Prop({
        type: String,
        enum: PickerRequestStatus,
        default: PickerRequestStatus.PENDING,
        index: true,
    }),
    __metadata("design:type", String)
], PickerRequest.prototype, "status", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "reviewedBy", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "reviewedByName", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "reviewedAt", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "rejectionReason", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "userId", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "employeeProfileId", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickerRequest.prototype, "employeeCode", void 0);
PickerRequest = __decorate([
    Schema({ collection: 'pickerrequests', timestamps: true })
], PickerRequest);
export { PickerRequest };
export const PickerRequestSchema = SchemaFactory.createForClass(PickerRequest);
PickerRequestSchema.index({ mobile: 1 }, { unique: true, partialFilterExpression: { status: PickerRequestStatus.PENDING } });
PickerRequestSchema.index({ status: 1, createdAt: -1 });
//# sourceMappingURL=picker-request.schema.js.map