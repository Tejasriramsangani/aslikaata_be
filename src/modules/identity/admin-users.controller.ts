import {
  Controller,
  Get,
  Post,
  Delete,
  Patch,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { IdentityService } from './identity.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';

@Controller('api/v1/admin/users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminUsersController {
  constructor(private readonly identityService: IdentityService) {}

  @Get()
  async getAdminUsers() {
    return this.identityService.getAdminUsers();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createAdminUser(
    @Body()
    dto: {
      name: string;
      email: string;
      mobile: string;
      role: string;
      password?: string;
      assignedDivision?: string;
    },
  ) {
    return this.identityService.createAdminUser(dto);
  }

  @Patch(':id/product-analytics-access')
  async setProductAnalyticsAccess(@Param('id') id: string, @Body() dto: { enabled: boolean; serviceLocationId?: string }, @CurrentUser() actor: CurrentUserPayload) {
    return this.identityService.setProductAnalyticsAccess(id, dto?.enabled, dto?.serviceLocationId, actor.userId);
  }

  @Delete(':id')
  async deleteAdminUser(@Param('id') id: string) {
    return this.identityService.deleteAdminUser(id);
  }
}
