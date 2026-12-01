export declare class CatalogImageTargetDto {
    targetType: 'CATEGORY' | 'MATERIAL';
    targetId: string;
    expectedUpdatedAt: string;
}
export declare class CommitCatalogImageDto extends CatalogImageTargetDto {
    publicId: string;
    version: number;
    signature: string;
    secureUrl: string;
    resourceType: string;
    format: string;
    bytes: number;
    width: number;
    height: number;
}
export declare class CreateCategoryDto {
    name: string;
    code: string;
    emoji?: string;
    displayOrder?: number;
}
export declare class UpdateCategoryDto {
    expectedUpdatedAt: string;
    name?: string;
    emoji?: string;
    displayOrder?: number;
    isActive?: boolean;
}
export declare class UpdateProductDto {
    expectedUpdatedAt: string;
    name?: string;
    description?: string;
    emoji?: string;
    isActive?: boolean;
}
export declare class CreateProductDto {
    categoryId: string;
    name: string;
    code: string;
    description?: string;
}
export declare class SetProductRateDto {
    productId: string;
    expectedRateId?: string;
    pricingUnit?: 'KG';
    ratePerKg: number;
    marketBenchmarkRate?: number;
    marginDelta?: number;
    marginType?: string;
}
export declare class CreateTimeSlotDto {
    startTime: string;
    endTime: string;
    displayLabel: string;
    maxPickups?: number;
    displayOrder?: number;
}
export declare class CreateWeightRangeDto {
    name: string;
    displayLabel: string;
    minGrams: number;
    maxGrams: number;
    displayOrder?: number;
}
export declare class UpdateWeightRangeDto {
    name?: string;
    displayLabel?: string;
    minGrams?: number;
    maxGrams?: number;
    displayOrder?: number;
    isActive?: boolean;
}
