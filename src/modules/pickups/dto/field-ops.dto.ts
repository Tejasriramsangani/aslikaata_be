import {
  IsArray,
  IsIn,
  ArrayMaxSize,
  IsInt,
  IsMongoId,
  Max,
  MaxLength,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  IsNumber,
  IsDateString,
  Min,
  ValidateNested,
  ArrayMinSize,
} from 'class-validator';
import { Type } from 'class-transformer';

export class VerifyQrDto {
  @IsNotEmpty()
  @IsString()
  qrToken: string;
}

export class ArrivalEvidenceDto {
  @IsOptional() @IsNumber() @Min(-90) @Max(90) latitude?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) longitude?: number;
  @IsOptional() @IsNumber() @Min(0) accuracyMeters?: number;
  @IsOptional() @IsDateString() capturedAt?: string;
}

export class ItemMeasurementInput {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  lineItemId: string;

  @IsOptional()
  @IsMongoId()
  productId?: string;

  /**
   * Gross scale weight in integer grams (e.g. 5200 for 5.2 kg).
   */
  @IsOptional()
  @IsInt({ message: 'grossWeightGrams must be an integer' })
  @Min(1, { message: 'grossWeightGrams must be greater than 0' })
  @Max(2_000_000_000, { message: 'grossWeightGrams exceeds the supported limit' })
  grossWeightGrams?: number;

  /**
   * Wastage deduction in integer grams (e.g. 200 for 0.2 kg).
   * Must be >= 0 and strictly < grossWeightGrams (enforced by service).
   */
  @IsOptional()
  @IsInt({ message: 'wastageGrams must be an integer' })
  @Min(0, { message: 'wastageGrams cannot be negative' })
  @Max(2_000_000_000, { message: 'wastageGrams exceeds the supported limit' })
  wastageGrams?: number;

  @IsOptional() @IsInt() @Min(1) @Max(100_000)
  pieceCount?: number;

  @IsOptional() @IsInt() @Min(1) @Max(100_000_000)
  evaluatedRatePaise?: number;

  @IsOptional() @IsString() @MaxLength(300)
  valuationReason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  wastageReason?: string;

  /** Employee-captured evidence URLs, independently associated with this measured product. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  evidenceUrls?: string[];

  /** Server-issued evidence IDs; client-provided URLs are never authoritative proof. */
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @IsUUID('4', { each: true })
  evidenceIds?: string[];
}

export class CreateDraftPurchaseLineDto {
  @IsOptional()
  @IsMongoId()
  productId?: string;

  /** Client-generated only for retry correlation; it does not determine the server line ID. */
  @IsNotEmpty()
  @IsString()
  @MaxLength(160)
  idempotencyKey: string;
}

export class CreateCustomPurchaseLineDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  productName: string;

  @IsNotEmpty()
  @IsIn(['KG', 'PIECE'])
  measurementType: 'KG' | 'PIECE';

  @IsNumber()
  @Min(0.01)
  @Max(100000)
  quantity: number;

  @IsInt()
  @Min(1)
  @Max(10000000)
  manualRatePaise: number;

  @IsNotEmpty()
  @IsString()
  @MaxLength(160)
  idempotencyKey: string;
}

export class PurchaseEvidenceUploadAuthorizationDto {
  @IsOptional() @IsMongoId()
  productId?: string;

  @IsNotEmpty() @IsString() @MaxLength(160)
  idempotencyKey: string;

  @IsOptional() @IsUUID('4')
  replacesEvidenceId?: string;

  @IsOptional() @IsUUID('4')
  pieceId?: string;
}

export class SetPurchaseLinePieceCountDto {
  @IsInt() @Min(0) @Max(100_000)
  pieceCount: number;
}

export class RecordItemsDto {
  @IsNotEmpty()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayMinSize(1, { message: 'At least one scrap item must be recorded' })
  @ValidateNested({ each: true })
  @Type(() => ItemMeasurementInput)
  items: ItemMeasurementInput[];
}

export class ApproveSummaryDto {
  @IsNotEmpty()
  @IsString()
  summaryHash: string;
}

export class CustomerPhotoUploadAuthorizationDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(160)
  idempotencyKey: string;

  @IsOptional()
  @IsUUID('4')
  replacesPhotoId?: string;
}
