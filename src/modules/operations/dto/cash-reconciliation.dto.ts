import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';

export class CashCountDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) businessDate: string;
  @Type(() => Number) @IsInt() @Min(0) countedPaise: number;
  @IsString() @MaxLength(120) idempotencyKey: string;
  @IsOptional() @IsString() @Matches(/^[a-f\d]{64}$/) statementHash?: string;
  @IsOptional() @IsString() @MaxLength(500) explanation?: string;
}
export class CompanyCashCountDto extends CashCountDto {
  @IsString() @Matches(/^[a-f\d]{24}$/i) divisionId: string;
}
export class CashCountReviewDto {
  @IsIn(['RECOUNT', 'INVESTIGATE', 'APPROVE', 'CLOSE', 'ESCALATE']) action: 'RECOUNT' | 'INVESTIGATE' | 'APPROVE' | 'CLOSE' | 'ESCALATE';
  @IsString() @MaxLength(500) reason: string;
}
export class CashCountNoteDto {
  @IsString() @MaxLength(500) text: string;
  @IsOptional() @IsString() @MaxLength(200) evidenceReference?: string;
  @IsString() @MaxLength(120) idempotencyKey: string;
}
export class CashDiscrepancyTreatmentDto {
  @IsIn(['EMPLOYEE_SHORTAGE', 'EMPLOYEE_EXCESS', 'COMPANY_SHORTAGE', 'COMPANY_EXCESS'])
  kind: 'EMPLOYEE_SHORTAGE' | 'EMPLOYEE_EXCESS' | 'COMPANY_SHORTAGE' | 'COMPANY_EXCESS';
  @IsString() @Matches(/^[A-Z0-9_:-]{2,64}$/) debitAccountCode: string;
  @IsString() @Matches(/^[A-Z0-9_:-]{2,64}$/) creditAccountCode: string;
  @IsIn(['ACCOUNTANT', 'SUPER_ADMIN']) correctionRole: 'ACCOUNTANT' | 'SUPER_ADMIN';
}
export class CashDiscrepancyPolicyDto {
  @IsString() @Matches(/^[a-f\d]{24}$/i) divisionId: string;
  @IsString() effectiveAt: string;
  @IsString() @MaxLength(500) approvalReason: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => CashDiscrepancyTreatmentDto)
  treatments: CashDiscrepancyTreatmentDto[];
}
export class CashDiscrepancyCorrectionDto {
  @IsString() @MaxLength(120) idempotencyKey: string;
  @IsString() @MaxLength(500) reason: string;
  @IsString() @MaxLength(200) evidenceReference: string;
}
