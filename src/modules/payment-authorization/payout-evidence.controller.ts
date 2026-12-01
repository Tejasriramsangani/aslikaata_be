import { BadRequestException, Body, Controller, ForbiddenException, Get, Headers, HttpCode, Inject, NotFoundException, Optional, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Request } from 'express';
import { Model } from 'mongoose';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { PaymentInstruction, type PaymentInstructionDocument, PayoutEvidenceInbox, type PayoutEvidenceInboxDocument } from './payment-authorization.schema.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { PayoutEventService } from './payout-event.service.js';
import { PayoutRuntimeService } from './payout-runtime.service.js';
import { PAYOUT_FUNDING_CONNECTIVITY, PAYOUT_PROVIDER } from './provider.tokens.js';
import { BENEFICIARY_VERIFICATION_PROVIDER, PAYOUT_STATEMENT_RECONCILIATION_PROVIDER } from './provider.tokens.js';
import type {
  BeneficiaryVerificationProvider,
  FundingConnectivityProvider,
  PayoutProvider,
  PayoutStatementReconciliationProvider,
} from './payout-execution.js';
import { FundingEvidenceService, type UpsertFundingPolicyInput } from './funding-evidence.service.js';
import { inspectProviderReadiness } from './payout-provider-registry.js';
import { PayoutRecoveryService } from './payout-recovery.service.js';
import { PayoutAcceptanceService } from './payout-acceptance.service.js';
import { PayoutAccountingService } from './payout-accounting.service.js';
import { PayoutFinancialExceptionService } from './payout-exception.service.js';
import type {
  FinancialExceptionCategory,
  FinancialExceptionSeverity,
  FinancialExceptionStatus,
} from './payout-exception.schema.js';
import type { PayoutRecoveryState, SuspensionScopeType } from './payout-recovery.schema.js';

const MAX_EVIDENCE_BYTES = 100 * 1024;

/** Public only as a transport endpoint: confirmation is impossible unless the provider verifier authenticates raw bytes. */
@Controller('api/v1/webhooks/payout')
export class PayoutEvidenceWebhookController {
  constructor(private readonly events: PayoutEventService) {}

  @Post(':providerId/:environment')
  @HttpCode(202)
  async receive(@Param('providerId') providerId: string, @Param('environment') environment: string,
    @Headers('content-type') contentType: string | undefined, @Req() request: RawBodyRequest<Request>) {
    if (!/^[a-zA-Z0-9._-]{1,80}$/.test(providerId) || !['SANDBOX', 'PRODUCTION'].includes(environment)) {
      throw new BadRequestException('Unsupported provider context.');
    }
    const rawBody = request.rawBody;
    if (!rawBody || rawBody.length === 0 || rawBody.length > MAX_EVIDENCE_BYTES || !contentType?.toLowerCase().startsWith('application/json')) {
      throw new BadRequestException('Provider evidence payload is invalid.');
    }
    return this.events.process({ providerId, environment, source: 'WEBHOOK', rawBody,
      headers: request.headers, receivedAt: new Date() });
  }
}

/** Manual enquiry is read-scoped to existing payout finance roles and never accepts a payment outcome from the caller. */
@Controller('api/v1/admin/payout-instructions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminPayoutEnquiryController {
  constructor(
    private readonly runtime: PayoutRuntimeService,
    @InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>,
    @InjectModel(PayoutEvidenceInbox.name) private readonly inbox: Model<PayoutEvidenceInboxDocument>,
    @Optional() private readonly fundingEvidence?: FundingEvidenceService,
    @Optional() @Inject(PAYOUT_PROVIDER) private readonly payoutProvider?: PayoutProvider,
    @Optional() @Inject(BENEFICIARY_VERIFICATION_PROVIDER) private readonly verificationProvider?: BeneficiaryVerificationProvider,
    @Optional() @Inject(PAYOUT_FUNDING_CONNECTIVITY) private readonly fundingConnectivity?: FundingConnectivityProvider,
    @Optional() @Inject(PAYOUT_STATEMENT_RECONCILIATION_PROVIDER) private readonly statementReconciliation?: PayoutStatementReconciliationProvider,
    @Optional() private readonly recovery?: PayoutRecoveryService,
    @Optional() private readonly acceptance?: PayoutAcceptanceService,
    @Optional() private readonly accounting?: PayoutAccountingService,
    @Optional() private readonly exceptions?: PayoutFinancialExceptionService,
    @Optional() @InjectModel(AdminCredential.name) private readonly adminCredentials?: Model<AdminCredentialDocument>,
  ) {}

  private async assertScopedDivision(user: CurrentUserPayload, divisionId?: string): Promise<string | undefined> {
    if (user.staffRole === StaffRole.SUPER_ADMIN) return divisionId;
    if (!divisionId) {
      throw new ForbiddenException('Service Location scope is required for non-Super-Admin queries.');
    }
    if (this.adminCredentials) {
      const cred = await this.adminCredentials.findOne({ userId: user.userId }).select('divisionId').lean().exec();
      if (!cred?.divisionId || String(cred.divisionId) !== divisionId) {
        throw new ForbiddenException('Outside assigned Service Location.');
      }
    }
    return divisionId;
  }

  @Get('overview')
  async overview(
    @CurrentUser() user: CurrentUserPayload,
    @Query('divisionId') divisionId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (user.staffRole !== StaffRole.SUPER_ADMIN && user.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Finance or Super Admin authorization is required.');
    }
    divisionId = await this.assertScopedDivision(user, divisionId);
    const instFilter: Record<string, unknown> = {};
    if (divisionId) instFilter.divisionId = divisionId;
    if (from || to) {
      instFilter.createdAt = {
        ...(from ? { $gte: new Date(from) } : {}),
        ...(to ? { $lte: new Date(to) } : {}),
      };
    }
    const rows = await this.instructions.find(instFilter).select('state amountPaise divisionId').lean().exec();
    const excRows = this.exceptions
      ? await this.exceptions.listExceptions(user, { divisionId })
      : [];

    const sumPaise = (list: typeof rows) => list.reduce((acc, r) => acc + Number(r.amountPaise || 0), 0);
    const confirmed = rows.filter((r) => r.state === 'SUCCESSFUL');
    const pending = rows.filter((r) =>
      ['COMMITTED_NOT_DISPATCHABLE', 'DISPATCH_ELIGIBLE', 'DISPATCH_CLAIMED', 'SUBMISSION_IN_PROGRESS', 'PROVIDER_ACCEPTED', 'PROCESSING', 'PENDING_CONFIRMATION'].includes(r.state),
    );
    const investigation = rows.filter((r) => r.state === 'UNKNOWN_OUTCOME' || r.state === 'RECONCILIATION_REQUIRED');
    const unsuccessful = rows.filter((r) => r.state === 'DEFINITIVELY_FAILED');
    const reversed = rows.filter((r) => r.state === 'REVERSED');

    const internalPostingExceptions = excRows.filter((e: any) => e.category === 'EXTERNAL_SUCCESS_INTERNAL_POSTING_PENDING' && e.status !== 'RESOLVED');
    const repaymentsUnderReview = excRows.filter((e: any) => e.status === 'AWAITING_APPROVAL' && (e.requestedRepaymentPaise || 0) > 0);
    const outstandingObligationPaise = excRows
      .filter((e: any) => e.status !== 'RESOLVED')
      .reduce((acc: number, e: any) => acc + Number(e.outstandingObligationPaise || 0), 0);

    return {
      scopeDivisionId: divisionId || 'ALL',
      counts: {
        totalInstructions: rows.length,
        confirmedCount: confirmed.length,
        pendingCount: pending.length,
        underInvestigationCount: investigation.length,
        unsuccessfulCount: unsuccessful.length,
        reversedCount: reversed.length,
        internalPostingExceptionCount: internalPostingExceptions.length,
        repaymentsUnderReviewCount: repaymentsUnderReview.length,
      },
      totalsPaise: {
        totalObligationsPaise: sumPaise(rows),
        confirmedPaise: sumPaise(confirmed),
        pendingPaise: sumPaise(pending),
        underInvestigationPaise: sumPaise(investigation),
        unsuccessfulPaise: sumPaise(unsuccessful),
        reversedPaise: sumPaise(reversed),
        outstandingCustomerObligationsPaise: outstandingObligationPaise,
      },
      // Authoritative bank balance is only reported when live funding evidence exists; never fabricated as zero.
      companyBankBalancePaise: null,
      companyBankBalanceAvailable: false,
    };
  }

  @Get()
  async listInstructions(
    @CurrentUser() user: CurrentUserPayload,
    @Query('divisionId') divisionId?: string,
    @Query('method') method?: 'UPI' | 'BANK_TRANSFER',
    @Query('state') state?: string,
    @Query('employeeProfileId') employeeProfileId?: string,
    @Query('pickupId') pickupId?: string,
    @Query('exceptionOnly') exceptionOnly?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page = '1',
    @Query('limit') limit = '25',
  ) {
    if (user.staffRole !== StaffRole.SUPER_ADMIN && user.staffRole !== StaffRole.ACCOUNTANT && user.staffRole !== StaffRole.DISPATCHER) {
      throw new ForbiddenException('Authorized admin role is required.');
    }
    divisionId = await this.assertScopedDivision(user, divisionId);
    const filter: Record<string, unknown> = {};
    if (divisionId) filter.divisionId = divisionId;
    if (method) filter.method = method;
    if (state) filter.state = state;
    if (employeeProfileId) filter.employeeProfileId = employeeProfileId;
    if (pickupId) filter.pickupId = pickupId;
    if (from || to) {
      filter.createdAt = {
        ...(from ? { $gte: new Date(from) } : {}),
        ...(to ? { $lte: new Date(to) } : {}),
      };
    }
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));
    const total = await this.instructions.countDocuments(filter).exec();
    const rows = await this.instructions
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .select('pickupId customerId employeeProfileId divisionId amountPaise currency method maskedDestination state providerId payoutProviderEnvironment providerPayoutReference providerOperationId confirmedAt createdAt updatedAt')
      .lean()
      .exec();
    const excRows = this.exceptions ? await this.exceptions.listExceptions(user, { divisionId }) : [];
    const excByInst = new Map<string, any>();
    for (const ex of excRows) {
      if ((ex as any).instructionId) excByInst.set(String((ex as any).instructionId), ex);
    }
    const items = rows
      .map((r) => {
        const exc = excByInst.get(String(r._id));
        return {
          ...r,
          hasException: Boolean(exc),
          exceptionId: exc ? String(exc._id) : null,
          exceptionStatus: exc ? exc.status : null,
        };
      })
      .filter((r) => (exceptionOnly === 'true' ? r.hasException : true));
    return { items, total, page: pageNum, limit: limitNum };
  }

  @Get('provider-readiness')
  providerReadiness(@CurrentUser() user: CurrentUserPayload) {
    if (user.staffRole !== StaffRole.SUPER_ADMIN && user.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Finance or Super Admin authorization is required.');
    }
    return inspectProviderReadiness(
      this.payoutProvider!,
      this.verificationProvider!,
      this.fundingConnectivity!,
      this.statementReconciliation!,
    );
  }

  @Get('acceptance-matrix')
  acceptanceMatrix(@CurrentUser() user: CurrentUserPayload) {
    return this.acceptance!.inspectCapabilityMatrix(user);
  }

  @Get('commercial-readiness')
  commercialReadiness(@CurrentUser() user: CurrentUserPayload) {
    return this.acceptance!.getCommercialBankingReadinessChecklist(user);
  }

  @Get('funding/evidence')
  listFundingEvidence(@CurrentUser() user: CurrentUserPayload) {
    return this.fundingEvidence!.listLatestEvidence(user);
  }

  @Get('funding/policies')
  listFundingPolicies(@CurrentUser() user: CurrentUserPayload) {
    return this.fundingEvidence!.listPolicies(user);
  }

  @Post('funding/policies')
  createFundingPolicy(@CurrentUser() user: CurrentUserPayload, @Body() body: UpsertFundingPolicyInput) {
    return this.fundingEvidence!.createApprovedPolicy(user, body);
  }

  @Post(':instructionId/status-enquiry')
  @HttpCode(200)
  async enquire(@Param('instructionId') instructionId: string, @CurrentUser() user: CurrentUserPayload) {
    if (!/^[a-f\d]{24}$/i.test(instructionId)) throw new BadRequestException('Invalid payment instruction.');
    const instruction = await this.instructions.findById(instructionId).select('_id divisionId').lean().exec();
    if (!instruction) throw new NotFoundException('Payment instruction not found.');
    if (user.staffRole !== 'SUPER_ADMIN') throw new ForbiddenException('Super Admin authorization is required for payout status enquiry.');
    const result = await this.runtime.recover(instructionId);
    const updated = await this.instructions.findById(instructionId).select('providerId payoutProviderEnvironment state providerPayoutReference confirmedAt divisionId').lean().exec();
    const evidence = await this.inbox.findOne({ instructionId }).sort({ createdAt: -1 })
      .select('source createdAt processingStatus lastErrorCode providerStatus conflictingEvidenceFingerprints').lean().exec();
    return { instructionId, providerId: updated?.providerId || null, environment: updated?.payoutProviderEnvironment || null,
      paymentState: updated?.state || result.state, evidenceSource: evidence?.source || null,
      lastTrustedEvidenceAt: evidence?.createdAt || null,
      confirmedAt: updated?.state === 'SUCCESSFUL' ? updated.confirmedAt || null : null,
      providerReference: updated?.providerPayoutReference || null,
      providerStatus: evidence?.providerStatus || null,
      conflictingEvidenceCount: evidence?.conflictingEvidenceFingerprints?.length || 0,
      reconciliationStatus: evidence?.processingStatus || null,
      financialPostingException: evidence?.lastErrorCode === 'INTERNAL_FINALIZATION_PENDING' };
  }

  @Get('recovery/queue')
  listRecoveryQueue(
    @CurrentUser() user: CurrentUserPayload,
    @Query('state') state?: PayoutRecoveryState,
    @Query('divisionId') divisionId?: string,
  ) {
    return this.recovery!.listRecoveryQueue(user, state, divisionId);
  }

  @Post('recovery/policies')
  createRetryPolicy(
    @CurrentUser() user: CurrentUserPayload,
    @Body()
    body: {
      providerId: string;
      providerEnvironment: 'SANDBOX' | 'PRODUCTION';
      method: 'UPI' | 'BANK_TRANSFER';
      merchantContext?: string;
      effectiveFrom?: Date | null;
      effectiveTo?: Date | null;
      createdBy?: string | null;
      providerSupportsSameOperationRetry: boolean;
      idempotencyWindowMs: number;
      maxSubmissionRetries: number;
      maxStatusEnquiryAttempts: number;
      baseBackoffMs: number;
      maxBackoffMs: number;
      jitterRatio: number;
      allowControlledReplacementReview: boolean;
    },
  ) {
    return this.recovery!.createApprovedRetryPolicy(user, body);
  }

  @Post('recovery/policies/:policyId/revoke')
  @HttpCode(200)
  revokeRetryPolicy(
    @CurrentUser() user: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { reason: string },
  ) {
    return this.recovery!.revokeRetryPolicy(user, policyId, body.reason);
  }

  @Post('recovery/:recoveryId/investigate')
  @HttpCode(200)
  investigateRecovery(
    @CurrentUser() user: CurrentUserPayload,
    @Param('recoveryId') recoveryId: string,
    @Body() body: { action: 'OPEN' | 'ESCALATE' | 'CLOSE'; notes: string },
  ) {
    return this.recovery!.investigateRecovery(user, recoveryId, body.action, body.notes);
  }

  @Post('recovery/:recoveryId/request-replacement')
  @HttpCode(200)
  requestReplacement(
    @CurrentUser() user: CurrentUserPayload,
    @Param('recoveryId') recoveryId: string,
    @Body() body: { evidenceReference: string; reason: string },
  ) {
    return this.recovery!.requestControlledReplacement(user, recoveryId, body.evidenceReference, body.reason);
  }

  @Post('recovery/:recoveryId/approve-replacement')
  @HttpCode(200)
  approveReplacement(
    @CurrentUser() user: CurrentUserPayload,
    @Param('recoveryId') recoveryId: string,
    @Body() body: { reason: string; evidenceReference?: string },
  ) {
    return this.recovery!.approveControlledReplacement(user, recoveryId, body.reason, body.evidenceReference);
  }

  @Post('recovery/:recoveryId/reject-replacement')
  @HttpCode(200)
  rejectReplacement(
    @CurrentUser() user: CurrentUserPayload,
    @Param('recoveryId') recoveryId: string,
    @Body() body: { reason: string },
  ) {
    return this.recovery!.rejectControlledReplacement(user, recoveryId, body.reason);
  }

  @Post('recovery/:recoveryId/clear-dr-hold')
  @HttpCode(200)
  clearDrHold(
    @CurrentUser() user: CurrentUserPayload,
    @Param('recoveryId') recoveryId: string,
    @Body() body: { notes: string; evidenceReference: string },
  ) {
    return this.recovery!.clearDisasterRecoveryHold(user, recoveryId, body.notes, body.evidenceReference);
  }

  @Post('recovery/run-due')
  @HttpCode(200)
  runDueRecovery(@CurrentUser() user: CurrentUserPayload) {
    if (user.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required.');
    }
    return this.runtime.runRecoveryBatch();
  }

  @Get('suspensions')
  listSuspensions(@CurrentUser() user: CurrentUserPayload, @Query('activeOnly') activeOnly?: string) {
    return this.recovery?.listSuspensions(user, activeOnly === 'true');
  }

  @Post('suspensions')
  @HttpCode(200)
  suspendScope(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { scopeType: SuspensionScopeType; scopeKey: string; reason: string },
  ) {
    return this.recovery!.suspendScope(user, body.scopeType, body.scopeKey, body.reason);
  }

  @Post('suspensions/resume')
  @HttpCode(200)
  resumeScope(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { scopeType: SuspensionScopeType; scopeKey: string; reason: string },
  ) {
    return this.recovery!.resumeScope(user, body.scopeType, body.scopeKey, body.reason);
  }

  @Post('accounting/policies')
  createAccountingPolicy(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.accounting!.proposePolicy(user, body);
  }

  @Post('accounting/policies/propose')
  proposeAccountingPolicy(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.accounting!.proposePolicy(user, body);
  }

  @Get('accounting/policies')
  listAccountingPolicies(
    @CurrentUser() user: CurrentUserPayload,
    @Query('status') status?: string,
    @Query('providerId') providerId?: string,
  ) {
    return this.accounting!.listPolicies(user, { status, providerId });
  }

  @Post('accounting/policies/:policyId/approve')
  @HttpCode(200)
  approveAccountingPolicy(@CurrentUser() user: CurrentUserPayload, @Param('policyId') policyId: string) {
    return this.accounting!.approveProposedPolicy(user, policyId);
  }

  @Post('accounting/policies/:policyId/reject')
  @HttpCode(200)
  rejectAccountingPolicy(
    @CurrentUser() user: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { reason: string },
  ) {
    return this.accounting!.rejectProposedPolicy(user, policyId, body.reason);
  }

  @Post('accounting/policies/:policyId/revoke')
  @HttpCode(200)
  revokeAccountingPolicy(
    @CurrentUser() user: CurrentUserPayload,
    @Param('policyId') policyId: string,
    @Body() body: { reason: string },
  ) {
    return this.accounting!.revokePolicy(user, policyId, body.reason);
  }

  @Post('accounting/funding-transfers')
  postFundingTransfer(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.accounting!.postFundingTransfer(user, body);
  }

  @Post('accounting/bank-settlements')
  postBankSettlement(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.accounting!.postBankSettlement(user, body);
  }

  @Post('accounting/provider-fees')
  postProviderFee(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.accounting!.postProviderFee(user, body);
  }

  @Post('accounting/verification-charges')
  postVerificationCharge(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.accounting!.postVerificationChargeOrRefund(user, body);
  }

  @Get('accounting/pickups/:pickupId')
  getPickupAccountingSummary(
    @CurrentUser() user: CurrentUserPayload,
    @Param('pickupId') pickupId: string,
    @Query('divisionId') divisionId?: string,
  ) {
    return this.accounting!.getAdminFinancialSummary(user, pickupId, divisionId);
  }

  @Get('accounting/postings')
  listAccountingPostings(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string) {
    return this.accounting!.listFinancialPostings(user, divisionId);
  }

  @Post('accounting/provider-fee-refunds')
  postProviderFeeRefund(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.accounting!.postProviderFeeRefund(user, body);
  }

  @Get('exceptions')
  listExceptions(
    @CurrentUser() user: CurrentUserPayload,
    @Query('divisionId') divisionId?: string,
    @Query('category') category?: FinancialExceptionCategory,
    @Query('status') status?: FinancialExceptionStatus,
    @Query('severity') severity?: FinancialExceptionSeverity,
  ) {
    return this.exceptions!.listExceptions(user, { divisionId, category, status, severity });
  }

  @Get('exceptions/:exceptionId')
  getExceptionDetails(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Query('divisionId') divisionId?: string,
  ) {
    return this.exceptions!.getExceptionDetails(user, exceptionId, divisionId);
  }

  @Post('exceptions/:exceptionId/investigate')
  @HttpCode(200)
  investigateException(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: { notes: string; divisionId?: string },
  ) {
    return this.exceptions!.investigateException(user, exceptionId, body.notes, body.divisionId);
  }

  @Post('exceptions/:exceptionId/escalate')
  @HttpCode(200)
  escalateException(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: { severity: FinancialExceptionSeverity; reason: string },
  ) {
    return this.exceptions!.escalateException(user, exceptionId, body.severity, body.reason);
  }

  @Post('exceptions/:exceptionId/assign')
  @HttpCode(200)
  assignExceptionInvestigator(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: { investigatorId: string; divisionId?: string },
  ) {
    return this.exceptions!.assignInvestigator(user, exceptionId, body.investigatorId, body.divisionId);
  }

  @Post('exceptions/:exceptionId/funds-return')
  @HttpCode(200)
  recordFundsReturn(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: any,
  ) {
    return this.exceptions!.recordFundsReturn(user, exceptionId, body);
  }

  @Post('exceptions/:exceptionId/compensation/propose')
  @HttpCode(200)
  proposeCompensation(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: any,
  ) {
    return this.exceptions!.proposeCompensation(user, exceptionId, body);
  }

  @Post('exceptions/:exceptionId/compensation/approve')
  @HttpCode(200)
  approveCompensation(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: { notes: string },
  ) {
    return this.exceptions!.approveAndPostCompensation(user, exceptionId, body.notes);
  }

  @Post('exceptions/:exceptionId/repayment/request')
  @HttpCode(200)
  requestControlledRepayment(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: any,
  ) {
    return this.exceptions!.requestControlledRepayment(user, exceptionId, body);
  }

  @Post('exceptions/:exceptionId/repayment/approve')
  @HttpCode(200)
  approveControlledRepayment(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: { reason: string },
  ) {
    return this.exceptions!.approveControlledRepayment(user, exceptionId, body.reason);
  }

  @Post('exceptions/:exceptionId/repayment/reject')
  @HttpCode(200)
  rejectControlledRepayment(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: { reason: string },
  ) {
    return this.exceptions!.rejectControlledRepayment(user, exceptionId, body.reason);
  }

  @Post('exceptions/:exceptionId/close')
  @HttpCode(200)
  closeException(
    @CurrentUser() user: CurrentUserPayload,
    @Param('exceptionId') exceptionId: string,
    @Body() body: { notes: string },
  ) {
    return this.exceptions!.closeException(user, exceptionId, body.notes);
  }

  @Get(':instructionId')
  async getInstructionDetails(
    @CurrentUser() user: CurrentUserPayload,
    @Param('instructionId') instructionId: string,
    @Query('divisionId') divisionId?: string,
  ) {
    if (!/^[a-f\d]{24}$/i.test(instructionId)) {
      throw new BadRequestException('Invalid payment instruction.');
    }
    const inst = await this.instructions
      .findById(instructionId)
      .select('pickupId settlementId authorizationId reservationId customerId employeeProfileId divisionId amountPaise currency method maskedDestination state providerId payoutProviderId payoutProviderEnvironment providerOperationId providerPayoutReference confirmedAt createdAt updatedAt')
      .lean()
      .exec();
    if (!inst) throw new NotFoundException('Payment instruction not found.');
    if (user.staffRole !== StaffRole.SUPER_ADMIN && divisionId && String(inst.divisionId) !== divisionId) {
      throw new ForbiddenException('Cross-location payment detail access is prohibited.');
    }
    const inboxRows = await this.inbox
      .find({ instructionId })
      .sort({ createdAt: 1 })
      .select('source providerStatus outcome evidenceReference authenticationResult processingStatus lastErrorCode createdAt')
      .lean()
      .exec();
    const isFinance = user.staffRole === StaffRole.SUPER_ADMIN || user.staffRole === StaffRole.ACCOUNTANT;
    const postings = isFinance && this.accounting
      ? (await this.accounting.listFinancialPostings(user, String(inst.divisionId))).filter(
          (p: any) => String(p.instructionId || '') === instructionId,
        )
      : null;
    return {
      pickupInfo: {
        pickupId: String(inst.pickupId),
        customerId: String(inst.customerId),
        employeeProfileId: String(inst.employeeProfileId),
        divisionId: String(inst.divisionId),
        amountPaise: inst.amountPaise,
        currency: inst.currency,
      },
      paymentInfo: {
        instructionId: String(inst._id),
        method: inst.method,
        maskedDestination: inst.maskedDestination,
        state: inst.state,
        providerId: inst.providerId || inst.payoutProviderId || null,
        providerEnvironment: inst.payoutProviderEnvironment || null,
        providerOperationId: inst.providerOperationId || null,
        providerPayoutReference: inst.providerPayoutReference || null,
        confirmedAt: inst.state === 'SUCCESSFUL' ? inst.confirmedAt || null : null,
      },
      financialInfo: isFinance
        ? {
            originalObligationPaise: inst.amountPaise,
            postings,
          }
        : null,
      timeline: inboxRows.map((ev: any) => ({
        timestamp: ev.createdAt,
        source: ev.source,
        providerStatus: ev.providerStatus,
        outcome: ev.outcome,
        authenticationResult: ev.authenticationResult,
        processingStatus: ev.processingStatus,
        evidenceReference: ev.evidenceReference,
        lastErrorCode: ev.lastErrorCode || null,
      })),
    };
  }
}
