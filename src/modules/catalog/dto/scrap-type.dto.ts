import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateScrapTypeDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  imageUrl?: string | null;

  @IsOptional()
  @IsEnum(['CUSTOM_UPLOAD', 'CATALOG_PRODUCT', 'CATALOG_CATEGORY', 'DEFAULT'])
  imageSource?: 'CUSTOM_UPLOAD' | 'CATALOG_PRODUCT' | 'CATALOG_CATEGORY' | 'DEFAULT';

  @IsOptional()
  @IsString()
  @MaxLength(16)
  fallbackEmoji?: string;

  @IsOptional()
  @IsEnum(['CATEGORIES', 'PRODUCTS', 'HYBRID', 'INDEPENDENT'])
  mappingMode?: 'CATEGORIES' | 'PRODUCTS' | 'HYBRID' | 'INDEPENDENT';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsMongoId({ each: true })
  mappedCategoryIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsMongoId({ each: true })
  mappedProductIds?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateScrapTypeDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  imageUrl?: string | null;

  @IsOptional()
  @IsEnum(['CUSTOM_UPLOAD', 'CATALOG_PRODUCT', 'CATALOG_CATEGORY', 'DEFAULT'])
  imageSource?: 'CUSTOM_UPLOAD' | 'CATALOG_PRODUCT' | 'CATALOG_CATEGORY' | 'DEFAULT';

  @IsOptional()
  @IsString()
  @MaxLength(16)
  fallbackEmoji?: string;

  @IsOptional()
  @IsEnum(['CATEGORIES', 'PRODUCTS', 'HYBRID', 'INDEPENDENT'])
  mappingMode?: 'CATEGORIES' | 'PRODUCTS' | 'HYBRID' | 'INDEPENDENT';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsMongoId({ each: true })
  mappedCategoryIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsMongoId({ each: true })
  mappedProductIds?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class UpdateScrapTypeStatusDto {
  @IsBoolean()
  isActive: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class ArchiveScrapTypeDto {
  @IsBoolean()
  archived: boolean;
}

export class ReorderScrapTypesDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsMongoId({ each: true })
  orderedIds: string[];
}
