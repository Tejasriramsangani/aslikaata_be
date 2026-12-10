import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { IdentityService } from './identity.service.js';
import { SendOtpDto } from './dto/send-otp.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { AdminLoginDto, ChangeAdminPasswordDto, RefreshTokenDto } from './dto/admin-login.dto.js';
import { JwtAuthGuard, Public } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';

@Controller('api/v1/auth')
export class IdentityController {
  constructor(private readonly identityService: IdentityService) {}

  @Public()
  @Post('otp/send')
  @HttpCode(HttpStatus.OK)
  async sendOtp(@Body() dto: SendOtpDto) {
    return this.identityService.sendOtp(dto);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  async verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.identityService.verifyOtp(dto);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refreshSession(@Body() dto: RefreshTokenDto) {
    return this.identityService.refreshSession(dto);
  }

  @Public()
  @Post('revoke')
  @HttpCode(HttpStatus.OK)
  async revokeSession(@Body() dto: RefreshTokenDto) {
    return this.identityService.logoutByRefreshToken(dto.refreshToken);
  }

  @Public()
  @Post('admin/login')
  @HttpCode(HttpStatus.OK)
  async adminLogin(@Body() dto: AdminLoginDto) {
    return this.identityService.adminLogin(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@CurrentUser() user: CurrentUserPayload) {
    return this.identityService.logout(user.sessionId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  async getMe(@CurrentUser() user: CurrentUserPayload) {
    return user;
  }

  @UseGuards(JwtAuthGuard)
  @Post('activity')
  @HttpCode(HttpStatus.OK)
  async recordSessionActivity(@CurrentUser() user: CurrentUserPayload) {
    return this.identityService.recordSessionActivity(user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/reauthenticate')
  @HttpCode(HttpStatus.OK)
  async reauthenticateAdmin(@CurrentUser() user: CurrentUserPayload, @Body() body: { password: string }) {
    return this.identityService.reauthenticateAdmin(user, body?.password);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/change-password')
  @HttpCode(HttpStatus.OK)
  async changeAdminPassword(@CurrentUser() user: CurrentUserPayload, @Body() dto: ChangeAdminPasswordDto) {
    return this.identityService.changeAdminPassword(user, dto);
  }
}
