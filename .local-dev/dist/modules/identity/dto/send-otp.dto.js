var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, Matches } from 'class-validator';
import { OtpPurpose } from '../schemas/otp-challenge.schema.js';
import { UserRole } from '../../../common/decorators/roles.decorator.js';
export class SendOtpDto {
    mobile;
    purpose;
    pickupId;
    loginRole;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    Matches(/^[6-9]\d{9}$/, {
        message: 'Mobile number must be a valid 10-digit Indian phone number',
    }),
    __metadata("design:type", String)
], SendOtpDto.prototype, "mobile", void 0);
__decorate([
    IsNotEmpty(),
    IsEnum(OtpPurpose),
    __metadata("design:type", String)
], SendOtpDto.prototype, "purpose", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], SendOtpDto.prototype, "pickupId", void 0);
__decorate([
    IsOptional(),
    IsIn([UserRole.EMPLOYEE]),
    __metadata("design:type", String)
], SendOtpDto.prototype, "loginRole", void 0);
//# sourceMappingURL=send-otp.dto.js.map