import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class UpdateCustomerProfileDto {
  @IsNotEmpty()
  @IsString()
  @Transform(({ value }) => typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : value)
  @MaxLength(120)
  @Matches(/^(?=(?:.*\p{L}){2})[\p{L}\p{M}\p{N} .'’\-]+$/u, { message: 'Enter a name with at least two letters.' })
  fullName: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;
}

export class SavePaymentPreferenceDto {
  @IsIn(['CASH', 'UPI'])
  method: 'CASH' | 'UPI';

  @IsOptional()
  @IsString()
  upiId?: string;
}

export class AddressDetailsDto {
  @IsNotEmpty()
  @IsString()
  line1: string;

  @IsOptional()
  @IsString()
  line2?: string;

  @IsNotEmpty()
  @IsString()
  city: string;

  @IsNotEmpty()
  @IsString()
  state: string;

  @IsNotEmpty()
  @IsString()
  @Length(6, 6)
  @Matches(/^\d{6}$/, { message: 'Pincode must be 6 digits' })
  pincode: string;

  @IsNotEmpty()
  @IsArray()
  @IsNumber({}, { each: true })
  coordinates: [number, number]; // [longitude, latitude]

  @IsOptional()
  @IsIn(['HOME', 'WORK', 'OTHER'])
  label?: 'HOME' | 'WORK' | 'OTHER';

  /** Own name for an OTHER address ("Mom's house"). */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  labelName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  landmark?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  houseNumber?: string;
}

/** Existing create contract retains its separate primary-address option. */
export class CreateAddressDto extends AddressDetailsDto {
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

/** Replaces editable details only; ownership and primary flags are never client-settable. */
export class UpdateAddressDto extends AddressDetailsDto {}

/** The customer's current location as captured by the app (GPS + resolved address). */
export class SaveLocationDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  areaName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  state?: string;

  /** Empty is allowed: GPS can be saved before the address is resolved. */
  @IsOptional()
  @IsString()
  @Matches(/^(\d{6})?$/, { message: 'Pincode must be 6 digits' })
  pincode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  formattedAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  houseNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  landmark?: string;
}
