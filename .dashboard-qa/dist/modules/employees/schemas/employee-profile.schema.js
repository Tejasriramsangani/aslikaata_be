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
export var EmployeeStatus;
(function (EmployeeStatus) {
    EmployeeStatus["ONBOARDING"] = "ONBOARDING";
    EmployeeStatus["PENDING_REVIEW"] = "PENDING_REVIEW";
    EmployeeStatus["APPROVED"] = "APPROVED";
    EmployeeStatus["SUSPENDED"] = "SUSPENDED";
    EmployeeStatus["REJECTED"] = "REJECTED";
})(EmployeeStatus || (EmployeeStatus = {}));
let EmployeeProfile = class EmployeeProfile {
    divisionId;
    userId;
    employeeCode;
    fullName;
    dateOfBirth;
    gender;
    status;
    onDuty;
    dutyChangedAt;
    vehicleType;
    vehicleNumber;
    approvedAt;
    approvedBy;
    suspendedReason;
    activeDeviceId;
    address;
    pickerRequestId;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "divisionId", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true }),
    __metadata("design:type", String)
], EmployeeProfile.prototype, "userId", void 0);
__decorate([
    Prop({ required: true, unique: true, index: true }),
    __metadata("design:type", String)
], EmployeeProfile.prototype, "employeeCode", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], EmployeeProfile.prototype, "fullName", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "dateOfBirth", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "gender", void 0);
__decorate([
    Prop({ type: String, required: true, enum: EmployeeStatus, default: EmployeeStatus.ONBOARDING, index: true }),
    __metadata("design:type", String)
], EmployeeProfile.prototype, "status", void 0);
__decorate([
    Prop({ type: Boolean, default: false }),
    __metadata("design:type", Boolean)
], EmployeeProfile.prototype, "onDuty", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "dutyChangedAt", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "vehicleType", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "vehicleNumber", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "approvedAt", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "approvedBy", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "suspendedReason", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "activeDeviceId", void 0);
__decorate([
    Prop({ type: Object, default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "address", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PickerRequest', default: null }),
    __metadata("design:type", Object)
], EmployeeProfile.prototype, "pickerRequestId", void 0);
EmployeeProfile = __decorate([
    Schema({ collection: 'employeeprofiles', timestamps: true })
], EmployeeProfile);
export { EmployeeProfile };
export const EmployeeProfileSchema = SchemaFactory.createForClass(EmployeeProfile);
//# sourceMappingURL=employee-profile.schema.js.map