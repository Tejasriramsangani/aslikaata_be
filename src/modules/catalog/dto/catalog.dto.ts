import {
  IsBoolean,
  IsArray,
  IsInt,
  IsIn,
  IsISO8601,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ArrayMinSize,
  ArrayMaxSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CatalogImageTargetDto {
  @IsIn(['CATEGORY', 'MATERIAL'])
  targetType: 'CATEGORY' | 'MATERIAL';

  @IsMongoId()
  targetId: string;

  @IsISO8601()
  expectedUpdatedAt: string;
}

export class CommitCatalogImageDto extends CatalogImageTargetDto {
  @IsString() @IsNotEmpty() publicId: string;
  @IsInt() @Min(1) version: number;
  @IsString() @IsNotEmpty() signature: string;
  @IsString() @IsNotEmpty() secureUrl: string;
  @IsString() @IsNotEmpty() resourceType: string;
  @IsString() @IsNotEmpty() format: string;
  @IsInt() @Min(1) bytes: number;
  @IsInt() @Min(1) width: number;
  @IsInt() @Min(1) height: number;
}

export class CreateCategoryDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  name: string;

  @IsNotEmpty()
  @IsString()
  @Matches(/^[A-Za-z][A-Za-z0-9_]{1,39}$/, { message: 'Code must contain only letters, numbers and underscores' })
  code: string;

  @IsOptional() @IsString() @MaxLength(500) description?: string;

  @IsOptional()
  @IsString()
  emoji?: string;

  @IsOptional()
  @IsInt()
  displayOrder?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateCategoryDto {
  @IsNotEmpty()
  @IsISO8601()
  expectedUpdatedAt: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  emoji?: string;

  @IsOptional()
  @IsInt()
  displayOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsBoolean() archived?: boolean;
}

export class UpdateProductDto {
  @IsNotEmpty()
  @IsISO8601()
  expectedUpdatedAt: string;

  @IsOptional() @IsMongoId() categoryId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  emoji?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsBoolean() archived?: boolean;
  @IsOptional() @IsInt() displayOrder?: number;

  // Pricing changes are accepted only as a complete new immutable rate revision.
  @IsOptional() @IsIn(['FIXED_PER_KG', 'FIXED_PER_PIECE', 'RANGE_PER_PIECE'])
  pricingModel?: 'FIXED_PER_KG' | 'FIXED_PER_PIECE' | 'RANGE_PER_PIECE';
  @IsOptional() @IsMongoId() expectedRateId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) ratePerKg?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) ratePerPiece?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) minimumPerPiece?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) maximumPerPiece?: number;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(300) pricingChangeReason?: string;
}

export class CreateProductDto {
  @IsNotEmpty()
  @IsString()
  @IsMongoId()
  categoryId: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  name: string;

  @IsNotEmpty()
  @IsString()
  @Matches(/^[A-Za-z][A-Za-z0-9_]{1,39}$/, { message: 'Code must contain only letters, numbers and underscores' })
  code: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional() @IsInt() displayOrder?: number;

  @IsOptional() @IsIn(['FIXED_PER_KG', 'FIXED_PER_PIECE', 'RANGE_PER_PIECE'])
  pricingModel?: 'FIXED_PER_KG' | 'FIXED_PER_PIECE' | 'RANGE_PER_PIECE';
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class PublishProductRateDto {
  @IsMongoId() productId: string;
  @IsOptional() @IsMongoId() expectedRateId?: string;
  @IsIn(['FIXED_PER_KG', 'FIXED_PER_PIECE', 'RANGE_PER_PIECE'])
  pricingModel: 'FIXED_PER_KG' | 'FIXED_PER_PIECE' | 'RANGE_PER_PIECE';
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) ratePerKg?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) indicativeMinPerKgPaise?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) indicativeMaxPerKgPaise?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) ratePerPiece?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) minimumPerPiece?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000_000) maximumPerPiece?: number;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(300) reason?: string;
}

export class BulkPublishProductRatesDto {
  @IsString() @IsNotEmpty() @MaxLength(300) reason: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => PublishProductRateDto)
  updates: PublishProductRateDto[];
}

export class SetProductRateDto {
  @IsNotEmpty()
  @IsString()
  @IsMongoId()
  productId: string;

  @IsOptional()
  @IsMongoId()
  expectedRateId?: string;

  @IsOptional()
  @IsIn(['KG'])
  pricingUnit?: 'KG';

  /**
   * Rate per kilogram in integer paise (e.g., 2550 paise for Rs 25.50/kg).
   */
  @IsNotEmpty()
  @IsInt()
  @Min(1, { message: 'Rate must be a positive integer in paise' })
  @Max(100_000_000, { message: 'Rate exceeds the supported maximum' })
  ratePerKg: number;

  @IsOptional()
  @IsNumber()
  marketBenchmarkRate?: number;

  @IsOptional()
  @IsNumber()
  marginDelta?: number;

  @IsOptional()
  @IsString()
  marginType?: string;
}


export class CreateTimeSlotDto {
  @IsNotEmpty()
  @IsString()
  startTime: string;

  @IsNotEmpty()
  @IsString()
  endTime: string;

  @IsNotEmpty()
  @IsString()
  displayLabel: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxPickups?: number;

  @IsOptional()
  @IsInt()
  displayOrder?: number;
}

export class CreateWeightRangeDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsNotEmpty()
  @IsString()
  displayLabel: string;

  @IsNotEmpty()
  @IsInt()
  @Min(0)
  minGrams: number;

  @IsNotEmpty()
  @IsInt()
  @Min(1)
  maxGrams: number;

  @IsOptional()
  @IsBoolean()
  isOpenEnded?: boolean;

  @IsOptional()
  @IsInt()
  displayOrder?: number;
}

export class UpdateWeightRangeDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  displayLabel?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  minGrams?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxGrams?: number;

  @IsOptional()
  @IsBoolean()
  isOpenEnded?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedRevision?: number;

  @IsOptional()
  @IsInt()
  displayOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;
}
