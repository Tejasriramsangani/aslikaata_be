var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, Length, } from 'class-validator';
import { SettlementType } from '../schemas/settlement.schema.js';
export class RecordSettlementDto {
    type;
    idempotencyKey;
    upiReference;
    donationRecipientId;
    changeReason;
}
__decorate([
    IsNotEmpty(),
    IsEnum(SettlementType),
    __metadata("design:type", String)
], RecordSettlementDto.prototype, "type", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], RecordSettlementDto.prototype, "idempotencyKey", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], RecordSettlementDto.prototype, "upiReference", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], RecordSettlementDto.prototype, "donationRecipientId", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], RecordSettlementDto.prototype, "changeReason", void 0);
export class VerifyClosingOtpDto {
    code;
    paymentType;
    upiReference;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    Length(6, 6, { message: 'Closing OTP must be exactly 6 digits' }),
    __metadata("design:type", String)
], VerifyClosingOtpDto.prototype, "code", void 0);
__decorate([
    IsOptional(),
    IsIn([SettlementType.CASH, SettlementType.UPI]),
    __metadata("design:type", String)
], VerifyClosingOtpDto.prototype, "paymentType", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], VerifyClosingOtpDto.prototype, "upiReference", void 0);
export class CreateDonationRecipientDto {
    name;
    registrationNumber;
    causeDescription;
    accountDetails;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], CreateDonationRecipientDto.prototype, "name", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], CreateDonationRecipientDto.prototype, "registrationNumber", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], CreateDonationRecipientDto.prototype, "causeDescription", void 0);
__decorate([
    IsOptional(),
    __metadata("design:type", Object)
], CreateDonationRecipientDto.prototype, "accountDetails", void 0);
export class QuerySettlementsDto {
    dateFrom;
    dateTo;
    status;
    type;
    search;
    page;
    limit;
}
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], QuerySettlementsDto.prototype, "dateFrom", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], QuerySettlementsDto.prototype, "dateTo", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], QuerySettlementsDto.prototype, "status", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], QuerySettlementsDto.prototype, "type", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], QuerySettlementsDto.prototype, "search", void 0);
__decorate([
    IsOptional(),
    __metadata("design:type", Object)
], QuerySettlementsDto.prototype, "page", void 0);
__decorate([
    IsOptional(),
    __metadata("design:type", Object)
], QuerySettlementsDto.prototype, "limit", void 0);
//# sourceMappingURL=settlement.dto.js.map