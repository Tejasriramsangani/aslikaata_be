import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator';

export class CashReturnRequestDto {
  @Type(() => Number) @IsInt() @Min(1) amountPaise: number;
  @IsString() @IsNotEmpty() @MaxLength(120) idempotencyKey: string;
  @IsString() @IsNotEmpty() @MaxLength(300) reason: string;
}

export class CashReturnDecisionDto {
  @IsBoolean() approve: boolean;
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

export class CashReturnHandoverDto {
  @IsString() @IsNotEmpty() @MaxLength(200) evidenceReference: string;
}

export class CashReturnReceiptDto {
  @Type(() => Number) @IsInt() @Min(1) receivedPaise: number;
}

export class CashReturnCancellationDto {
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

export class PickupCashHandoverConfirmationDto {
  @IsString() @IsNotEmpty() @MaxLength(100) handoverId: string;
  @Type(() => Number) @IsInt() @Min(1) amountPaise: number;
}

export class EmployeeCashSuspensionDto {
  @IsBoolean() suspended: boolean;
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}
