import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { FundAuthorizationService } from './fund-authorization.service.js';

type PolicyBody = { dailyLimitPaise: number; perPickupLimitPaise: number; provisionalAmountPaise?: number; effectiveAt: string; active: boolean; reason: string };

@Controller('api/v1/admin/fund-authorization')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminFundAuthorizationController {
  constructor(private readonly funds: FundAuthorizationService) {}

  @Get()
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  overview(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string, @Query('employeeProfileId') employeeProfileId?: string) {
    return this.funds.adminView(user, divisionId, employeeProfileId);
  }

  @Post('policy/company')
  configureCompany(@CurrentUser() user: CurrentUserPayload, @Body() body: PolicyBody) {
    return this.funds.configurePolicy('COMPANY', null, body, user);
  }

  @Post('policy/employee/:id')
  configureEmployee(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string, @Body() body: PolicyBody) {
    return this.funds.configurePolicy('EMPLOYEE', id, body, user);
  }

  @Post('employee/:id/suspension')
  suspendEmployee(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string, @Body() body: { suspended: boolean; reason: string }) {
    return this.funds.suspendEmployee(id, body.suspended, body.reason, user);
  }

  @Post('approvals/:id/decision')
  decideApproval(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string, @Body() body: { approved: boolean; reason: string }) {
    return this.funds.decideApproval(id, body.approved, body.reason, user);
  }
}

@Controller('api/v1/employee/fund-authorization')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class EmployeeFundAuthorizationController {
  constructor(private readonly funds: FundAuthorizationService) {}

  @Get()
  own(@CurrentUser() user: CurrentUserPayload) {
    return this.funds.employeeView(user.userId);
  }
}
