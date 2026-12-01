var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Type } from 'class-transformer';
import { IsEmail, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, MinLength, ValidateNested, } from 'class-validator';
import { PickerAvailability, PickerRequestStatus, PickerVehicleType, PickerWorkType, } from '../schemas/picker-request.schema.js';
const MOBILE = /^[6-9]\d{9}$/;
export class PickerAddressDto {
    line1;
    area;
    landmark;
    city;
    district;
    state;
    pincode;
}
__decorate([
    IsString(),
    Length(5, 200, { message: 'House / street address must be 5-200 characters' }),
    __metadata("design:type", String)
], PickerAddressDto.prototype, "line1", void 0);
__decorate([
    IsString(),
    Length(2, 100, { message: 'Area / locality is required' }),
    __metadata("design:type", String)
], PickerAddressDto.prototype, "area", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(120),
    __metadata("design:type", String)
], PickerAddressDto.prototype, "landmark", void 0);
__decorate([
    IsString(),
    Length(2, 80, { message: 'City is required' }),
    __metadata("design:type", String)
], PickerAddressDto.prototype, "city", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(80),
    __metadata("design:type", String)
], PickerAddressDto.prototype, "district", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(60),
    __metadata("design:type", String)
], PickerAddressDto.prototype, "state", void 0);
__decorate([
    Matches(/^\d{6}$/, { message: 'Pincode must be 6 digits' }),
    __metadata("design:type", String)
], PickerAddressDto.prototype, "pincode", void 0);
export class CreatePickerRequestDto {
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
}
__decorate([
    IsString(),
    Length(2, 80, { message: 'Full name must be 2-80 characters' }),
    __metadata("design:type", String)
], CreatePickerRequestDto.prototype, "fullName", void 0);
__decorate([
    Matches(MOBILE, { message: 'Mobile number must be a valid 10-digit Indian number' }),
    __metadata("design:type", String)
], CreatePickerRequestDto.prototype, "mobile", void 0);
__decorate([
    IsOptional(),
    Matches(MOBILE, { message: 'Alternate mobile must be a valid 10-digit Indian number' }),
    __metadata("design:type", String)
], CreatePickerRequestDto.prototype, "alternateMobile", void 0);
__decorate([
    IsOptional(),
    IsEmail({}, { message: 'Enter a valid email address' }),
    __metadata("design:type", String)
], CreatePickerRequestDto.prototype, "email", void 0);
__decorate([
    ValidateNested(),
    Type(() => PickerAddressDto),
    __metadata("design:type", PickerAddressDto)
], CreatePickerRequestDto.prototype, "address", void 0);
__decorate([
    IsEnum(PickerWorkType),
    __metadata("design:type", String)
], CreatePickerRequestDto.prototype, "workType", void 0);
__decorate([
    IsEnum(PickerVehicleType),
    __metadata("design:type", String)
], CreatePickerRequestDto.prototype, "vehicleType", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(20),
    __metadata("design:type", String)
], CreatePickerRequestDto.prototype, "vehicleNumber", void 0);
__decorate([
    IsOptional(),
    IsInt(),
    Min(0),
    Max(50),
    __metadata("design:type", Number)
], CreatePickerRequestDto.prototype, "experienceYears", void 0);
__decorate([
    IsEnum(PickerAvailability),
    __metadata("design:type", String)
], CreatePickerRequestDto.prototype, "availability", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(300),
    __metadata("design:type", String)
], CreatePickerRequestDto.prototype, "about", void 0);
export class RejectPickerRequestDto {
    reason;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    MinLength(3, { message: 'Please give a short reason (min 3 characters)' }),
    MaxLength(300),
    __metadata("design:type", String)
], RejectPickerRequestDto.prototype, "reason", void 0);
export class ListPickerRequestsQuery {
    status;
    search;
}
__decorate([
    IsOptional(),
    IsEnum(PickerRequestStatus),
    __metadata("design:type", String)
], ListPickerRequestsQuery.prototype, "status", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(60),
    __metadata("design:type", String)
], ListPickerRequestsQuery.prototype, "search", void 0);
//# sourceMappingURL=picker-request.dto.js.map