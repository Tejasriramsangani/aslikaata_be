import { IsEmail, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class AdminLoginDto {
  @IsNotEmpty()
  @IsEmail()
  email: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  password: string;

  @IsOptional()
  @IsString()
  totpCode?: string;
}

export class RefreshTokenDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(512)
  refreshToken: string;

  /** Stable per refresh attempt so a client can safely recover a lost rotation response. */
  @IsOptional()
  @IsUUID('5')
  requestId?: string;
}

export class ChangeAdminPasswordDto {
  @IsNotEmpty()
  @IsString()
  currentPassword: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(12, { message: 'New password must be at least 12 characters long.' })
  newPassword: string;

  @IsNotEmpty()
  @IsString()
  confirmPassword: string;
}
