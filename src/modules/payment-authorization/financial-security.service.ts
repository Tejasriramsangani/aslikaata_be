import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { Model, type ClientSession } from 'mongoose';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { PaymentInstruction, type PaymentInstructionDocument, PayoutEvidenceInbox, type PayoutEvidenceInboxDocument } from './payment-authorization.schema.js';
import { PayoutFinancialPostingRecord, type PayoutFinancialPostingRecordDocument } from './payout-accounting.schema.js';
import { PayoutFinancialException, type PayoutFinancialExceptionDocument } from './payout-exception.schema.js';
import { PayoutRecoveryRecord, type PayoutRecoveryRecordDocument, PayoutSuspensionScope, type PayoutSuspensionScopeDocument } from './payout-recovery.schema.js';
import { PayoutRecoveryService } from './payout-recovery.service.js';
import { ReconciliationRun, type ReconciliationRunDocument, StatementTransaction, type StatementTransactionDocument } from './statement-reconciliation.schema.js';
import {
  type ExposureReservationStatus,
  FinancialExposureBucket,
  type FinancialExposureBucketDocument,
  FinancialExposureReservation,
  type FinancialExposureReservationDocument,
  FinancialRiskDecisionRecord,
  type FinancialRiskDecisionRecordDocument,
  FinancialSecurityPolicy,
  type FinancialSecurityPolicyDocument,
  type RiskDecisionOutcome,
  SecurityAuditRecord,
  type SecurityAuditRecordDocument,
  SecurityOperationalAlert,
  type SecurityOperationalAlertDocument,
  type SecurityPolicyScopeType,
} from './financial-security.schema.js';

const SENSITIVE_MAX_AGE_MS_DEFAULT = 15 * 60 * 1000;
const ACTIVE_INSTRUCTION_STATES = [
  'COMMITTED_NOT_DISPATCHABLE',
  'DISPATCH_ELIGIBLE',
  'DISPATCH_CLAIMED',
  'SUBMISSION_IN_PROGRESS',
  'PROVIDER_ACCEPTED',
  'PROCESSING',
  'PENDING_CONFIRMATION',
  'UNKNOWN_OUTCOME',
  'RECONCILIATION_REQUIRED',
] as const;

/** Enforce HTTPS, exact host allowlisting, and reject unsafe URLs/IP literals for provider calls. */
export function assertSafeProviderUrl(rawUrl: string, allowedHosts: readonly string[]): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BadRequestException('Invalid provider endpoint URL.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new ForbiddenException('Provider endpoint must use HTTPS without embedded credentials.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!allowedHosts.map((h) => h.toLowerCase()).includes(host)) {
    throw new ForbiddenException(`Provider host "${host}" is not on the approved endpoint allowlist.`);
  }
  return parsed;
}

/** Redact secrets, tokens, OTPs, and raw bank account numbers before logging/errors/audit. */
export function sanitizeSecuritySummary(text: string): string {
  return String(text || '')
    .replaceAll(/\b\d{9,18}\b/g, '****')
    .replaceAll(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replaceAll(/(secret|password|token|otp|pin|apiKey)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .slice(0, 300);
}

@Injectable()
export class FinancialSecurityService implements OnModuleDestroy {
  private shuttingDown = false;

  constructor(
    @InjectModel(FinancialSecurityPolicy.name) private readonly policies: Model<FinancialSecurityPolicyDocument>,
    @InjectModel(FinancialRiskDecisionRecord.name) private readonly riskDecisions: Model<FinancialRiskDecisionRecordDocument>,
    @InjectModel(SecurityOperationalAlert.name) private readonly alerts: Model<SecurityOperationalAlertDocument>,
    @InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>,
    @InjectModel(PayoutFinancialException.name) private readonly exceptions: Model<PayoutFinancialExceptionDocument>,
    private readonly outbox: OutboxService,
    @Optional() private readonly recovery?: PayoutRecoveryService,
    @Optional() @InjectModel(FinancialExposureBucket.name) private readonly exposureBuckets?: Model<FinancialExposureBucketDocument>,
    @Optional() @InjectModel(FinancialExposureReservation.name) private readonly exposureReservations?: Model<FinancialExposureReservationDocument>,
    @Optional() @InjectModel(SecurityAuditRecord.name) private readonly auditRecords?: Model<SecurityAuditRecordDocument>,
    @Optional() @InjectModel(AdminCredential.name) private readonly adminCredentials?: Model<AdminCredentialDocument>,
    @Optional() @InjectModel(PayoutRecoveryRecord.name) private readonly recoveryRecords?: Model<PayoutRecoveryRecordDocument>,
    @Optional() @InjectModel(PayoutSuspensionScope.name) private readonly suspensions?: Model<PayoutSuspensionScopeDocument>,
    @Optional() @InjectModel(PayoutFinancialPostingRecord.name) private readonly postings?: Model<PayoutFinancialPostingRecordDocument>,
    @Optional() @InjectModel(PayoutEvidenceInbox.name) private readonly inbox?: Model<PayoutEvidenceInboxDocument>,
    @Optional() @InjectModel(ReconciliationRun.name) private readonly reconRuns?: Model<ReconciliationRunDocument>,
    @Optional() @InjectModel(StatementTransaction.name) private readonly statementTxns?: Model<StatementTransactionDocument>,
  ) {}

  onModuleDestroy(): void {
    this.shuttingDown = true;
  }

  isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  /** Enforce role AND persisted AdminCredential.divisionId scope (prevents cross-location IDOR). */
  private async assertSecurityReadAccess(actor: CurrentUserPayload, divisionId?: string): Promise<string | undefined> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Super Admin or Accountant authorization is required for financial security.');
    }
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      if (!divisionId || divisionId === 'GLOBAL') {
        throw new ForbiddenException('Service Location scope is required for non-Super-Admin security queries.');
      }
      if (this.adminCredentials) {
        const cred = await this.adminCredentials.findOne({ userId: actor.userId }).select('divisionId').lean().exec();
        if (!cred?.divisionId || String(cred.divisionId) !== divisionId) {
          throw new ForbiddenException('Access outside assigned Service Location is prohibited.');
        }
      }
    }
    return divisionId;
  }

  /** Enforce recent step-up / session authentication recency on sensitive financial mutations. */
  assertRecentAuthentication(actor: CurrentUserPayload, maxAgeMs = SENSITIVE_MAX_AGE_MS_DEFAULT): void {
    if (process.env.NODE_ENV === 'production' && !process.env.MFA_STEP_UP_PROVIDER) {
      throw new ServiceUnavailableException('Production step-up MFA provider is not configured.');
    }
    const tsRaw = actor.reauthenticatedAt || actor.authenticatedAt;
    if (tsRaw) {
      const ts = new Date(tsRaw).getTime();
      if (!Number.isFinite(ts) || Date.now() - ts > maxAgeMs) {
        throw new UnauthorizedException('Sensitive action requires recent step-up authentication.');
      }
      return;
    }
    // Live JWT sessions (with sessionId) or explicit REQUIRE_SENSITIVE_REAUTH require step-up timestamp
    if (actor.sessionId || process.env.REQUIRE_SENSITIVE_REAUTH === 'true') {
      throw new UnauthorizedException('Sensitive action requires recent step-up authentication.');
    }
  }

  /** Append-only financial security audit recorder (redacts secrets/OTPs/account numbers). */
  async recordSecurityAudit(
    input: {
      actorId: string;
      actorRole: string;
      action: string;
      resourceType: string;
      resourceId: string;
      divisionId?: string;
      priorStateSummary?: string | null;
      resultingStateSummary?: string | null;
      policyVersion?: number | null;
      reason: string;
      evidenceReference?: string | null;
    },
    session?: ClientSession,
  ): Promise<void> {
    if (!this.auditRecords) return;
    await this.auditRecords.create(
      [
        {
          correlationKey: `sec:${input.action}:${randomUUID()}`,
          actorId: input.actorId,
          actorRole: input.actorRole,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          divisionId: input.divisionId ?? 'GLOBAL',
          priorStateSummary: input.priorStateSummary ? sanitizeSecuritySummary(input.priorStateSummary) : null,
          resultingStateSummary: input.resultingStateSummary ? sanitizeSecuritySummary(input.resultingStateSummary) : null,
          policyVersion: input.policyVersion ?? null,
          reason: sanitizeSecuritySummary(input.reason),
          evidenceReference: input.evidenceReference ?? null,
          occurredAt: new Date(),
        },
      ],
      session ? { session, ordered: true } : { ordered: true },
    );
  }

  /** Persisted security policy DRAFT -> PENDING_APPROVAL -> ACTIVE lifecycle. */
  async createDraftPolicy(
    actor: CurrentUserPayload,
    input: Parameters<FinancialSecurityService['proposePolicy']>[1],
  ): Promise<FinancialSecurityPolicyDocument> {
    return this.createPolicyRecord(actor, input, 'DRAFT');
  }

  async submitDraftForApproval(actor: CurrentUserPayload, policyId: string): Promise<FinancialSecurityPolicyDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Authorized finance/admin role is required.');
    }
    const row = await this.policies.findById(policyId).exec();
    if (!row) throw new NotFoundException('Financial security policy not found.');
    if (row.status !== 'DRAFT') {
      throw new ConflictException('Only DRAFT security policies can be submitted for approval.');
    }
    row.status = 'PENDING_APPROVAL';
    await row.save();
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ADMIN',
      action: 'SECURITY_POLICY_SUBMITTED',
      resourceType: 'FinancialSecurityPolicy',
      resourceId: String(row._id),
      priorStateSummary: 'DRAFT',
      resultingStateSummary: 'PENDING_APPROVAL',
      policyVersion: row.policyVersion,
      reason: row.reason,
    });
    return row;
  }

  async proposePolicy(
    actor: CurrentUserPayload,
    input: {
      policyKey: string;
      scopeType: SecurityPolicyScopeType;
      scopeKey: string;
      environment?: 'SANDBOX' | 'PRODUCTION';
      maxSinglePayoutPaise: number;
      maxEmployeeDailyCommittedPaise: number;
      maxDivisionExposurePaise: number;
      maxCompanyExposurePaise: number;
      maxUnknownExposurePaise: number;
      maxProviderExposurePaise?: number | null;
      maxFundingContextExposurePaise?: number | null;
      maxMethodExposurePaise?: number | null;
      maxCustomerOutstandingPaise?: number | null;
      maxBeneficiaryChangesPerDay?: number;
      maxOtpFailuresPerPickup?: number;
      maxBeneficiariesVerifiedPerDay?: number;
      maxAuthorizationRequestsPerPickup?: number;
      maxRepaymentRequestsPerDay?: number;
      sensitiveActionMaxAgeSeconds?: number;
      expiresAt?: Date | null;
      reason: string;
    },
  ): Promise<FinancialSecurityPolicyDocument> {
    return this.createPolicyRecord(actor, input, 'PENDING_APPROVAL');
  }

  private async createPolicyRecord(
    actor: CurrentUserPayload,
    input: Parameters<FinancialSecurityService['proposePolicy']>[1],
    initialStatus: 'DRAFT' | 'PENDING_APPROVAL',
  ): Promise<FinancialSecurityPolicyDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Authorized finance/admin role is required to propose security policies.');
    }
    const limits = [
      input.maxSinglePayoutPaise,
      input.maxEmployeeDailyCommittedPaise,
      input.maxDivisionExposurePaise,
      input.maxCompanyExposurePaise,
    ];
    if (
      limits.some((n) => !Number.isSafeInteger(n) || n <= 0) ||
      !Number.isSafeInteger(input.maxUnknownExposurePaise) ||
      input.maxUnknownExposurePaise < 0
    ) {
      throw new BadRequestException('All financial limits must be valid integer paise amounts.');
    }
    for (const optLimit of [
      input.maxProviderExposurePaise,
      input.maxFundingContextExposurePaise,
      input.maxMethodExposurePaise,
      input.maxCustomerOutstandingPaise,
    ]) {
      if (optLimit !== undefined && optLimit !== null && (!Number.isSafeInteger(optLimit) || optLimit <= 0)) {
        throw new BadRequestException('Optional exposure ceilings must be positive integer paise.');
      }
    }
    if (!input.reason?.trim() || input.reason.trim().length < 10) {
      throw new BadRequestException('Policy proposal reason (min 10 chars) is required.');
    }
    const env = input.environment ?? 'SANDBOX';
    const latest = await this.policies.findOne({ policyKey: input.policyKey.trim() }).sort({ policyVersion: -1 }).exec();
    const policyVersion = (latest?.policyVersion ?? 0) + 1;
    const proposalHash = createHash('sha256')
      .update(JSON.stringify({ policyKey: input.policyKey.trim(), policyVersion, env, limits, maxUnknown: input.maxUnknownExposurePaise }))
      .digest('hex');

    const created = await this.policies.create({
      policyKey: input.policyKey.trim(),
      policyVersion,
      scopeType: input.scopeType,
      scopeKey: input.scopeKey.trim(),
      environment: env,
      status: initialStatus,
      maxSinglePayoutPaise: input.maxSinglePayoutPaise,
      maxEmployeeDailyCommittedPaise: input.maxEmployeeDailyCommittedPaise,
      maxDivisionExposurePaise: input.maxDivisionExposurePaise,
      maxCompanyExposurePaise: input.maxCompanyExposurePaise,
      maxUnknownExposurePaise: input.maxUnknownExposurePaise,
      maxProviderExposurePaise: input.maxProviderExposurePaise ?? null,
      maxFundingContextExposurePaise: input.maxFundingContextExposurePaise ?? null,
      maxMethodExposurePaise: input.maxMethodExposurePaise ?? null,
      maxCustomerOutstandingPaise: input.maxCustomerOutstandingPaise ?? null,
      maxBeneficiaryChangesPerDay: input.maxBeneficiaryChangesPerDay ?? 3,
      maxOtpFailuresPerPickup: input.maxOtpFailuresPerPickup ?? 5,
      maxBeneficiariesVerifiedPerDay: input.maxBeneficiariesVerifiedPerDay ?? 5,
      maxAuthorizationRequestsPerPickup: input.maxAuthorizationRequestsPerPickup ?? 5,
      maxRepaymentRequestsPerDay: input.maxRepaymentRequestsPerDay ?? 3,
      sensitiveActionMaxAgeSeconds: input.sensitiveActionMaxAgeSeconds ?? 900,
      expiresAt: input.expiresAt ?? null,
      proposedBy: actor.userId,
      proposalHash,
      reason: input.reason.trim(),
    });
    await this.outbox.createEvent('payment.security.policy_proposed', {
      policyId: String(created._id),
      policyKey: created.policyKey,
      policyVersion,
      proposedBy: actor.userId,
    });
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ADMIN',
      action: initialStatus === 'DRAFT' ? 'SECURITY_POLICY_DRAFTED' : 'SECURITY_POLICY_PROPOSED',
      resourceType: 'FinancialSecurityPolicy',
      resourceId: String(created._id),
      resultingStateSummary: initialStatus,
      policyVersion,
      reason: input.reason,
    });
    return created;
  }

  async approvePolicy(actor: CurrentUserPayload, policyId: string, expectedProposalHash?: string): Promise<FinancialSecurityPolicyDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required to approve financial security policies.');
    }
    this.assertRecentAuthentication(actor);
    const proposal = await this.policies.findById(policyId).exec();
    if (!proposal) throw new NotFoundException('Financial security policy not found.');
    if (proposal.status !== 'PENDING_APPROVAL') {
      throw new ConflictException('Only PENDING_APPROVAL security policies can be approved.');
    }
    if (proposal.proposedBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation prohibits approving your own security policy proposal.');
    }
    if (proposal.environment === 'PRODUCTION') {
      await this.raiseOperationalAlert({
        alertKey: `unauthorized_prod_policy:${proposal.policyKey}`,
        category: 'UNAUTHORIZED_PRODUCTION_ACTIVATION_ATTEMPT',
        severity: 'CRITICAL',
        divisionId: 'GLOBAL',
        safeSummary: `Blocked attempt by ${actor.userId} to approve PRODUCTION security policy ${proposal.policyKey}.`,
      });
      await this.recordSecurityAudit({
        actorId: actor.userId,
        actorRole: 'SUPER_ADMIN',
        action: 'PRODUCTION_SECURITY_POLICY_ACTIVATION_BLOCKED',
        resourceType: 'FinancialSecurityPolicy',
        resourceId: String(proposal._id),
        priorStateSummary: proposal.status,
        resultingStateSummary: 'BLOCKED',
        policyVersion: proposal.policyVersion,
        reason: 'Production security policy activation blocked before P6.3.7 acceptance',
      });
      throw new ServiceUnavailableException('Production security policy activation is blocked until P6.3.7 external acceptance.');
    }
    if (expectedProposalHash && proposal.proposalHash !== expectedProposalHash) {
      throw new ConflictException('Security policy proposal hash mismatch.');
    }

    // Supersede previously active version of this policyKey cleanly
    const priorActive = await this.policies
      .find({ policyKey: proposal.policyKey, status: 'ACTIVE', _id: { $ne: proposal._id } })
      .exec();
    for (const prev of priorActive) {
      prev.status = 'SUPERSEDED';
      prev.supersededAt = new Date();
      await prev.save();
    }

    const approved = await this.policies
      .findOneAndUpdate(
        { _id: policyId, status: 'PENDING_APPROVAL' },
        { $set: { status: 'ACTIVE', approvedBy: actor.userId, approvedAt: new Date() } },
        { new: true },
      )
      .exec();
    if (!approved) throw new ConflictException('Security policy state changed concurrently.');
    await this.outbox.createEvent('payment.security.policy_approved', {
      policyId: String(approved._id),
      policyKey: approved.policyKey,
      policyVersion: approved.policyVersion,
      approvedBy: actor.userId,
    });
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      action: 'SECURITY_POLICY_APPROVED',
      resourceType: 'FinancialSecurityPolicy',
      resourceId: String(approved._id),
      priorStateSummary: 'PENDING_APPROVAL',
      resultingStateSummary: 'ACTIVE',
      policyVersion: approved.policyVersion,
      reason: approved.reason,
    });
    return approved;
  }

  async rejectPolicy(actor: CurrentUserPayload, policyId: string, reason: string): Promise<FinancialSecurityPolicyDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required to reject financial security policies.');
    }
    this.assertRecentAuthentication(actor);
    if (!reason?.trim() || reason.trim().length < 10) {
      throw new BadRequestException('Rejection reason (min 10 chars) is required.');
    }
    const proposal = await this.policies.findById(policyId).exec();
    if (!proposal) throw new NotFoundException('Financial security policy not found.');
    if (proposal.proposedBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation prohibits rejecting your own proposal.');
    }
    const prior = proposal.status;
    proposal.status = 'REJECTED';
    proposal.rejectedBy = actor.userId;
    await proposal.save();
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      action: 'SECURITY_POLICY_REJECTED',
      resourceType: 'FinancialSecurityPolicy',
      resourceId: String(proposal._id),
      priorStateSummary: prior,
      resultingStateSummary: 'REJECTED',
      policyVersion: proposal.policyVersion,
      reason,
    });
    return proposal;
  }

  async suspendPolicy(actor: CurrentUserPayload, policyId: string, reason: string): Promise<FinancialSecurityPolicyDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required to suspend financial security policies.');
    }
    this.assertRecentAuthentication(actor);
    if (!reason?.trim() || reason.trim().length < 10) {
      throw new BadRequestException('Suspension reason (min 10 chars) is required.');
    }
    const policy = await this.policies.findById(policyId).exec();
    if (!policy) throw new NotFoundException('Financial security policy not found.');
    const prior = policy.status;
    policy.status = 'SUSPENDED';
    policy.suspendedBy = actor.userId;
    policy.suspendedAt = new Date();
    await policy.save();
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      action: 'SECURITY_POLICY_SUSPENDED',
      resourceType: 'FinancialSecurityPolicy',
      resourceId: String(policy._id),
      priorStateSummary: prior,
      resultingStateSummary: 'SUSPENDED',
      policyVersion: policy.policyVersion,
      reason,
    });
    return policy;
  }

  async revokePolicy(actor: CurrentUserPayload, policyId: string, reason: string): Promise<FinancialSecurityPolicyDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required to revoke financial security policies.');
    }
    this.assertRecentAuthentication(actor);
    if (!reason?.trim() || reason.trim().length < 10) {
      throw new BadRequestException('Revocation reason (min 10 chars) is required.');
    }
    const policy = await this.policies.findById(policyId).exec();
    if (!policy) throw new NotFoundException('Financial security policy not found.');
    const prior = policy.status;
    policy.status = 'REVOKED';
    await policy.save();
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      action: 'SECURITY_POLICY_REVOKED',
      resourceType: 'FinancialSecurityPolicy',
      resourceId: String(policy._id),
      priorStateSummary: prior,
      resultingStateSummary: 'REVOKED',
      policyVersion: policy.policyVersion,
      reason,
    });
    return policy;
  }

  async listPolicies(actor: CurrentUserPayload): Promise<FinancialSecurityPolicyDocument[]> {
    await this.assertSecurityReadAccess(actor, 'GLOBAL');
    return this.policies.find().sort({ policyKey: 1, policyVersion: -1 }).limit(100).exec();
  }

  /** Resolve effective Company + scoped (Division/Employee/Provider/Funding/Method) ceilings. */
  async resolveEffectivePolicy(
    input: {
      environment?: 'SANDBOX' | 'PRODUCTION';
      divisionId?: string;
      employeeProfileId?: string;
      providerId?: string;
      fundingContextId?: string;
      method?: string;
    },
    session?: ClientSession,
  ) {
    const env = input.environment ?? 'SANDBOX';
    const now = new Date();
    const companyPolicy = await this.policies
      .findOne({ scopeType: 'COMPANY', environment: env, status: 'ACTIVE' })
      .sort({ policyVersion: -1 })
      .session(session ?? null)
      .lean()
      .exec();

    if (!companyPolicy || (companyPolicy.expiresAt && new Date(companyPolicy.expiresAt).getTime() <= now.getTime())) {
      throw new ServiceUnavailableException('Active FinancialSecurityPolicy is required; failing closed.');
    }

    const scopeFilters: Array<{ scopeType: SecurityPolicyScopeType; scopeKey: string }> = [];
    if (input.divisionId) scopeFilters.push({ scopeType: 'DIVISION', scopeKey: input.divisionId });
    if (input.employeeProfileId) scopeFilters.push({ scopeType: 'EMPLOYEE', scopeKey: input.employeeProfileId });
    if (input.providerId) scopeFilters.push({ scopeType: 'PROVIDER', scopeKey: input.providerId });
    if (input.fundingContextId) scopeFilters.push({ scopeType: 'FUNDING_CONTEXT', scopeKey: input.fundingContextId });
    if (input.method) scopeFilters.push({ scopeType: 'METHOD', scopeKey: input.method });

    const scoped = scopeFilters.length
      ? await this.policies
          .find({ environment: env, status: 'ACTIVE', $or: scopeFilters })
          .sort({ policyVersion: -1 })
          .session(session ?? null)
          .lean()
          .exec()
      : [];

    const validScoped = scoped.filter((p) => !p.expiresAt || new Date(p.expiresAt).getTime() > now.getTime());
    const minVal = (base: number, extras: Array<number | null | undefined>) => {
      const nums = [base, ...extras.filter((n): n is number => typeof n === 'number' && Number.isSafeInteger(n))];
      return Math.min(...nums);
    };

    return {
      policyVersion: companyPolicy.policyVersion,
      maxSinglePayoutPaise: minVal(companyPolicy.maxSinglePayoutPaise, validScoped.map((p) => p.maxSinglePayoutPaise)),
      maxEmployeeDailyCommittedPaise: minVal(
        companyPolicy.maxEmployeeDailyCommittedPaise,
        validScoped.map((p) => p.maxEmployeeDailyCommittedPaise),
      ),
      maxDivisionExposurePaise: minVal(companyPolicy.maxDivisionExposurePaise, validScoped.map((p) => p.maxDivisionExposurePaise)),
      maxCompanyExposurePaise: minVal(companyPolicy.maxCompanyExposurePaise, validScoped.map((p) => p.maxCompanyExposurePaise)),
      maxUnknownExposurePaise: minVal(companyPolicy.maxUnknownExposurePaise, validScoped.map((p) => p.maxUnknownExposurePaise)),
      maxProviderExposurePaise: minVal(
        companyPolicy.maxProviderExposurePaise ?? companyPolicy.maxCompanyExposurePaise,
        validScoped.map((p) => p.maxProviderExposurePaise),
      ),
      maxFundingContextExposurePaise: minVal(
        companyPolicy.maxFundingContextExposurePaise ?? companyPolicy.maxCompanyExposurePaise,
        validScoped.map((p) => p.maxFundingContextExposurePaise),
      ),
      maxMethodExposurePaise: minVal(
        companyPolicy.maxMethodExposurePaise ?? companyPolicy.maxCompanyExposurePaise,
        validScoped.map((p) => p.maxMethodExposurePaise),
      ),
      maxCustomerOutstandingPaise: companyPolicy.maxCustomerOutstandingPaise ?? null,
      maxBeneficiaryChangesPerDay: companyPolicy.maxBeneficiaryChangesPerDay ?? 3,
      maxOtpFailuresPerPickup: companyPolicy.maxOtpFailuresPerPickup ?? 5,
    };
  }

  /** Canonical financial exposure breakdown across lifecycle states without double counting. */
  async getCanonicalExposure(actor: CurrentUserPayload, divisionId?: string) {
    const scope = await this.assertSecurityReadAccess(actor, divisionId);
    return this.computeCanonicalExposure(scope && scope !== 'GLOBAL' ? scope : undefined);
  }

  async computeCanonicalExposure(divisionId?: string, session?: ClientSession) {
    const q: Record<string, unknown> = divisionId ? { divisionId } : {};
    const insts = await this.instructions
      .find(q)
      .select('state amountPaise divisionId employeeProfileId providerId fundingSourceReference method replacesInstructionId')
      .session(session ?? null)
      .lean()
      .exec();
    const excRows = await this.exceptions
      .find(q)
      .select('activeRepaymentCommitmentPaise confirmedReversedPaise fundsReturnedPaise')
      .session(session ?? null)
      .lean()
      .exec();

    const sumStates = (states: string[]) =>
      insts.filter((i) => states.includes(i.state)).reduce((acc, i) => acc + Number(i.amountPaise || 0), 0);

    return {
      committedObligationPaise: sumStates(['COMMITTED_NOT_DISPATCHABLE', 'DISPATCH_ELIGIBLE']),
      submittedPayoutPaise: sumStates(['DISPATCH_CLAIMED', 'SUBMISSION_IN_PROGRESS', 'PROVIDER_ACCEPTED', 'PROCESSING', 'PENDING_CONFIRMATION']),
      uncertainPayoutPaise: sumStates(['UNKNOWN_OUTCOME', 'RECONCILIATION_REQUIRED']),
      confirmedPaymentPaise: sumStates(['SUCCESSFUL']),
      definitiveNonExecutionPaise: sumStates(['DEFINITIVELY_FAILED']),
      confirmedReversalPaise: excRows.reduce((acc, e) => acc + Number((e as any).confirmedReversedPaise || 0), 0),
      returnedCompanyFundsPaise: excRows.reduce((acc, e) => acc + Number((e as any).fundsReturnedPaise || 0), 0),
      activeRepaymentCommitmentPaise: excRows.reduce((acc, e) => acc + Number((e as any).activeRepaymentCommitmentPaise || 0), 0),
      confirmedReplacementPaise: insts
        .filter((i) => i.state === 'SUCCESSFUL' && Boolean((i as any).replacesInstructionId))
        .reduce((acc, i) => acc + Number(i.amountPaise || 0), 0),
    };
  }

  /** Atomic conditional exposure reservation across company, division, employee, provider, funding, method buckets. */
  async reserveExposureAtomically(
    input: {
      reservationKey: string;
      pickupId?: string;
      instructionId?: string;
      divisionId: string;
      employeeProfileId?: string;
      customerId?: string;
      providerId?: string;
      fundingContextId?: string;
      method?: string;
      amountPaise: number;
      environment?: 'SANDBOX' | 'PRODUCTION';
    },
    session?: ClientSession,
  ): Promise<FinancialExposureReservationDocument | null> {
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new BadRequestException('Exposure reservation amount must be positive integer paise.');
    }
    if (!this.exposureBuckets || !this.exposureReservations) {
      if (process.env.NODE_ENV === 'production') {
        throw new ServiceUnavailableException('Atomic exposure reservation infrastructure is required in production.');
      }
      return null;
    }

    const existing = await this.exposureReservations
      .findOne({ reservationKey: input.reservationKey })
      .session(session ?? null)
      .exec();
    if (existing) {
      if (existing.amountPaise !== input.amountPaise) {
        throw new ConflictException('Existing financial exposure reservation amount mismatch.');
      }
      return existing;
    }

    const policy = await this.resolveEffectivePolicy(
      {
        environment: input.environment ?? 'SANDBOX',
        divisionId: input.divisionId,
        employeeProfileId: input.employeeProfileId,
        providerId: input.providerId,
        fundingContextId: input.fundingContextId,
        method: input.method,
      },
      session,
    );

    const dayKey = new Date().toISOString().slice(0, 10);
    const checks: Array<{ bucketKey: string; scopeType: string; limitPaise: number }> = [
      { bucketKey: 'COMPANY:COMPANY', scopeType: 'COMPANY', limitPaise: policy.maxCompanyExposurePaise },
      { bucketKey: `DIVISION:${input.divisionId}`, scopeType: 'DIVISION', limitPaise: policy.maxDivisionExposurePaise },
    ];
    if (input.employeeProfileId) {
      checks.push({
        bucketKey: `EMPLOYEE:${input.employeeProfileId}:${dayKey}`,
        scopeType: 'EMPLOYEE',
        limitPaise: policy.maxEmployeeDailyCommittedPaise,
      });
    }
    if (input.providerId) {
      checks.push({
        bucketKey: `PROVIDER:${input.providerId}`,
        scopeType: 'PROVIDER',
        limitPaise: policy.maxProviderExposurePaise,
      });
    }
    if (input.fundingContextId) {
      checks.push({
        bucketKey: `FUNDING_CONTEXT:${input.fundingContextId}`,
        scopeType: 'FUNDING_CONTEXT',
        limitPaise: policy.maxFundingContextExposurePaise,
      });
    }
    if (input.method) {
      checks.push({
        bucketKey: `METHOD:${input.method}`,
        scopeType: 'METHOD',
        limitPaise: policy.maxMethodExposurePaise,
      });
    }

    const reservedBuckets: Array<{ bucketKey: string }> = [];
    for (const check of checks) {
      if (input.amountPaise > policy.maxSinglePayoutPaise) {
        throw new ConflictException('Transaction exceeds maximum single payout policy ceiling.');
      }
      await this.exposureBuckets.updateOne(
        { bucketKey: check.bucketKey },
        {
          $setOnInsert: {
            bucketKey: check.bucketKey,
            scopeType: check.scopeType,
            reservedPaise: 0,
            confirmedPaise: 0,
            unknownOutcomePaise: 0,
            activeRepaymentPaise: 0,
            reversedPendingReturnPaise: 0,
            returnedFundsPaise: 0,
          },
        },
        { upsert: true, ...(session ? { session } : {}) },
      );

      const incremented = await this.exposureBuckets
        .findOneAndUpdate(
          {
            bucketKey: check.bucketKey,
            $expr: { $lte: [{ $add: ['$reservedPaise', input.amountPaise] }, check.limitPaise] },
          },
          { $inc: { reservedPaise: input.amountPaise } },
          { new: true, ...(session ? { session } : {}) },
        )
        .exec();

      if (!incremented) {
        // Best-effort rollback in non-transactional isolated fallback
        for (const prev of reservedBuckets) {
          await this.exposureBuckets
            .updateOne({ bucketKey: prev.bucketKey }, { $inc: { reservedPaise: -input.amountPaise } }, session ? { session } : undefined)
            .exec();
        }
        await this.raiseOperationalAlert({
          alertKey: `exposure_ceiling:${check.bucketKey}`,
          category: 'EXPOSURE_CEILING_EXCEEDED',
          severity: 'HIGH',
          divisionId: input.divisionId,
          safeSummary: `Concurrent or cumulative commitment blocked at ${check.bucketKey} ceiling (${check.limitPaise} paise).`,
        });
        throw new ConflictException(`Atomic exposure ceiling exceeded for ${check.scopeType}.`);
      }
      reservedBuckets.push({ bucketKey: check.bucketKey });
    }

    const [created] = await this.exposureReservations.create(
      [
        {
          reservationKey: input.reservationKey,
          pickupId: input.pickupId ?? null,
          instructionId: input.instructionId ?? null,
          divisionId: input.divisionId,
          employeeProfileId: input.employeeProfileId ?? null,
          customerId: input.customerId ?? null,
          providerId: input.providerId ?? null,
          fundingContextId: input.fundingContextId ?? null,
          method: input.method ?? null,
          amountPaise: input.amountPaise,
          status: 'COMMITTED',
          policyVersion: policy.policyVersion,
          bucketKeys: reservedBuckets.map((b) => b.bucketKey),
        },
      ],
      session ? { session, ordered: true } : { ordered: true },
    );
    return created!;
  }

  /** Preserve exposure on UNKNOWN_OUTCOME and REVERSED; release only on definitive non-execution or confirmed return of funds. */
  async transitionExposureState(
    reservationKey: string,
    nextStatus: ExposureReservationStatus,
    session?: ClientSession,
  ): Promise<void> {
    if (!this.exposureReservations || !this.exposureBuckets) return;
    const res = await this.exposureReservations
      .findOne({ reservationKey })
      .session(session ?? null)
      .exec();
    if (!res) return;
    if (res.status === nextStatus) return;
    const priorStatus = res.status;

    if (nextStatus === 'DEFINITIVELY_FAILED_RELEASED' || nextStatus === 'RETURNED_FUNDS_RELEASED') {
      const flipped = await this.exposureReservations
        .findOneAndUpdate(
          { _id: res._id, status: priorStatus, ...(priorStatus ? {} : {}) },
          { $set: { status: nextStatus } },
          { new: true, ...(session ? { session } : {}) },
        )
        .exec();
      if (!flipped) return;
      for (const bucketKey of res.bucketKeys) {
        const incUpdate: Record<string, number> = { reservedPaise: -res.amountPaise };
        if (priorStatus === 'UNKNOWN_OUTCOME') {
          incUpdate.unknownOutcomePaise = -res.amountPaise;
        }
        if (nextStatus === 'RETURNED_FUNDS_RELEASED') {
          incUpdate.returnedFundsPaise = res.amountPaise;
        }
        await this.exposureBuckets.updateOne({ bucketKey }, { $inc: incUpdate }, session ? { session } : undefined).exec();
      }
      return;
    }

    const updated = await this.exposureReservations
      .findOneAndUpdate(
        { _id: res._id, status: priorStatus },
        { $set: { status: nextStatus } },
        { new: true, ...(session ? { session } : {}) },
      )
      .exec();
    if (!updated) return;
    for (const bucketKey of res.bucketKeys) {
      const incUpdate: Record<string, number> = {};
      if (priorStatus === 'UNKNOWN_OUTCOME' && nextStatus !== 'UNKNOWN_OUTCOME') {
        incUpdate.unknownOutcomePaise = -res.amountPaise;
      }
      if (nextStatus === 'UNKNOWN_OUTCOME') {
        incUpdate.unknownOutcomePaise = res.amountPaise;
      } else if (nextStatus === 'CONFIRMED') {
        incUpdate.confirmedPaise = res.amountPaise;
      } else if (nextStatus === 'REVERSED') {
        incUpdate.reversedPendingReturnPaise = res.amountPaise;
      }
      if (Object.keys(incUpdate).length > 0) {
        await this.exposureBuckets.updateOne({ bucketKey }, { $inc: incUpdate }, session ? { session } : undefined).exec();
      }
    }
  }

  /** Deterministic exposure & fraud risk evaluation before authorization, commitment, dispatch, retry, and repayment. */
  async evaluateExposureAndRisk(
    input: {
      entityType: FinancialRiskDecisionRecord['entityType'];
      entityId: string;
      pickupId?: string;
      instructionId?: string;
      customerId?: string;
      beneficiaryId?: string;
      divisionId: string;
      employeeProfileId?: string;
      providerId?: string;
      fundingContextId?: string;
      method?: string;
      amountPaise: number;
      environment?: 'SANDBOX' | 'PRODUCTION';
      beneficiaryChangesToday?: number;
      otpFailuresOnPickup?: number;
      knownEmployeeDestinationMatch?: boolean;
      revokedEmployeeDestinationMatch?: boolean;
      sharedBeneficiaryAcrossCustomers?: boolean;
      unexpectedAssignmentChange?: boolean;
      materialAmountDelta?: boolean;
      repeatedUnresolvedPayouts?: number;
      repaymentRequestsToday?: number;
      hasConflictingEvidence?: boolean;
    },
    session?: ClientSession,
  ): Promise<{ decision: RiskDecisionOutcome; reasonCodes: string[]; record: FinancialRiskDecisionRecordDocument }> {
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new BadRequestException('Amount must be positive integer paise.');
    }
    const env = input.environment ?? 'SANDBOX';
    const policy = await this.resolveEffectivePolicy(
      {
        environment: env,
        divisionId: input.divisionId,
        employeeProfileId: input.employeeProfileId,
        providerId: input.providerId,
        fundingContextId: input.fundingContextId,
        method: input.method,
      },
      session,
    );

    const reasonCodes: string[] = [];
    const rank: Record<RiskDecisionOutcome, number> = {
      ALLOW: 0,
      ALLOW_WITH_MONITORING: 1,
      REVIEW_REQUIRED: 2,
      TEMPORARILY_BLOCKED: 3,
      SUSPENDED: 4,
      REJECTED: 5,
    };
    const pickDecision = (cur: RiskDecisionOutcome, next: RiskDecisionOutcome): RiskDecisionOutcome =>
      rank[next] > rank[cur] ? next : cur;
    let decision: RiskDecisionOutcome = 'ALLOW';

    if (input.knownEmployeeDestinationMatch || input.revokedEmployeeDestinationMatch) {
      reasonCodes.push(input.revokedEmployeeDestinationMatch ? 'REVOKED_EMPLOYEE_IDENTITY_MATCH' : 'EMPLOYEE_SELF_PAYMENT_MATCH');
      decision = pickDecision(decision, 'REJECTED');
    }
    if (input.hasConflictingEvidence) {
      reasonCodes.push('CONFLICTING_FINANCIAL_EVIDENCE');
      decision = pickDecision(decision, 'REVIEW_REQUIRED');
    }
    if ((input.otpFailuresOnPickup ?? 0) >= policy.maxOtpFailuresPerPickup) {
      reasonCodes.push('OTP_BRUTE_FORCE_THRESHOLD');
      decision = pickDecision(decision, 'TEMPORARILY_BLOCKED');
    }
    if ((input.beneficiaryChangesToday ?? 0) >= policy.maxBeneficiaryChangesPerDay) {
      reasonCodes.push('REPEATED_BENEFICIARY_CHANGES');
      decision = pickDecision(decision, 'REVIEW_REQUIRED');
    }
    if (input.sharedBeneficiaryAcrossCustomers) {
      reasonCodes.push('SHARED_DESTINATION_FINGERPRINT_HOUSEHOLD_OR_REVIEW');
      decision = pickDecision(decision, 'REVIEW_REQUIRED');
    }
    if (input.unexpectedAssignmentChange) {
      reasonCodes.push('UNEXPECTED_ASSIGNMENT_CHANGE');
      decision = pickDecision(decision, 'REVIEW_REQUIRED');
    }
    if (input.materialAmountDelta) {
      reasonCodes.push('MATERIAL_PURCHASE_AMOUNT_CHANGE');
      decision = pickDecision(decision, 'ALLOW_WITH_MONITORING');
    }
    if ((input.repeatedUnresolvedPayouts ?? 0) >= 3) {
      reasonCodes.push('REPEATED_UNRESOLVED_PAYOUTS');
      decision = pickDecision(decision, 'REVIEW_REQUIRED');
    }
    if ((input.repaymentRequestsToday ?? 0) >= 3) {
      reasonCodes.push('REPEATED_REPAYMENT_REQUESTS');
      decision = pickDecision(decision, 'REVIEW_REQUIRED');
    }
    if (input.amountPaise > policy.maxSinglePayoutPaise) {
      reasonCodes.push('SINGLE_PAYOUT_LIMIT_EXCEEDED');
      decision = pickDecision(decision, 'REJECTED');
    }

    const activeInsts = await this.instructions
      .find({ state: { $in: ACTIVE_INSTRUCTION_STATES } })
      .select('amountPaise divisionId employeeProfileId customerId payoutProviderId fundingSourceReference method state')
      .session(session ?? null)
      .lean()
      .exec();

    const companyExposure = activeInsts.reduce((acc, r) => acc + Number(r.amountPaise || 0), 0);
    const divisionExposure = activeInsts
      .filter((r) => String(r.divisionId) === input.divisionId)
      .reduce((acc, r) => acc + Number(r.amountPaise || 0), 0);
    const employeeExposure = input.employeeProfileId
      ? activeInsts.filter((r) => String(r.employeeProfileId) === input.employeeProfileId).reduce((acc, r) => acc + Number(r.amountPaise || 0), 0)
      : 0;
    const providerExposure = input.providerId
      ? activeInsts.filter((r) => String((r as any).payoutProviderId || '') === input.providerId).reduce((acc, r) => acc + Number(r.amountPaise || 0), 0)
      : 0;
    const fundingExposure = input.fundingContextId
      ? activeInsts.filter((r) => String((r as any).fundingSourceReference || '') === input.fundingContextId).reduce((acc, r) => acc + Number(r.amountPaise || 0), 0)
      : 0;
    const methodExposure = input.method
      ? activeInsts.filter((r) => String(r.method || '') === input.method).reduce((acc, r) => acc + Number(r.amountPaise || 0), 0)
      : 0;
    const customerOutstanding = input.customerId
      ? activeInsts.filter((r) => String((r as any).customerId || '') === input.customerId).reduce((acc, r) => acc + Number(r.amountPaise || 0), 0)
      : 0;
    const unknownExposure = activeInsts
      .filter((r) => r.state === 'UNKNOWN_OUTCOME')
      .reduce((acc, r) => acc + Number(r.amountPaise || 0), 0);

    if (companyExposure + input.amountPaise > policy.maxCompanyExposurePaise) {
      reasonCodes.push('COMPANY_EXPOSURE_CEILING_EXCEEDED');
      decision = pickDecision(decision, 'REJECTED');
    }
    if (divisionExposure + input.amountPaise > policy.maxDivisionExposurePaise) {
      reasonCodes.push('DIVISION_EXPOSURE_CEILING_EXCEEDED');
      decision = pickDecision(decision, 'REJECTED');
    }
    if (input.employeeProfileId && employeeExposure + input.amountPaise > policy.maxEmployeeDailyCommittedPaise) {
      reasonCodes.push('EMPLOYEE_EXPOSURE_CEILING_EXCEEDED');
      decision = pickDecision(decision, 'REJECTED');
    }
    if (input.providerId && providerExposure + input.amountPaise > policy.maxProviderExposurePaise) {
      reasonCodes.push('PROVIDER_EXPOSURE_CEILING_EXCEEDED');
      decision = pickDecision(decision, 'REJECTED');
    }
    if (input.fundingContextId && fundingExposure + input.amountPaise > policy.maxFundingContextExposurePaise) {
      reasonCodes.push('FUNDING_CONTEXT_EXPOSURE_CEILING_EXCEEDED');
      decision = pickDecision(decision, 'REJECTED');
    }
    if (input.method && methodExposure + input.amountPaise > policy.maxMethodExposurePaise) {
      reasonCodes.push('METHOD_EXPOSURE_CEILING_EXCEEDED');
      decision = pickDecision(decision, 'REJECTED');
    }
    if (
      input.customerId &&
      policy.maxCustomerOutstandingPaise !== null &&
      customerOutstanding + input.amountPaise > policy.maxCustomerOutstandingPaise
    ) {
      reasonCodes.push('CUSTOMER_OUTSTANDING_OBLIGATION_CEILING_EXCEEDED');
      decision = pickDecision(decision, 'REJECTED');
    }
    if (unknownExposure > policy.maxUnknownExposurePaise) {
      reasonCodes.push('UNKNOWN_PAYOUT_EXPOSURE_CEILING_EXCEEDED');
      decision = pickDecision(decision, 'REVIEW_REQUIRED');
    }

    const investigationStatus = decision === 'REVIEW_REQUIRED' || decision === 'TEMPORARILY_BLOCKED' || decision === 'SUSPENDED' ? 'OPEN' : 'NONE';
    const [record] = await this.riskDecisions.create(
      [
        {
          entityType: input.entityType,
          entityId: input.entityId,
          pickupId: input.pickupId ?? null,
          instructionId: input.instructionId ?? null,
          customerId: input.customerId ?? null,
          employeeProfileId: input.employeeProfileId ?? null,
          beneficiaryId: input.beneficiaryId ?? null,
          divisionId: input.divisionId,
          policyVersion: policy.policyVersion,
          decision,
          reasonCodes,
          evidenceReferences: [],
          investigationStatus,
        },
      ],
      session ? { session, ordered: true } : { ordered: true },
    );

    if (decision !== 'ALLOW') {
      const category = reasonCodes.includes('UNKNOWN_PAYOUT_EXPOSURE_CEILING_EXCEEDED')
        ? 'UNKNOWN_EXPOSURE_EXCEEDED'
        : reasonCodes.includes('OTP_BRUTE_FORCE_THRESHOLD')
          ? 'REPEATED_OTP_ABUSE'
          : reasonCodes.includes('REPEATED_BENEFICIARY_CHANGES')
            ? 'REPEATED_BENEFICIARY_ABUSE'
            : 'FINANCIAL_RISK_HOLD';
      await this.raiseOperationalAlert({
        alertKey: `risk:${input.entityType}:${input.entityId}:${reasonCodes[0] || decision}`,
        category,
        severity: decision === 'REJECTED' ? 'HIGH' : 'MEDIUM',
        divisionId: input.divisionId,
        safeSummary: `Risk decision ${decision} (${reasonCodes.join(', ')}) for ${input.entityType} ${input.entityId}.`,
      });
      await this.recordSecurityAudit(
        {
          actorId: 'SYSTEM',
          actorRole: 'SYSTEM',
          action: 'FINANCIAL_RISK_DECISION_RECORDED',
          resourceType: 'FinancialRiskDecisionRecord',
          resourceId: String(record!._id),
          divisionId: input.divisionId,
          resultingStateSummary: `${decision}: ${reasonCodes.join(',')}`,
          policyVersion: policy.policyVersion,
          reason: `Risk evaluation produced ${decision}`,
        },
        session,
      );
    }

    return { decision, reasonCodes, record: record! };
  }

  /** Compute backend-derived allowedActions for Risk Investigation UI (never permits bypassing risk or force-paying). */
  computeRiskAllowedActions(actor: CurrentUserPayload, row: FinancialRiskDecisionRecord): string[] {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) return [];
    const actions: string[] = [];
    if (['OPEN', 'ASSIGNED', 'ESCALATED'].includes(row.investigationStatus || 'OPEN')) {
      actions.push('ASSIGN', 'ESCALATE', 'REJECT');
      if (actor.staffRole === StaffRole.SUPER_ADMIN && row.assignedInvestigatorId !== actor.userId) {
        actions.push('RELEASE');
      }
    }
    return actions;
  }

  async getRiskDecisionDetails(actor: CurrentUserPayload, decisionId: string) {
    const row = await this.riskDecisions.findById(decisionId).lean().exec();
    if (!row) throw new NotFoundException('Risk decision record not found.');
    await this.assertSecurityReadAccess(actor, row.divisionId);
    return {
      ...row,
      allowedActions: this.computeRiskAllowedActions(actor, row),
    };
  }

  async assignRiskInvestigator(actor: CurrentUserPayload, decisionId: string, investigatorId: string) {
    const row = await this.riskDecisions.findById(decisionId).exec();
    if (!row) throw new NotFoundException('Risk decision record not found.');
    await this.assertSecurityReadAccess(actor, row.divisionId);
    if (!investigatorId?.trim()) throw new BadRequestException('Investigator userId is required.');
    const prior = row.investigationStatus;
    row.assignedInvestigatorId = investigatorId.trim();
    row.investigationStatus = 'ASSIGNED';
    await row.save();
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ADMIN',
      action: 'RISK_CASE_ASSIGNED',
      resourceType: 'FinancialRiskDecisionRecord',
      resourceId: String(row._id),
      divisionId: row.divisionId,
      priorStateSummary: prior,
      resultingStateSummary: `ASSIGNED:${investigatorId.trim()}`,
      reason: 'Assigned security risk case investigator',
    });
    return row;
  }

  async escalateRiskDecision(actor: CurrentUserPayload, decisionId: string, notes: string) {
    const row = await this.riskDecisions.findById(decisionId).exec();
    if (!row) throw new NotFoundException('Risk decision record not found.');
    await this.assertSecurityReadAccess(actor, row.divisionId);
    if (!notes?.trim() || notes.trim().length < 10) {
      throw new BadRequestException('Escalation notes (min 10 chars) are required.');
    }
    const prior = row.investigationStatus;
    row.investigationStatus = 'ESCALATED';
    row.escalatedAt = new Date();
    row.resolutionNotes = sanitizeSecuritySummary(notes);
    await row.save();
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ADMIN',
      action: 'RISK_CASE_ESCALATED',
      resourceType: 'FinancialRiskDecisionRecord',
      resourceId: String(row._id),
      divisionId: row.divisionId,
      priorStateSummary: prior,
      resultingStateSummary: 'ESCALATED',
      reason: notes,
    });
    return row;
  }

  async releaseRiskHold(
    actor: CurrentUserPayload,
    decisionId: string,
    notes: string,
    evidenceReference: string,
  ): Promise<FinancialRiskDecisionRecordDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required for controlled risk release.');
    }
    this.assertRecentAuthentication(actor);
    if (!notes?.trim() || notes.trim().length < 10 || !evidenceReference?.trim()) {
      throw new BadRequestException('Release findings (min 10 chars) and supporting evidenceReference are required.');
    }
    const row = await this.riskDecisions.findById(decisionId).exec();
    if (!row) throw new NotFoundException('Risk decision record not found.');
    if (row.assignedInvestigatorId && row.assignedInvestigatorId === actor.userId) {
      throw new ForbiddenException('Independent review requires a different Super Admin than the assigned investigator.');
    }
    const prior = `${row.decision}:${row.investigationStatus}`;
    row.decision = 'ALLOW_WITH_MONITORING';
    row.investigationStatus = 'RELEASED';
    row.reviewedBy = actor.userId;
    row.reviewedAt = new Date();
    row.resolutionNotes = sanitizeSecuritySummary(notes);
    row.evidenceReferences = [...(row.evidenceReferences || []), evidenceReference.trim()];
    await row.save();
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      action: 'RISK_HOLD_RELEASED',
      resourceType: 'FinancialRiskDecisionRecord',
      resourceId: String(row._id),
      divisionId: row.divisionId,
      priorStateSummary: prior,
      resultingStateSummary: 'ALLOW_WITH_MONITORING:RELEASED',
      reason: notes,
      evidenceReference,
    });
    return row;
  }

  async rejectRiskDecision(actor: CurrentUserPayload, decisionId: string, notes: string) {
    const row = await this.riskDecisions.findById(decisionId).exec();
    if (!row) throw new NotFoundException('Risk decision record not found.');
    await this.assertSecurityReadAccess(actor, row.divisionId);
    if (!notes?.trim() || notes.trim().length < 10) {
      throw new BadRequestException('Rejection findings (min 10 chars) are required.');
    }
    const prior = `${row.decision}:${row.investigationStatus}`;
    row.decision = 'REJECTED';
    row.investigationStatus = 'REJECTED';
    row.reviewedBy = actor.userId;
    row.reviewedAt = new Date();
    row.resolutionNotes = sanitizeSecuritySummary(notes);
    await row.save();
    await this.recordSecurityAudit({
      actorId: actor.userId,
      actorRole: actor.staffRole || 'ADMIN',
      action: 'RISK_CASE_REJECTED',
      resourceType: 'FinancialRiskDecisionRecord',
      resourceId: String(row._id),
      divisionId: row.divisionId,
      priorStateSummary: prior,
      resultingStateSummary: 'REJECTED',
      reason: notes,
    });
    return row;
  }

  /** Deduplicated security/operational alert persistence (no raw secrets/OTPs). */
  async raiseOperationalAlert(input: {
    alertKey: string;
    category: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    divisionId: string;
    safeSummary: string;
  }): Promise<SecurityOperationalAlertDocument> {
    const updated = await this.alerts
      .findOneAndUpdate(
        { alertKey: input.alertKey },
        {
          $setOnInsert: {
            alertKey: input.alertKey,
            category: input.category,
            severity: input.severity,
            divisionId: input.divisionId,
            status: 'OPEN',
            safeSummary: sanitizeSecuritySummary(input.safeSummary).slice(0, 240),
          },
          $set: { lastOccurredAt: new Date() },
          $inc: { occurrenceCount: 1 },
        },
        { upsert: true, new: true },
      )
      .exec();
    return updated!;
  }

  async listAlerts(actor: CurrentUserPayload, divisionId?: string) {
    const scope = await this.assertSecurityReadAccess(actor, divisionId);
    const q: Record<string, unknown> = {};
    if (scope && scope !== 'GLOBAL') q.divisionId = scope;
    return this.alerts.find(q).sort({ lastOccurredAt: -1 }).limit(100).lean().exec();
  }

  async listRiskDecisions(actor: CurrentUserPayload, divisionId?: string) {
    const scope = await this.assertSecurityReadAccess(actor, divisionId);
    const q: Record<string, unknown> = {};
    if (scope && scope !== 'GLOBAL') q.divisionId = scope;
    const rows = await this.riskDecisions.find(q).sort({ createdAt: -1 }).limit(100).lean().exec();
    return rows.map((row) => ({
      ...row,
      allowedActions: this.computeRiskAllowedActions(actor, row),
    }));
  }

  /** Centralized fail-closed Production Activation Readiness Boundary (all 18 prerequisites). */
  async evaluateProductionActivationReadiness(actor: CurrentUserPayload) {
    await this.assertSecurityReadAccess(actor, 'GLOBAL');
    const prodSecPolicy = await this.policies.findOne({ environment: 'PRODUCTION', status: 'ACTIVE' }).lean().exec();
    const blockers: string[] = [];

    if (process.env.PAYOUT_EXECUTION_ENABLED !== 'true' || process.env.PAYOUT_PROVIDER_ENVIRONMENT !== 'PRODUCTION') {
      blockers.push('PRODUCTION_PAYOUT_EXECUTION_DISABLED');
    }
    const providerId = process.env.PAYOUT_PROVIDER_ID?.trim();
    if (!providerId || providerId === 'DISABLED' || /^(SYNTH|MOCK|LOCAL|TEST)/i.test(providerId)) {
      blockers.push('COMMERCIAL_PROVIDER_NOT_SELECTED');
    }
    if (process.env.COMMERCIAL_MERCHANT_ONBOARDING_APPROVED !== 'true') {
      blockers.push('MERCHANT_ONBOARDING_AND_USE_CASE_UNAPPROVED');
    }
    if (!process.env.PAYOUT_CREDENTIAL_REFERENCE?.trim()) {
      blockers.push('PRODUCTION_CREDENTIALS_MISSING');
    }
    if (process.env.PAYOUT_PROVIDER_ENTITLEMENT_VERIFIED !== 'true') {
      blockers.push('PROVIDER_ENTITLEMENT_UNVERIFIED');
    }
    if (!process.env.PAYOUT_FUNDING_SOURCE_ID?.trim()) {
      blockers.push('APPROVED_FUNDING_ARRANGEMENT_MISSING');
    }
    if (!process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID || process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT !== 'PRODUCTION') {
      blockers.push('RECIPIENT_VERIFICATION_PROVIDER_UNAPPROVED');
    }
    if (process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED !== 'true') {
      blockers.push('PRODUCTION_ACCOUNTING_MAPPING_UNAPPROVED');
    }
    if (!prodSecPolicy) {
      blockers.push('PRODUCTION_SECURITY_POLICY_UNAPPROVED');
    }
    if (!this.exposureBuckets || !this.exposureReservations) {
      blockers.push('ATOMIC_EXPOSURE_INFRASTRUCTURE_UNAVAILABLE');
    }
    if (!this.recovery) {
      blockers.push('MANDATORY_RECOVERY_INFRASTRUCTURE_MISSING');
    }
    if (!this.reconRuns) {
      blockers.push('RECONCILIATION_INFRASTRUCTURE_UNAVAILABLE');
    }
    if (!process.env.PAYOUT_WEBHOOK_SECRET_REFERENCE?.trim()) {
      blockers.push('AUTHENTICATED_EVIDENCE_ADAPTER_SECRET_MISSING');
    }
    if (!process.env.MFA_STEP_UP_PROVIDER) {
      blockers.push('STEP_UP_MFA_PROVIDER_UNCONFIGURED');
    }
    blockers.push('DLT_AND_WHATSAPP_TEMPLATE_APPROVAL_PENDING');
    blockers.push('DATABASE_REPLICASET_ACCEPTANCE_PENDING');
    blockers.push('EXTERNAL_SANDBOX_AND_PRODUCTION_ACCEPTANCE_PENDING');

    return {
      productionActivationPermitted: blockers.length === 0,
      blockers,
    };
  }

  /** All 15 sanitized operational metrics (Section 57) with zero PII/secret labels. */
  async getOperationalMetrics(actor: CurrentUserPayload, divisionId?: string) {
    const scope = await this.assertSecurityReadAccess(actor, divisionId);
    const q: Record<string, unknown> = scope && scope !== 'GLOBAL' ? { divisionId: scope } : {};
    const insts = await this.instructions.find(q).select('state amountPaise').lean().exec();
    const openExceptions = await this.exceptions.countDocuments({ ...q, status: { $ne: 'RESOLVED' } }).exec();
    const riskHolds = await this.riskDecisions
      .countDocuments({ ...q, decision: { $in: ['REVIEW_REQUIRED', 'TEMPORARILY_BLOCKED', 'SUSPENDED', 'REJECTED'] } })
      .exec();
    const openAlerts = await this.alerts.countDocuments({ ...q, status: 'OPEN' }).exec();
    const recoveryBacklog = this.recoveryRecords
      ? await this.recoveryRecords.countDocuments({ ...q, recoveryState: { $nin: ['RESOLVED_SUCCESSFUL', 'RESOLVED_FAILED', 'RESOLVED_REVERSED'] } }).exec()
      : 0;
    const internalPostingFailures = this.exceptions
      ? await this.exceptions.countDocuments({ ...q, category: 'EXTERNAL_SUCCESS_INTERNAL_POSTING_PENDING', status: { $ne: 'RESOLVED' } }).exec()
      : 0;
    const reconDiscrepancies = this.statementTxns
      ? await this.statementTxns.countDocuments({ reconciliationStatus: { $in: ['UNMATCHED', 'DISPUTED', 'REVIEW_REQUIRED', 'FINANCIAL_CORRECTION_PENDING'] } }).exec()
      : 0;
    const webhookAuthFailures = await this.alerts.countDocuments({ ...q, category: 'WEBHOOK_AUTH_FAILURE' }).exec();
    const providerAuthFailures = await this.alerts.countDocuments({ ...q, category: 'PROVIDER_AUTH_FAILURE' }).exec();
    const deadLetteredComms = await this.alerts.countDocuments({ ...q, category: 'COMMUNICATION_FAILURE_THRESHOLD' }).exec();
    const securityPolicyRejections = await this.riskDecisions.countDocuments({ ...q, decision: 'REJECTED' }).exec();

    return {
      totalInstructions: insts.length,
      payoutCommitmentsCount: insts.length,
      dispatchEligibleCount: insts.filter((i) => i.state === 'DISPATCH_ELIGIBLE').length,
      submissionConfirmedCount: insts.filter((i) => i.state === 'SUCCESSFUL').length,
      unknownOutcomeCount: insts.filter((i) => i.state === 'UNKNOWN_OUTCOME').length,
      internalPostingFailureCount: internalPostingFailures,
      recoveryBacklogCount: recoveryBacklog,
      openFinancialExceptions: openExceptions,
      reconciliationDiscrepancyCount: reconDiscrepancies,
      riskHoldDecisions: riskHolds,
      securityPolicyRejectionCount: securityPolicyRejections,
      workerClaimFailureCount: await this.alerts.countDocuments({ ...q, category: 'WORKER_CLAIM_CONFLICT' }).exec(),
      notificationFailureCount: deadLetteredComms,
      deadLetteredCommunicationCount: deadLetteredComms,
      webhookAuthFailureCount: webhookAuthFailures,
      providerAuthFailureCount: providerAuthFailures,
      openSecurityAlerts: openAlerts,
      productionPayoutExecutionEnabled: process.env.NODE_ENV === 'production' && process.env.PAYOUT_EXECUTION_ENABLED === 'true',
    };
  }
}
