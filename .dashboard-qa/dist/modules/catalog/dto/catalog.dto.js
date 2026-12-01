var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsBoolean, IsInt, IsIn, IsISO8601, IsMongoId, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, } from 'class-validator';
export class CatalogImageTargetDto {
    targetType;
    targetId;
    expectedUpdatedAt;
}
__decorate([
    IsIn(['CATEGORY', 'MATERIAL']),
    __metadata("design:type", String)
], CatalogImageTargetDto.prototype, "targetType", void 0);
__decorate([
    IsMongoId(),
    __metadata("design:type", String)
], CatalogImageTargetDto.prototype, "targetId", void 0);
__decorate([
    IsISO8601(),
    __metadata("design:type", String)
], CatalogImageTargetDto.prototype, "expectedUpdatedAt", void 0);
export class CommitCatalogImageDto extends CatalogImageTargetDto {
    publicId;
    version;
    signature;
    secureUrl;
    resourceType;
    format;
    bytes;
    width;
    height;
}
__decorate([
    IsString(),
    IsNotEmpty(),
    __metadata("design:type", String)
], CommitCatalogImageDto.prototype, "publicId", void 0);
__decorate([
    IsInt(),
    Min(1),
    __metadata("design:type", Number)
], CommitCatalogImageDto.prototype, "version", void 0);
__decorate([
    IsString(),
    IsNotEmpty(),
    __metadata("design:type", String)
], CommitCatalogImageDto.prototype, "signature", void 0);
__decorate([
    IsString(),
    IsNotEmpty(),
    __metadata("design:type", String)
], CommitCatalogImageDto.prototype, "secureUrl", void 0);
__decorate([
    IsString(),
    IsNotEmpty(),
    __metadata("design:type", String)
], CommitCatalogImageDto.prototype, "resourceType", void 0);
__decorate([
    IsString(),
    IsNotEmpty(),
    __metadata("design:type", String)
], CommitCatalogImageDto.prototype, "format", void 0);
__decorate([
    IsInt(),
    Min(1),
    __metadata("design:type", Number)
], CommitCatalogImageDto.prototype, "bytes", void 0);
__decorate([
    IsInt(),
    Min(1),
    __metadata("design:type", Number)
], CommitCatalogImageDto.prototype, "width", void 0);
__decorate([
    IsInt(),
    Min(1),
    __metadata("design:type", Number)
], CommitCatalogImageDto.prototype, "height", void 0);
export class CreateCategoryDto {
    name;
    code;
    emoji;
    displayOrder;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    MaxLength(80),
    __metadata("design:type", String)
], CreateCategoryDto.prototype, "name", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    Matches(/^[A-Za-z][A-Za-z0-9_]{1,39}$/, { message: 'Code must contain only letters, numbers and underscores' }),
    __metadata("design:type", String)
], CreateCategoryDto.prototype, "code", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], CreateCategoryDto.prototype, "emoji", void 0);
__decorate([
    IsOptional(),
    IsInt(),
    __metadata("design:type", Number)
], CreateCategoryDto.prototype, "displayOrder", void 0);
export class UpdateCategoryDto {
    expectedUpdatedAt;
    name;
    emoji;
    displayOrder;
    isActive;
}
__decorate([
    IsNotEmpty(),
    IsISO8601(),
    __metadata("design:type", String)
], UpdateCategoryDto.prototype, "expectedUpdatedAt", void 0);
__decorate([
    IsOptional(),
    IsString(),
    IsNotEmpty(),
    MaxLength(80),
    __metadata("design:type", String)
], UpdateCategoryDto.prototype, "name", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], UpdateCategoryDto.prototype, "emoji", void 0);
__decorate([
    IsOptional(),
    IsInt(),
    __metadata("design:type", Number)
], UpdateCategoryDto.prototype, "displayOrder", void 0);
__decorate([
    IsOptional(),
    IsBoolean(),
    __metadata("design:type", Boolean)
], UpdateCategoryDto.prototype, "isActive", void 0);
export class UpdateProductDto {
    expectedUpdatedAt;
    name;
    description;
    emoji;
    isActive;
}
__decorate([
    IsNotEmpty(),
    IsISO8601(),
    __metadata("design:type", String)
], UpdateProductDto.prototype, "expectedUpdatedAt", void 0);
__decorate([
    IsOptional(),
    IsString(),
    IsNotEmpty(),
    MaxLength(80),
    __metadata("design:type", String)
], UpdateProductDto.prototype, "name", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], UpdateProductDto.prototype, "description", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], UpdateProductDto.prototype, "emoji", void 0);
__decorate([
    IsOptional(),
    IsBoolean(),
    __metadata("design:type", Boolean)
], UpdateProductDto.prototype, "isActive", void 0);
export class CreateProductDto {
    categoryId;
    name;
    code;
    description;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    IsMongoId(),
    __metadata("design:type", String)
], CreateProductDto.prototype, "categoryId", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    MaxLength(80),
    __metadata("design:type", String)
], CreateProductDto.prototype, "name", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    Matches(/^[A-Za-z][A-Za-z0-9_]{1,39}$/, { message: 'Code must contain only letters, numbers and underscores' }),
    __metadata("design:type", String)
], CreateProductDto.prototype, "code", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], CreateProductDto.prototype, "description", void 0);
export class SetProductRateDto {
    productId;
    expectedRateId;
    pricingUnit;
    ratePerKg;
    marketBenchmarkRate;
    marginDelta;
    marginType;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    IsMongoId(),
    __metadata("design:type", String)
], SetProductRateDto.prototype, "productId", void 0);
__decorate([
    IsOptional(),
    IsMongoId(),
    __metadata("design:type", String)
], SetProductRateDto.prototype, "expectedRateId", void 0);
__decorate([
    IsOptional(),
    IsIn(['KG']),
    __metadata("design:type", String)
], SetProductRateDto.prototype, "pricingUnit", void 0);
__decorate([
    IsNotEmpty(),
    IsInt(),
    Min(1, { message: 'Rate must be a positive integer in paise' }),
    Max(100_000_000, { message: 'Rate exceeds the supported maximum' }),
    __metadata("design:type", Number)
], SetProductRateDto.prototype, "ratePerKg", void 0);
__decorate([
    IsOptional(),
    IsNumber(),
    __metadata("design:type", Number)
], SetProductRateDto.prototype, "marketBenchmarkRate", void 0);
__decorate([
    IsOptional(),
    IsNumber(),
    __metadata("design:type", Number)
], SetProductRateDto.prototype, "marginDelta", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], SetProductRateDto.prototype, "marginType", void 0);
export class CreateTimeSlotDto {
    startTime;
    endTime;
    displayLabel;
    maxPickups;
    displayOrder;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], CreateTimeSlotDto.prototype, "startTime", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], CreateTimeSlotDto.prototype, "endTime", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], CreateTimeSlotDto.prototype, "displayLabel", void 0);
__decorate([
    IsOptional(),
    IsInt(),
    Min(1),
    __metadata("design:type", Number)
], CreateTimeSlotDto.prototype, "maxPickups", void 0);
__decorate([
    IsOptional(),
    IsInt(),
    __metadata("design:type", Number)
], CreateTimeSlotDto.prototype, "displayOrder", void 0);
export class CreateWeightRangeDto {
    name;
    displayLabel;
    minGrams;
    maxGrams;
    displayOrder;
}
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], CreateWeightRangeDto.prototype, "name", void 0);
__decorate([
    IsNotEmpty(),
    IsString(),
    __metadata("design:type", String)
], CreateWeightRangeDto.prototype, "displayLabel", void 0);
__decorate([
    IsNotEmpty(),
    IsInt(),
    Min(0),
    __metadata("design:type", Number)
], CreateWeightRangeDto.prototype, "minGrams", void 0);
__decorate([
    IsNotEmpty(),
    IsInt(),
    Min(1),
    __metadata("design:type", Number)
], CreateWeightRangeDto.prototype, "maxGrams", void 0);
__decorate([
    IsOptional(),
    IsInt(),
    __metadata("design:type", Number)
], CreateWeightRangeDto.prototype, "displayOrder", void 0);
export class UpdateWeightRangeDto {
    name;
    displayLabel;
    minGrams;
    maxGrams;
    displayOrder;
    isActive;
}
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], UpdateWeightRangeDto.prototype, "name", void 0);
__decorate([
    IsOptional(),
    IsString(),
    __metadata("design:type", String)
], UpdateWeightRangeDto.prototype, "displayLabel", void 0);
__decorate([
    IsOptional(),
    IsInt(),
    Min(0),
    __metadata("design:type", Number)
], UpdateWeightRangeDto.prototype, "minGrams", void 0);
__decorate([
    IsOptional(),
    IsInt(),
    Min(1),
    __metadata("design:type", Number)
], UpdateWeightRangeDto.prototype, "maxGrams", void 0);
__decorate([
    IsOptional(),
    IsInt(),
    __metadata("design:type", Number)
], UpdateWeightRangeDto.prototype, "displayOrder", void 0);
__decorate([
    IsOptional(),
    IsBoolean(),
    __metadata("design:type", Boolean)
], UpdateWeightRangeDto.prototype, "isActive", void 0);
//# sourceMappingURL=catalog.dto.js.map