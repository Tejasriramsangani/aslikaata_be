import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { CashReconciliationService } from './cash-reconciliation.service.js';
import type { CashReconciliationStatus } from './schemas/cash-reconciliation.schema.js';
import { CashCountDto, CashCountNoteDto, CashCountReviewDto, CompanyCashCountDto,
  CashDiscrepancyCorrectionDto, CashDiscrepancyPolicyDto } from './dto/cash-reconciliation.dto.js';

@Controller('api/v1/employee/cash-custody/reconciliation')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class EmployeeCashReconciliationController {
  constructor(private readonly cash: CashReconciliationService) {}
  @Get('statement') statement(@CurrentUser() user: CurrentUserPayload, @Query('businessDate') date?: string) {
    return this.cash.ownStatement({ userId: user.userId }, date);
  }
  @Get('history') history(@CurrentUser() user: CurrentUserPayload, @Query('businessDate') date?: string) {
    return this.cash.ownHistory({ userId: user.userId }, date);
  }
  @Get('restrictions') restrictions(@CurrentUser() user: CurrentUserPayload) {
    return this.cash.ownRestrictions({ userId: user.userId });
  }
  @Post('counts') submit(@CurrentUser() user: CurrentUserPayload, @Body() body: CashCountDto) {
    return this.cash.submitOwnCount({ userId: user.userId }, body);
  }
  @Get('counts/:countId/notes') notes(@CurrentUser() user: CurrentUserPayload, @Param('countId') countId: string) {
    return this.cash.notes({ userId: user.userId }, countId);
  }
  @Get('counts/:countId/audit') audit(@CurrentUser() user: CurrentUserPayload, @Param('countId') countId: string) {
    return this.cash.auditHistory({ userId: user.userId }, countId);
  }
  @Post('counts/:countId/explanations') explain(@CurrentUser() user: CurrentUserPayload,
    @Param('countId') countId: string, @Body() body: CashCountNoteDto) {
    return this.cash.addNote({ userId: user.userId }, countId, 'EMPLOYEE_EXPLANATION', body);
  }
}

@Controller('api/v1/admin/operations/cash-custody/reconciliation')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminCashReconciliationController {
  constructor(private readonly cash: CashReconciliationService) {}
  @Post('discrepancy-policies') approvePolicy(@CurrentUser() user: CurrentUserPayload,
    @Body() body: CashDiscrepancyPolicyDto) {
    return this.cash.approveDiscrepancyPolicy({ userId: user.userId, staffRole: user.staffRole }, body);
  }
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('discrepancy-policies/current') currentPolicy(@CurrentUser() user: CurrentUserPayload,
    @Query('divisionId') divisionId: string) {
    return this.cash.currentDiscrepancyPolicy({ userId: user.userId, staffRole: user.staffRole }, divisionId);
  }
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('cases') cases(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId: string,
    @Query('businessDate') businessDate?: string, @Query('status') status?: CashReconciliationStatus,
    @Query('employeeProfileId') employeeProfileId?: string, @Query('page') page?: number,
    @Query('limit') limit?: number) {
    return this.cash.locationCases({ userId: user.userId, staffRole: user.staffRole }, divisionId,
      { businessDate, status, employeeProfileId, page, limit });
  }
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('statement') statement(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId: string,
    @Query('businessDate') date?: string, @Query('employeeProfileId') employeeProfileId?: string) {
    return this.cash.locationStatement({ userId: user.userId, staffRole: user.staffRole }, divisionId, date, employeeProfileId);
  }
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('history') history(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId: string,
    @Query('businessDate') date?: string, @Query('employeeProfileId') employeeProfileId?: string) {
    return this.cash.locationHistory({ userId: user.userId, staffRole: user.staffRole }, divisionId, date, employeeProfileId);
  }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('company-counts') companyCount(@CurrentUser() user: CurrentUserPayload, @Body() body: CompanyCashCountDto) {
    return this.cash.submitCompanyCount({ userId: user.userId, staffRole: user.staffRole }, body);
  }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('counts/:countId/review') review(@CurrentUser() user: CurrentUserPayload, @Param('countId') countId: string,
    @Body() body: CashCountReviewDto) {
    return this.cash.review({ userId: user.userId, staffRole: user.staffRole }, countId, body.action, body.reason);
  }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('counts/:countId/corrections') correct(@CurrentUser() user: CurrentUserPayload,
    @Param('countId') countId: string, @Body() body: CashDiscrepancyCorrectionDto) {
    return this.cash.correctDiscrepancy({ userId: user.userId, staffRole: user.staffRole }, countId, body);
  }
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('counts/:countId/notes') notes(@CurrentUser() user: CurrentUserPayload, @Param('countId') countId: string) {
    return this.cash.notes({ userId: user.userId, staffRole: user.staffRole }, countId);
  }
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('counts/:countId/audit') audit(@CurrentUser() user: CurrentUserPayload, @Param('countId') countId: string) {
    return this.cash.auditHistory({ userId: user.userId, staffRole: user.staffRole }, countId);
  }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('counts/:countId/investigation-notes') investigate(@CurrentUser() user: CurrentUserPayload,
    @Param('countId') countId: string, @Body() body: CashCountNoteDto) {
    return this.cash.addNote({ userId: user.userId, staffRole: user.staffRole }, countId, 'REVIEWER_INVESTIGATION', body);
  }
}
