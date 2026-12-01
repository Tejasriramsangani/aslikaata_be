import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { BeneficiaryService } from './beneficiary.service.js';
import type { DestinationInput } from './beneficiary-data.js';

type DestinationBody = DestinationInput | { method: 'UPI_QR'; qrPayload: string; displayName?: string };
type SelectionBody = { beneficiaryId: string; expectedRevision: number; summaryHash: string };

@Controller('api/v1/customer/beneficiaries')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class CustomerBeneficiaryController {
  constructor(private readonly service: BeneficiaryService) {}
  @Get() list(@CurrentUser() user: CurrentUserPayload) { return this.service.listCustomer(user.userId); }
  @Post() add(@CurrentUser() user: CurrentUserPayload, @Body() body: DestinationBody) { return this.service.addCustomer(user.userId, body); }
  @Post('qr/parse') parse(@Body() body: { payload: string }) { return this.service.parseQr(body?.payload); }
  @Post(':id/default') default(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string) { return this.service.setDefault(user.userId, id); }
  @Post(':id/deactivate') deactivate(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string) { return this.service.deactivate(user.userId, id); }
  @Post(':id/replace') replace(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string, @Body() body: DestinationBody) { return this.service.replace(user.userId, id, body); }
}

@Controller('api/v1/customer/pickups/:pickupId/beneficiaries')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class CustomerPickupBeneficiaryController {
  constructor(private readonly service: BeneficiaryService) {}
  @Get() list(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string) { return this.service.pickupMethods(pickupId, user.userId, 'CUSTOMER'); }
  @Post('select') select(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string, @Body() body: SelectionBody) {
    return this.service.selectCustomer(pickupId, user.userId, body?.beneficiaryId, body?.expectedRevision, body?.summaryHash);
  }
  @Post('decision') decide(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string, @Body() body: { approved: boolean; expectedRevision: number }) {
    return this.service.decideCustomer(pickupId, user.userId, body?.approved, body?.expectedRevision);
  }
}

@Controller('api/v1/employee/pickups/:pickupId/beneficiaries')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class EmployeePickupBeneficiaryController {
  constructor(private readonly service: BeneficiaryService) {}
  @Get() list(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string) { return this.service.pickupMethods(pickupId, user.userId, 'EMPLOYEE'); }
  @Post('select') select(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string, @Body() body: SelectionBody) {
    return this.service.selectEmployee(pickupId, user.userId, body?.beneficiaryId, body?.expectedRevision, body?.summaryHash);
  }
  @Post('propose') propose(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string,
    @Body() body: DestinationBody & { expectedRevision: number; summaryHash: string }) {
    return this.service.proposeEmployee(pickupId, user.userId, body, body?.expectedRevision, body?.summaryHash);
  }
}

@Controller('api/v1/admin/beneficiaries')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminBeneficiaryController {
  constructor(private readonly service: BeneficiaryService) {}
  @Get() @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  list(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string) { return this.service.adminList(user, divisionId); }
  @Post(':id/block') block(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string, @Body() body: { reason: string }) {
    return this.service.block(user, id, body?.reason);
  }
}
