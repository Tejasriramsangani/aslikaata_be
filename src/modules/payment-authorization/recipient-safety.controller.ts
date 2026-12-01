import { Body, Controller, Get, Optional, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import type { DestinationInput } from '../beneficiaries/beneficiary-data.js';
import { RecipientSafetyService, type RecipientSafetyReviewDecision } from './recipient-safety.service.js';
import { BeneficiaryValidationService } from './beneficiary-validation.service.js';
import { PayoutBeneficiaryLinkService } from './payout-beneficiary-link.service.js';
import {
  VerificationEntitlementService,
  type CreateVerificationEntitlementPolicyInput,
} from './verification-entitlement.service.js';
import type { VerificationChargeStatus } from './verification-entitlement.schema.js';

@Controller('api/v1/admin/employee-payment-identities/:employeeId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class RecipientSafetyController {
  constructor(private readonly safety: RecipientSafetyService) {}
  @Post('enroll') enroll(@CurrentUser() actor: CurrentUserPayload, @Param('employeeId') employeeId: string,
    @Body() body: DestinationInput & { reason: string }) {
    return this.safety.enroll(actor, employeeId, body, body?.reason);
  }
  @Post('revoke') revoke(@CurrentUser() actor: CurrentUserPayload, @Param('employeeId') employeeId: string,
    @Body() body: DestinationInput & { reason: string }) {
    return this.safety.revoke(actor, employeeId, body, body?.reason);
  }
}

@Controller('api/v1/admin/recipient-safety')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class RecipientSafetyReviewController {
  constructor(
    private readonly safety: RecipientSafetyService,
    @Optional() private readonly validation?: BeneficiaryValidationService,
    @Optional() private readonly registrations?: PayoutBeneficiaryLinkService,
    @Optional() private readonly entitlement?: VerificationEntitlementService,
  ) {}

  @Get('exceptions')
  exceptions(@CurrentUser() actor: CurrentUserPayload) {
    return this.safety.listExceptions(actor);
  }

  @Post('beneficiaries/:beneficiaryId/review')
  review(@CurrentUser() actor: CurrentUserPayload, @Param('beneficiaryId') beneficiaryId: string,
    @Body() body: { decision?: RecipientSafetyReviewDecision; reason?: string }) {
    return this.safety.reviewException(actor, beneficiaryId, body?.decision, body?.reason);
  }

  @Post('beneficiaries/:beneficiaryId/verification-enquiry')
  enquireVerification(@CurrentUser() actor: CurrentUserPayload, @Param('beneficiaryId') beneficiaryId: string) {
    return this.validation!.enquireAsOperator(actor, beneficiaryId);
  }

  @Post('beneficiaries/:beneficiaryId/verification-reconcile')
  reconcileVerification(
    @CurrentUser() actor: CurrentUserPayload,
    @Param('beneficiaryId') beneficiaryId: string,
    @Body() body: { decision?: string; reason?: string; evidenceReference?: string },
  ) {
    return this.validation!.reconcileUnknownVerification(actor, beneficiaryId, body?.decision, body?.reason, {
      evidenceReference: body?.evidenceReference,
    });
  }

  @Get('registrations/uncertain')
  listUncertainRegistrations(@CurrentUser() actor: CurrentUserPayload) {
    return this.registrations!.listUncertainRegistrations(actor);
  }

  @Post('registrations/:linkId/enquiry')
  enquireRegistration(@CurrentUser() actor: CurrentUserPayload, @Param('linkId') linkId: string) {
    return this.registrations!.enquireRegistration(actor, linkId);
  }

  @Post('registrations/:linkId/reconcile')
  reconcileRegistration(
    @CurrentUser() actor: CurrentUserPayload,
    @Param('linkId') linkId: string,
    @Body() body: { decision?: string; reason?: string; evidenceReference?: string },
  ) {
    return this.registrations!.reconcileRegistration(actor, linkId, body?.decision, body?.reason, {
      evidenceReference: body?.evidenceReference,
    });
  }

  @Get('verification-entitlements')
  listVerificationPolicies(@CurrentUser() actor: CurrentUserPayload) {
    return this.entitlement!.listPolicies(actor);
  }

  @Post('verification-entitlements')
  createVerificationPolicy(
    @CurrentUser() actor: CurrentUserPayload,
    @Body() body: CreateVerificationEntitlementPolicyInput,
  ) {
    return this.entitlement!.createPolicy(actor, {
      ...body,
      effectiveFrom: new Date(body.effectiveFrom),
      effectiveUntil: body.effectiveUntil ? new Date(body.effectiveUntil) : null,
    });
  }

  @Post('verification-entitlements/:policyId/approve')
  approveVerificationPolicy(
    @CurrentUser() actor: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { approvalReference: string },
  ) {
    return this.entitlement!.approvePolicy(actor, policyId, body?.approvalReference);
  }

  @Post('verification-entitlements/:policyId/suspend')
  suspendVerificationPolicy(
    @CurrentUser() actor: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { reason: string },
  ) {
    return this.entitlement!.suspendPolicy(actor, policyId, body?.reason);
  }

  @Post('verification-entitlements/:policyId/revoke')
  revokeVerificationPolicy(
    @CurrentUser() actor: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { reason: string },
  ) {
    return this.entitlement!.revokePolicy(actor, policyId, body?.reason);
  }

  @Get('verification-charges')
  listChargeAuthorizations(
    @CurrentUser() actor: CurrentUserPayload,
    @Query('status') status?: VerificationChargeStatus,
  ) {
    return this.entitlement!.listChargeAuthorizations(actor, status);
  }
}
