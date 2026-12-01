import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsInt,
  Min,
} from 'class-validator';
import { DocType, DocumentStatus } from '../schemas/employee-document.schema.js';
import { EmployeeStatus } from '../schemas/employee-profile.schema.js';

export class CreateEmployeeProfileDto {
  @IsNotEmpty()
  @IsString()
  fullName: string;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @IsOptional()
  @IsString()
  gender?: string;

  @IsOptional()
  @IsString()
  vehicleType?: string;

  @IsOptional()
  @IsString()
  vehicleNumber?: string;
}

/** Provider-signed upload response; ownership and signature are checked by the service. */
export class ConfirmEmployeePhotoDto {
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

export class UploadEmployeeDocumentDto {
  @IsNotEmpty()
  @IsEnum(DocType)
  docType: DocType;

  @IsNotEmpty()
  @IsString()
  rawIdentifier: string; // Will be AES-256 encrypted and masked before saving

  @IsNotEmpty()
  @IsString()
  fileUrl: string;

  @IsOptional()
  @IsDateString()
  expiresOn?: string;
}

export class ReviewDocumentDto {
  @IsNotEmpty()
  @IsEnum(DocumentStatus)
  status: DocumentStatus;

  @IsOptional()
  @IsString()
  rejectionReason?: string;
}

export class SetDutyDto {
  @IsBoolean()
  onDuty: boolean;
}

export class ReviewEmployeeStatusDto {
  @IsNotEmpty()
  @IsEnum(EmployeeStatus)
  status: EmployeeStatus;

  @IsOptional()
  @IsString()
  reason?: string;
}
