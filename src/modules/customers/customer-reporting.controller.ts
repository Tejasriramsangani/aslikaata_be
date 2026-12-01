import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { CustomerReportingService } from './customer-reporting.service.js';
import { IsIn, IsString, Length, MaxLength } from 'class-validator';

class CreateCustomerSupportTicketDto {
  @IsString() @Length(1, 160) subject: string;
  @IsString() @Length(1, 80) category: string;
  @IsString() @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT']) priority: string;
  @IsString() @Length(1, 4000) @MaxLength(4000) description: string;
}

@Controller('api/v1/admin/customer-reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@StaffAccess({ read: [StaffRole.DISPATCHER] })
export class CustomerReportingController {
  constructor(private readonly reports: CustomerReportingService) {}
  @Get()
  directory(@Query() query: { page?: string; limit?: string; q?: string; status?: string; from?: string; to?: string; sort?: string }) { return this.reports.directory(query); }
  @Get(':id/summary')
  summary(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload) { return this.reports.summary(id, user.staffRole === StaffRole.SUPER_ADMIN); }
  @Get(':id/activity')
  activity(@Param('id') id: string, @Query('page') page?: string, @Query('limit') limit?: string, @Query('type') type?: string) { return this.reports.activity(id, page, limit, type); }
  @Get(':id/support-tickets')
  tickets(@Param('id') id: string, @Query('page') page?: string, @Query('limit') limit?: string, @Query('status') status?: string) { return this.reports.ticketsForCustomer(id, page, limit, status); }
  @Post(':id/support-tickets')
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  createTicket(@Param('id') id: string, @Body() body: CreateCustomerSupportTicketDto, @CurrentUser() user: CurrentUserPayload) { return this.reports.createTicket(id, body, { userId: user.userId, role: user.staffRole || 'ADMIN', name: user.staffRole || 'Admin' }); }
}
