import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { PaymentAuthorizationService } from './payment-authorization.service.js';

@Controller('api/v1/customer/pickups/:pickupId/transaction-authorization')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class CustomerTransactionAuthorizationController {
  constructor(private readonly service: PaymentAuthorizationService) {}
  @Get() read(@Param('pickupId') pickupId: string, @CurrentUser() user: CurrentUserPayload) {
    return this.service.view(pickupId, user.userId, 'CUSTOMER');
  }
}

@Controller('api/v1/employee/pickups/:pickupId/transaction-authorization')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.EMPLOYEE)
export class EmployeeTransactionAuthorizationController {
  constructor(private readonly service: PaymentAuthorizationService) {}
  @Get() read(@Param('pickupId') pickupId: string, @CurrentUser() user: CurrentUserPayload) {
    return this.service.view(pickupId, user.userId, 'EMPLOYEE');
  }
}

@Controller('api/v1/admin/payment-authorizations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminTransactionAuthorizationController {
  constructor(private readonly service: PaymentAuthorizationService) {}
  @Get() @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  list(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string) {
    return this.service.adminList(user, divisionId);
  }
}
