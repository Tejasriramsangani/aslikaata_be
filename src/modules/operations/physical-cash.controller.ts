import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { PhysicalCashService } from './physical-cash.service.js';
import { CashReturnCancellationDto, CashReturnDecisionDto, CashReturnHandoverDto, CashReturnReceiptDto, CashReturnRequestDto, EmployeeCashSuspensionDto, PickupCashHandoverConfirmationDto } from './dto/physical-cash-return.dto.js';

@Controller('api/v1/employee/cash-custody')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class EmployeePhysicalCashController {
  constructor(private readonly cash: PhysicalCashService) {}
  @Post('requests') request(@CurrentUser() user: CurrentUserPayload, @Body() body: { amountPaise: number; purpose: 'INITIAL' | 'TOP_UP'; reason: string; idempotencyKey: string }) { return this.cash.requestCash({ userId: user.userId, roles: user.roles }, body); }
  @Get('requests') mine(@CurrentUser() user: CurrentUserPayload) { return this.cash.listOwnRequests({ userId: user.userId, roles: user.roles }); }
  @Post('requests/:id/acknowledge') acknowledge(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload, @Body() body: { receivedPaise: number }) { return this.cash.acknowledgeIssue({ userId: user.userId, roles: user.roles }, id, body.receivedPaise); }
  @Post('returns') returnCash(@CurrentUser() user: CurrentUserPayload, @Body() body: CashReturnRequestDto) { return this.cash.requestReturn({ userId: user.userId, roles: user.roles }, body); }
  @Get('returns') myReturns(@CurrentUser() user: CurrentUserPayload) { return this.cash.listOwnReturns({ userId: user.userId, roles: user.roles }); }
  @Get('pickups/:pickupId/eligibility') pickupCashEligibility(@Param('pickupId') pickupId: string, @CurrentUser() user: CurrentUserPayload) {
    return this.cash.getPickupCashEligibility({ userId: user.userId, roles: user.roles }, pickupId);
  }
  @Get('pickups/:pickupId/handover') pickupCashHandover(@Param('pickupId') pickupId: string, @CurrentUser() user: CurrentUserPayload) {
    return this.cash.getPickupCashHandover({ userId: user.userId, roles: user.roles }, pickupId);
  }
  @Post('pickups/:pickupId/handover-intent') createPickupCashHandover(@Param('pickupId') pickupId: string, @CurrentUser() user: CurrentUserPayload) {
    return this.cash.createPickupCashHandoverIntent({ userId: user.userId, roles: user.roles }, pickupId);
  }
  @Post('pickups/:pickupId/handover-confirmation') confirmPickupCashHandover(@Param('pickupId') pickupId: string, @CurrentUser() user: CurrentUserPayload, @Body() body: PickupCashHandoverConfirmationDto) {
    return this.cash.confirmPickupCashHandover({ userId: user.userId, roles: user.roles }, pickupId, body.handoverId, body.amountPaise);
  }
  @Post('returns/:id/handover') handover(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload, @Body() body: CashReturnHandoverDto) { return this.cash.handoverReturn({ userId: user.userId, roles: user.roles }, id, body.evidenceReference); }
  @Post('returns/:id/cancel') cancelReturn(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload, @Body() body: CashReturnCancellationDto) { return this.cash.cancelReturn({ userId: user.userId, roles: user.roles }, id, body.reason); }
}

@Controller('api/v1/admin/operations/cash-custody')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminPhysicalCashController {
  constructor(private readonly cash: PhysicalCashService) {}
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('requests') requests(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId: string) {
    return this.cash.listRequests({ userId: user.userId, staffRole: user.staffRole, roles: user.roles }, divisionId);
  }
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('returns') returns(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId: string) { return this.cash.listReturns({ userId: user.userId, staffRole: user.staffRole, roles: user.roles }, divisionId); }
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('pickups/handovers') pickupHandovers(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId: string) {
    return this.cash.listPickupCashHandovers({ userId: user.userId, staffRole: user.staffRole, roles: user.roles }, divisionId);
  }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('employees/:employeeProfileId/suspension') employeeCashSuspension(@Param('employeeProfileId') employeeProfileId: string,
    @CurrentUser() user: CurrentUserPayload, @Body() body: EmployeeCashSuspensionDto) {
    return this.cash.setEmployeeCashSuspension({ userId: user.userId, staffRole: user.staffRole, roles: user.roles },
      employeeProfileId, body.suspended, body.reason);
  }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('returns/:id/decision') decideReturn(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload, @Body() body: CashReturnDecisionDto) { return this.cash.decideReturn({ userId: user.userId, staffRole: user.staffRole, roles: user.roles }, id, body.approve, body.reason); }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('returns/:id/acknowledge') acknowledgeReturn(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload, @Body() body: CashReturnReceiptDto) { return this.cash.acknowledgeReturn({ userId: user.userId, staffRole: user.staffRole, roles: user.roles }, id, body.receivedPaise); }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('policies') policy(@CurrentUser() user: CurrentUserPayload, @Body() body: Parameters<PhysicalCashService['revisePolicy']>[1]) {
    return this.cash.revisePolicy({ userId: user.userId, staffRole: user.staffRole, roles: user.roles }, body);
  }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('company/receipts') receipt(@CurrentUser() user: CurrentUserPayload, @Body() body: { divisionId: string; amountPaise: number; sourceType: string; sourceId: string; evidenceReference: string; reason: string }) {
    return this.cash.recordCompanyCashReceipt({ userId: user.userId, staffRole: user.staffRole, roles: user.roles }, body);
  }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('requests/:id/decision') decide(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload, @Body() body: { approve: boolean; approvedPaise?: number; reason: string }) {
    return this.cash.approveRequest({ userId: user.userId, staffRole: user.staffRole, roles: user.roles }, id, body);
  }
  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('requests/:id/issue') issue(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload, @Body() body: { evidenceReference: string }) {
    return this.cash.confirmIssue({ userId: user.userId, staffRole: user.staffRole, roles: user.roles }, id, body.evidenceReference);
  }
}
