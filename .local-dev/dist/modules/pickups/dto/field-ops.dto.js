var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsArray, IsInt, IsNotEmpty, IsOptional, IsString, Min, ValidateNested, ArrayMinSize, } from 'class-validator';
import { Type } from 'class-transformer';
export class VerifyQrDto {
    qrToken;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], VerifyQrDto.prototype, "qrToken", void 0);
export class ItemMeasurementInput {
    productId;
    grossWeightGrams;
    wastageGrams;
    wastageReason;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], ItemMeasurementInput.prototype, "productId", void 0);
__decorate([
    IsNotEmpty(),
    IsInt({ message: 'grossWeightGrams must be an integer' }),
    Min(1, { message: 'grossWeightGrams must be greater than 0' }),
    __metadata("design:type", Number)
], ItemMeasurementInput.prototype, "grossWeightGrams", void 0);
__decorate([
    IsNotEmpty(),
    IsInt({ message: 'wastageGrams must be an integer' }),
    Min(0, { message: 'wastageGrams cannot be negative' }),
    __metadata("design:type", Number)
], ItemMeasurementInput.prototype, "wastageGrams", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], ItemMeasurementInput.prototype, "wastageReason", void 0);
export class RecordItemsDto {
    items;
}
__decorate([
    IsNotEmpty(),
    IsArray(),
    ArrayMinSize(1, { message: 'At least one scrap item must be recorded' }),
    ValidateNested({ each: true }),
    Type(() => ItemMeasurementInput),
    __metadata("design:type", Array)
], RecordItemsDto.prototype, "items", void 0);
export class ApproveSummaryDto {
    summaryHash;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], ApproveSummaryDto.prototype, "summaryHash", void 0);
//# sourceMappingURL=field-ops.dto.js.map