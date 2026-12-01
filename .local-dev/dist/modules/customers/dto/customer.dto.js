var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, } from 'class-validator';
export class UpdateCustomerProfileDto {
    fullName;
    email;
    dateOfBirth;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], UpdateCustomerProfileDto.prototype, "fullName", void 0);
__decorate([
    IsOptional(),
    IsEmail(),
    __metadata("design:type", String)
], UpdateCustomerProfileDto.prototype, "email", void 0);
__decorate([
    IsOptional(),
    IsDateString(),
    __metadata("design:type", String)
], UpdateCustomerProfileDto.prototype, "dateOfBirth", void 0);
export class AddressDetailsDto {
    line1;
    line2;
    city;
    state;
    pincode;
    coordinates;
    label;
    labelName;
    landmark;
    houseNumber;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], AddressDetailsDto.prototype, "line1", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], AddressDetailsDto.prototype, "line2", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], AddressDetailsDto.prototype, "city", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], AddressDetailsDto.prototype, "state", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    Length(6, 6),
    Matches(/^\d{6}$/, { message: 'Pincode must be 6 digits' }),
    __metadata("design:type", String)
], AddressDetailsDto.prototype, "pincode", void 0);
__decorate([
    IsNotEmpty(),
    IsArray(),
    IsNumber({}, { each: true }),
    __metadata("design:type", Array)
], AddressDetailsDto.prototype, "coordinates", void 0);
__decorate([
    IsOptional(),
    IsIn(['HOME', 'WORK', 'OTHER']),
    __metadata("design:type", String)
], AddressDetailsDto.prototype, "label", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(30),
    __metadata("design:type", String)
], AddressDetailsDto.prototype, "labelName", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(120),
    __metadata("design:type", String)
], AddressDetailsDto.prototype, "landmark", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(60),
    __metadata("design:type", String)
], AddressDetailsDto.prototype, "houseNumber", void 0);
export class CreateAddressDto extends AddressDetailsDto {
    isDefault;
}
__decorate([
    IsOptional(),
    IsBoolean(),
    __metadata("design:type", Boolean)
], CreateAddressDto.prototype, "isDefault", void 0);
export class UpdateAddressDto extends AddressDetailsDto {
}
export class SaveLocationDto {
    latitude;
    longitude;
    areaName;
    city;
    state;
    pincode;
    formattedAddress;
    houseNumber;
    landmark;
}
__decorate([
    IsNumber(),
    Min(-90),
    Max(90),
    __metadata("design:type", Number)
], SaveLocationDto.prototype, "latitude", void 0);
__decorate([
    IsNumber(),
    Min(-180),
    Max(180),
    __metadata("design:type", Number)
], SaveLocationDto.prototype, "longitude", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(120),
    __metadata("design:type", String)
], SaveLocationDto.prototype, "areaName", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(120),
    __metadata("design:type", String)
], SaveLocationDto.prototype, "city", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(120),
    __metadata("design:type", String)
], SaveLocationDto.prototype, "state", void 0);
__decorate([
    IsOptional(),
    IsString(),
    Matches(/^(\d{6})?$/, { message: 'Pincode must be 6 digits' }),
    __metadata("design:type", String)
], SaveLocationDto.prototype, "pincode", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(300),
    __metadata("design:type", String)
], SaveLocationDto.prototype, "formattedAddress", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(60),
    __metadata("design:type", String)
], SaveLocationDto.prototype, "houseNumber", void 0);
__decorate([
    IsOptional(),
    IsString(),
    MaxLength(120),
    __metadata("design:type", String)
], SaveLocationDto.prototype, "landmark", void 0);
//# sourceMappingURL=customer.dto.js.map