import { Controller, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { BeneficiaryValidationService } from './beneficiary-validation.service.js';

@Controller('api/v1/customer/beneficiaries/:id/verification')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class CustomerBeneficiaryValidationController {
  constructor(private readonly validation: BeneficiaryValidationService) {}
  @Post('request') request(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string) {
    return this.validation.request(user.userId, id);
  }
  @Post('enquire') enquire(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string) {
    return this.validation.enquire(user.userId, id);
  }
}
