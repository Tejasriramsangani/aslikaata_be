import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { FinancialSecurityService } from './financial-security.service.js';

@Controller('api/v1/admin/financial-security')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminFinancialSecurityController {
  constructor(private readonly security: FinancialSecurityService) {}

  @Get('readiness')
  readiness(@CurrentUser() user: CurrentUserPayload) {
    return this.security.evaluateProductionActivationReadiness(user);
  }

  @Get('metrics')
  metrics(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string) {
    return this.security.getOperationalMetrics(user, divisionId);
  }

  @Get('exposure')
  exposure(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string) {
    return this.security.getCanonicalExposure(user, divisionId);
  }

  @Get('policies')
  listPolicies(@CurrentUser() user: CurrentUserPayload) {
    return this.security.listPolicies(user);
  }

  @Post('policies/draft')
  createDraft(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.security.createDraftPolicy(user, body);
  }

  @Post('policies/:policyId/submit')
  @HttpCode(200)
  submitDraft(@CurrentUser() user: CurrentUserPayload, @Param('policyId') policyId: string) {
    return this.security.submitDraftForApproval(user, policyId);
  }

  @Post('policies/propose')
  proposePolicy(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.security.proposePolicy(user, body);
  }

  @Post('policies/:policyId/approve')
  @HttpCode(200)
  approvePolicy(
    @CurrentUser() user: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { expectedProposalHash?: string },
  ) {
    return this.security.approvePolicy(user, policyId, body?.expectedProposalHash);
  }

  @Post('policies/:policyId/reject')
  @HttpCode(200)
  rejectPolicy(
    @CurrentUser() user: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { reason: string },
  ) {
    return this.security.rejectPolicy(user, policyId, body.reason);
  }

  @Post('policies/:policyId/suspend')
  @HttpCode(200)
  suspendPolicy(
    @CurrentUser() user: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { reason: string },
  ) {
    return this.security.suspendPolicy(user, policyId, body.reason);
  }

  @Post('policies/:policyId/revoke')
  @HttpCode(200)
  revokePolicy(
    @CurrentUser() user: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { reason: string },
  ) {
    return this.security.revokePolicy(user, policyId, body.reason);
  }

  @Get('risk-decisions')
  listRiskDecisions(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string) {
    return this.security.listRiskDecisions(user, divisionId);
  }

  @Get('risk-decisions/:decisionId')
  getRiskDecision(@CurrentUser() user: CurrentUserPayload, @Param('decisionId') decisionId: string) {
    return this.security.getRiskDecisionDetails(user, decisionId);
  }

  @Post('risk-decisions/:decisionId/assign')
  @HttpCode(200)
  assignInvestigator(
    @CurrentUser() user: CurrentUserPayload,
    @Param('decisionId') decisionId: string,
    @Body() body: { investigatorId: string },
  ) {
    return this.security.assignRiskInvestigator(user, decisionId, body?.investigatorId);
  }

  @Post('risk-decisions/:decisionId/escalate')
  @HttpCode(200)
  escalateRisk(
    @CurrentUser() user: CurrentUserPayload,
    @Param('decisionId') decisionId: string,
    @Body() body: { notes: string },
  ) {
    return this.security.escalateRiskDecision(user, decisionId, body?.notes);
  }

  @Post('risk-decisions/:decisionId/release')
  @HttpCode(200)
  releaseRisk(
    @CurrentUser() user: CurrentUserPayload,
    @Param('decisionId') decisionId: string,
    @Body() body: { notes: string; evidenceReference: string },
  ) {
    return this.security.releaseRiskHold(user, decisionId, body?.notes, body?.evidenceReference);
  }

  @Post('risk-decisions/:decisionId/reject')
  @HttpCode(200)
  rejectRisk(
    @CurrentUser() user: CurrentUserPayload,
    @Param('decisionId') decisionId: string,
    @Body() body: { notes: string },
  ) {
    return this.security.rejectRiskDecision(user, decisionId, body?.notes);
  }

  @Get('alerts')
  listAlerts(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string) {
    return this.security.listAlerts(user, divisionId);
  }
}
