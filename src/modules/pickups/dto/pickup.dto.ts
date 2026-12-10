import {
  ArrayMaxSize,
  IsIn,
  MaxLength,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsMongoId,
  Matches,
  IsInt,
  Min,
  Max,
  IsNumber,
  IsDateString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SettlementPreference } from '../schemas/pickup-status.enum.js';

export class UnassignPickupDto {
  @IsString()
  @Matches(/\S/, { message: 'A reason is required' })
  @Matches(/^.{1,300}$/, { message: 'Reason must be at most 300 characters' })
  reason: string;
}

export class ReassignPickupDto {
  @IsNotEmpty()
  @IsString()
  employeeProfileId: string;

  @IsNotEmpty()
  @IsString()
  @Matches(/\S/, { message: 'Vehicle type is required' })
  vehicleType: string;

  @IsNotEmpty()
  @IsString()
  @Matches(/\S/, { message: 'Vehicle number is required' })
  vehicleNumber: string;

  @IsString()
  @Matches(/\S/, { message: 'A reason is required' })
  @Matches(/^.{1,300}$/, { message: 'Reason must be at most 300 characters' })
  reason: string;
}

export enum PickupSize {
  SMALL = 'SMALL',
  LARGE = 'LARGE',
}

export class DeviceLocationDto {
  @IsNotEmpty()
  @IsNumber()
  lat: number;

  @IsNotEmpty()
  @IsNumber()
  lng: number;

  @IsNumber()
  accuracyMeters?: number;

  @IsDateString()
  capturedAt?: string;
}

export class RequestPickupDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => DeviceLocationDto)
  deviceLocation?: DeviceLocationDto;
  @IsOptional()
  @IsEnum(PickupSize)
  pickupSize?: PickupSize;
  @IsNotEmpty()
  @IsString()
  addressId: string;

  @IsNotEmpty()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'scheduledDate must be in YYYY-MM-DD format' })
  scheduledDate: string;

  @IsNotEmpty()
  @IsString()
  timeSlotId: string;

  @IsOptional()
  @IsMongoId()
  estimatedWeightRangeId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  estimatedWeightRangeRevision?: number;

  /** Required when the selected scrap type mappings contain only piece-priced products. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  estimatedPieceCount?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  selectedScrapTypes?: string[];

  /** Optional for backwards compatibility with older APKs; current clients submit stable material IDs. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsMongoId({ each: true })
  productIds?: string[];

  @IsNotEmpty()
  @IsIn([SettlementPreference.CASH, SettlementPreference.UPI])
  settlementPreference: SettlementPreference;

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z0-9]{2,64}$/, { message: 'A valid UPI ID is required for UPI payment' })
  upiId?: string;

  @IsOptional()
  @IsMongoId()
  donationRecipientId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  remarks?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsIn(['Cutting Tools', 'Ladder', 'Rope / Ties', 'Trolley', 'Gloves'], { each: true })
  @ArrayMaxSize(5)
  tools?: string[];

  /** Optional photos of the scrap (Cloudinary links from our own account; checked by the service). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  photoUrls?: string[];
}

export class UpdateCustomerPaymentMethodDto {
  @IsNotEmpty()
  @IsIn([SettlementPreference.CASH, SettlementPreference.UPI])
  settlementPreference: SettlementPreference;

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,64}$/, { message: 'A valid UPI ID is required for UPI payment' })
  upiId?: string;
}

export class AdminRequestPickupDto extends RequestPickupDto {
  @IsMongoId()
  customerId: string;
}

export class UpdatePreparationDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsIn(['Cutting Tools', 'Ladder', 'Rope / Ties', 'Trolley', 'Gloves'], { each: true })
  @ArrayMaxSize(5)
  tools?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  remarks?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  photoUrls?: string[];
}

export class AssignPickupDto {
  @IsNotEmpty()
  @IsString()
  employeeProfileId: string;

  @IsNotEmpty()
  @IsString()
  vehicleType: string;

  @IsNotEmpty()
  @IsString()
  vehicleNumber: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class CancelPickupDto {
  @IsNotEmpty()
  @IsString()
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  remarks?: string;
}

export class FailPickupDto {
  @IsNotEmpty()
  @IsString()
  reason: string;
}

export class ReschedulePickupDto {
  @IsNotEmpty()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'scheduledDate must be in YYYY-MM-DD format' })
  scheduledDate: string;

  @IsOptional()
  @IsString()
  timeSlotId?: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class UpdateCategoriesDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  selectedScrapTypes?: string[];
}

