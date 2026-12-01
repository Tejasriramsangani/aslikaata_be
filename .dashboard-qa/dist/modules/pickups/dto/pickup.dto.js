var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { ArrayMaxSize, IsIn, MaxLength, IsArray, IsEnum, IsNotEmpty, IsOptional, IsString, IsMongoId, Matches, } from 'class-validator';
import { SettlementPreference } from '../schemas/pickup-status.enum.js';
export class UnassignPickupDto {
    reason;
}
__decorate([
    IsString(),
    Matches(/\S/, { message: 'A reason is required' }),
    Matches(/^.{1,300}$/, { message: 'Reason must be at most 300 characters' }),
    __metadata("design:type", String)
], UnassignPickupDto.prototype, "reason", void 0);
export class ReassignPickupDto {
    employeeProfileId;
    vehicleType;
    vehicleNumber;
    reason;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], ReassignPickupDto.prototype, "employeeProfileId", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    Matches(/\S/, { message: 'Vehicle type is required' }),
    __metadata("design:type", String)
], ReassignPickupDto.prototype, "vehicleType", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    Matches(/\S/, { message: 'Vehicle number is required' }),
    __metadata("design:type", String)
], ReassignPickupDto.prototype, "vehicleNumber", void 0);
__decorate([
    IsString(),
    Matches(/\S/, { message: 'A reason is required' }),
    Matches(/^.{1,300}$/, { message: 'Reason must be at most 300 characters' }),
    __metadata("design:type", String)
], ReassignPickupDto.prototype, "reason", void 0);
export var PickupSize;
(function (PickupSize) {
    PickupSize["SMALL"] = "SMALL";
    PickupSize["LARGE"] = "LARGE";
})(PickupSize || (PickupSize = {}));
export class RequestPickupDto {
    pickupSize;
    addressId;
    scheduledDate;
    timeSlotId;
    estimatedWeightRangeId;
    categoryIds;
    productIds;
    settlementPreference;
    remarks;
    tools;
    photoUrls;
}
__decorate([
    IsOptional(),
    IsEnum(PickupSize),
    __metadata("design:type", String)
], RequestPickupDto.prototype, "pickupSize", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], RequestPickupDto.prototype, "addressId", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'scheduledDate must be in YYYY-MM-DD format' }),
    __metadata("design:type", String)
], RequestPickupDto.prototype, "scheduledDate", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], RequestPickupDto.prototype, "timeSlotId", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], RequestPickupDto.prototype, "estimatedWeightRangeId", void 0);
__decorate([
    IsNotEmpty(),
    IsArray(),
    IsString({ each: true }),
    __metadata("design:type", Array)
], RequestPickupDto.prototype, "categoryIds", void 0);
__decorate([
    IsOptional(),
    IsArray(),
    ArrayMaxSize(50),
    IsMongoId({ each: true }),
    __metadata("design:type", Array)
], RequestPickupDto.prototype, "productIds", void 0);
__decorate([
    IsNotEmpty(),
    IsEnum(SettlementPreference),
    __metadata("design:type", String)
], RequestPickupDto.prototype, "settlementPreference", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(300),
    __metadata("design:type", String)
], RequestPickupDto.prototype, "remarks", void 0);
__decorate([
    IsOptional(),
    IsArray(),
    IsString({ each: true }),
    IsIn(['Cutting Tools', 'Ladder', 'Rope / Ties', 'Trolley', 'Gloves'], { each: true }),
    ArrayMaxSize(5),
    __metadata("design:type", Array)
], RequestPickupDto.prototype, "tools", void 0);
__decorate([
    IsOptional(),
    IsArray(),
    ArrayMaxSize(3),
    IsString({ each: true }),
    __metadata("design:type", Array)
], RequestPickupDto.prototype, "photoUrls", void 0);
export class AdminRequestPickupDto extends RequestPickupDto {
    customerId;
}
__decorate([
    IsMongoId(),
    __metadata("design:type", String)
], AdminRequestPickupDto.prototype, "customerId", void 0);
export class UpdatePreparationDto {
    tools;
    remarks;
    photoUrls;
}
__decorate([
    IsOptional(),
    IsArray(),
    IsString({ each: true }),
    IsIn(['Cutting Tools', 'Ladder', 'Rope / Ties', 'Trolley', 'Gloves'], { each: true }),
    ArrayMaxSize(5),
    __metadata("design:type", Array)
], UpdatePreparationDto.prototype, "tools", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(300),
    __metadata("design:type", String)
], UpdatePreparationDto.prototype, "remarks", void 0);
__decorate([
    IsOptional(),
    IsArray(),
    IsString({ each: true }),
    __metadata("design:type", Array)
], UpdatePreparationDto.prototype, "photoUrls", void 0);
export class AssignPickupDto {
    employeeProfileId;
    vehicleType;
    vehicleNumber;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], AssignPickupDto.prototype, "employeeProfileId", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], AssignPickupDto.prototype, "vehicleType", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], AssignPickupDto.prototype, "vehicleNumber", void 0);
export class CancelPickupDto {
    reason;
    remarks;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], CancelPickupDto.prototype, "reason", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(300),
    __metadata("design:type", String)
], CancelPickupDto.prototype, "remarks", void 0);
export class FailPickupDto {
    reason;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], FailPickupDto.prototype, "reason", void 0);
export class ReschedulePickupDto {
    scheduledDate;
    timeSlotId;
    reason;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'scheduledDate must be in YYYY-MM-DD format' }),
    __metadata("design:type", String)
], ReschedulePickupDto.prototype, "scheduledDate", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], ReschedulePickupDto.prototype, "timeSlotId", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], ReschedulePickupDto.prototype, "reason", void 0);
export class UpdateCategoriesDto {
    categoryIds;
}
__decorate([
    IsNotEmpty(),
    IsArray(),
    IsString({ each: true }),
    __metadata("design:type", Array)
], UpdateCategoriesDto.prototype, "categoryIds", void 0);
//# sourceMappingURL=pickup.dto.js.map