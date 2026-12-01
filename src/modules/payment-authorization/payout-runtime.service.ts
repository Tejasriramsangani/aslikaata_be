import { ConflictException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, Optional, ServiceUnavailableException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type ClientSession } from 'mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { Pickup, type PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeStatus, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { User, UserStatus, type UserDocument } from '../identity/schemas/user.schema.js';
import { Beneficiary, type BeneficiaryDocument, PickupBeneficiarySelection, type PickupBeneficiarySelectionDocument } from '../beneficiaries/beneficiary.schema.js';
import { FundPolicy, type FundPolicyDocument, FundReservation, type FundReservationDocument } from '../fund-authorization/schemas/fund-authorization.schema.js';
import { Settlement, SettlementStatus, PayoutStatus, type SettlementDocument } from '../settlements/schemas/settlement.schema.js';
import { FinancialPostingService } from '../operations/financial-posting.service.js';
import { PaymentInstruction, type PaymentInstructionDocument, TransactionAuthorization, type TransactionAuthorizationDocument,
  PayoutRuntimeEvent, type PayoutRuntimeEventDocument } from './payment-authorization.schema.js';
import { PayoutClaimService } from './payout-claim.service.js';
import { PayoutBeneficiaryLink, type PayoutBeneficiaryLinkDocument,
  registeredRecipientReference } from './payout-beneficiary-link.schema.js';
import { approvedNamePolicy, assertCurrentVerification } from '../beneficiaries/beneficiary-verification.js';
import { PayoutEventService } from './payout-event.service.js';
import { assertDispatchEligibility, assertPayoutResult, disabledPayoutProvider,
  type BeneficiaryVerificationProvider, type FundingConnectivityProvider,
  type PayoutProvider, type PayoutResult } from './payout-execution.js';
import { BENEFICIARY_VERIFICATION_PROVIDER, PAYOUT_FUNDING_CONNECTIVITY, PAYOUT_PROVIDER, PAYOUT_RECIPIENT_SAFETY } from './provider.tokens.js';
export { PAYOUT_PROVIDER, PAYOUT_FUNDING_CONNECTIVITY };
import { assertPayoutRuntimeReady, readPayoutRuntimeConfig, type PayoutRuntimeConfig } from './payout-runtime.config.js';
import { FundingEvidenceService } from './funding-evidence.service.js';
import { PayoutRecoveryService } from './payout-recovery.service.js';
import { PayoutAcceptanceService } from './payout-acceptance.service.js';
import { FinancialSecurityService } from './financial-security.service.js';

/** Must compare the actual beneficiary with independently known employee payment identifiers. */
export interface RecipientSafetyCheck {
  check(instruction: PaymentInstructionDocument, beneficiary: BeneficiaryDocument, employee: EmployeeProfileDocument,
    session: ClientSession): Promise<{ safe: boolean; evidenceReference?: string }>;
  checkBeforeAuthorization?(beneficiary: BeneficiaryDocument, employee: EmployeeProfileDocument,
    session: ClientSession): Promise<{ safe: boolean; evidenceReference?: string }>;
}
export const disabledRecipientSafetyCheck: RecipientSafetyCheck = { check: async () => ({ safe: false }) };

/** No scheduler or public controller invokes this service in P6.2.2A. */
@Injectable()
export class PayoutRuntimeService implements OnModuleDestroy {
  private readonly logger = new Logger(PayoutRuntimeService.name);
  private workerRunning = false;
  private shuttingDown = false;
  onModuleDestroy(): void {
    this.shuttingDown = true;
  }
  constructor(
    @InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>,
    @InjectModel(TransactionAuthorization.name) private readonly authorizations: Model<TransactionAuthorizationDocument>,
    @InjectModel(Pickup.name) private readonly pickups: Model<PickupDocument>,
    @InjectModel(Beneficiary.name) private readonly beneficiaries: Model<BeneficiaryDocument>,
    @InjectModel(PickupBeneficiarySelection.name) private readonly selections: Model<PickupBeneficiarySelectionDocument>,
    @InjectModel(FundReservation.name) private readonly reservations: Model<FundReservationDocument>,
    @InjectModel(FundPolicy.name) private readonly policies: Model<FundPolicyDocument>,
    @InjectModel(Settlement.name) private readonly settlements: Model<SettlementDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employees: Model<EmployeeProfileDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(PayoutRuntimeEvent.name) private readonly auditEvents: Model<PayoutRuntimeEventDocument>,
    private readonly transactions: TransactionRunner,
    private readonly claims: PayoutClaimService,
    private readonly payoutEvents: PayoutEventService,
    private readonly posting: FinancialPostingService,
    @Inject(PAYOUT_PROVIDER) private readonly provider: PayoutProvider,
    @Inject(PAYOUT_RECIPIENT_SAFETY) private readonly recipientSafety: RecipientSafetyCheck,
    @Optional() @InjectModel(PayoutBeneficiaryLink.name) private readonly providerLinks?: Model<PayoutBeneficiaryLinkDocument>,
    @Optional() @Inject(BENEFICIARY_VERIFICATION_PROVIDER) private readonly verificationProvider?: BeneficiaryVerificationProvider,
    @Optional() @Inject(PAYOUT_FUNDING_CONNECTIVITY) private readonly fundingConnectivity?: FundingConnectivityProvider,
    @Optional() private readonly fundingEvidence?: FundingEvidenceService,
    @Optional() private readonly recovery?: PayoutRecoveryService,
    @Optional() private readonly acceptance?: PayoutAcceptanceService,
    @Optional() private readonly financialSecurity?: FinancialSecurityService,
  ) {}

  private config(forSubmission: boolean): PayoutRuntimeConfig {
    const config = readPayoutRuntimeConfig();
    assertPayoutRuntimeReady(config, this.provider, forSubmission);
    if (
      !this.recovery &&
      (process.env.NODE_ENV === 'production' ||
        process.env.PAYOUT_RECOVERY_REQUIRED === 'true' ||
        process.env.PAYOUT_RECOVERY_WORKER_ENABLED === 'true' ||
        process.env.PAYOUT_PROVIDER_ENVIRONMENT === 'PRODUCTION')
    ) {
      throw new ServiceUnavailableException('PayoutRecoveryService is required when payout execution is enabled.');
    }
    if (
      (process.env.NODE_ENV === 'production' || process.env.PAYOUT_PROVIDER_ENVIRONMENT === 'PRODUCTION') &&
      (!this.acceptance || !this.fundingEvidence || !this.financialSecurity)
    ) {
      throw new ServiceUnavailableException('Mandatory production payout security, acceptance, and funding dependencies are missing.');
    }
    return config;
  }

  private async observeFunding(
    config: PayoutRuntimeConfig,
    correlationMetadata: Record<string, string> = {},
  ): Promise<{ availablePaise: number; evidenceId: string | null }> {
    const source = this.fundingConnectivity;
    let connectivityProviderId = '';
    let availablePaise: number | null = null;
    let externalReservationReference: string | null = null;

    if (source?.configurationReady && source.id === config.fundingConnectivityProviderId
      && source.environment === config.fundingConnectivityEnvironment && source.environment === 'SANDBOX'
      && source.sourceId === config.fundingSourceId
      && source.compatiblePayoutProviderIds.includes(this.provider.id) && source.balanceEnquiry.supported) {
      connectivityProviderId = source.id;
      availablePaise = await source.balanceEnquiry.execute();
    } else if (this.provider.capabilities.providerManagedFunding && this.provider.fundingEnquiry.supported
      && this.provider.fundingAccountIdentity === config.fundingSourceId) {
      connectivityProviderId = this.provider.id;
      availablePaise = await this.provider.fundingEnquiry.execute();
    } else {
      throw new ServiceUnavailableException('Configured funding source is unavailable or incompatible with this payout provider.');
    }

    if (!Number.isSafeInteger(availablePaise) || availablePaise < 0) {
      throw new ServiceUnavailableException('Funding evidence is invalid.');
    }

    if (this.fundingEvidence) {
      const merchantContext = process.env.PAYOUT_MERCHANT_CONTEXT?.trim() || 'DEFAULT';
      const evidence = await this.fundingEvidence.recordObservation({
        fundingConnectivityProviderId: connectivityProviderId,
        payoutProviderId: this.provider.id,
        providerEnvironment: config.environment,
        fundingSourceId: config.fundingSourceId,
        merchantContext,
        currency: 'INR',
        reportedAvailableBalancePaise: availablePaise,
        observedAt: new Date(),
        externalReservationReference,
        correlationMetadata,
      });
      return { availablePaise, evidenceId: evidence.evidenceId };
    }
    return { availablePaise, evidenceId: null };
  }

  private assertInstructionProvider(row: PaymentInstructionDocument, config: PayoutRuntimeConfig, submitted = false): void {
    const sourceId = process.env.PAYOUT_FUNDING_SOURCE_ID?.trim()
      || process.env.PAYOUT_FUNDING_ACCOUNT_ID?.trim() || '';
    const fingerprint = sourceId ? createHash('sha256').update(sourceId).digest('hex') : null;
    const sourceReferenceMatches = row.fundingSourceReference
      ? row.fundingSourceReference === process.env.PAYOUT_FUNDING_SOURCE_ID?.trim()
      : !!row.fundingSourceFingerprint && row.fundingSourceFingerprint === fingerprint;
    if (!row.payoutProviderId || row.payoutProviderId !== config.providerId
      || row.payoutProviderEnvironment !== config.environment || !fingerprint || !sourceReferenceMatches
      || (submitted && row.providerId !== row.payoutProviderId)) {
      throw new ConflictException('Committed payout provider or funding source does not match the original instruction.');
    }
  }

  private async audit(row: PaymentInstructionDocument, action: string, priorState: string,
    session: ClientSession, occurredAt = new Date()): Promise<void> {
    await this.auditEvents.create([{ instructionId: String(row._id), divisionId: String(row.divisionId),
      action, priorState, resultingState: row.state, operationId: row.providerOperationId || row.idempotencyKey,
      claimVersion: row.claimVersion || 0, occurredAt }], { session, ordered: true });
  }

  /** Recheck source records immediately before release and before provider submission. */
  private async assertSourceReady(row: PaymentInstructionDocument, session: ClientSession,
    requireDispatchEligibility = true): Promise<string | undefined> {
    const authorization = await this.authorizations.findById(row.authorizationId).session(session);
    const reservation = await this.reservations.findById(row.reservationId).session(session);
    const settlement = await this.settlements.findById(row.settlementId).session(session);
    const pickup = await this.pickups.findById(row.pickupId).session(session);
    const beneficiary = authorization?.beneficiaryId
      ? await this.beneficiaries.findById(authorization.beneficiaryId).select('+fingerprint').session(session) : null;
    const selection = authorization?.selectionId
      ? await this.selections.findById(authorization.selectionId).session(session) : null;
    const employee = await this.employees.findById(row.employeeProfileId)
      .select('+paymentIdentityFingerprints').session(session);
    const employeeUser = employee ? await this.users.findById(employee.userId).session(session) : null;
    const customer = await this.users.findById(row.customerId).session(session);
    const company = await this.policies.findOne({ key: 'COMPANY' }).session(session);
    const employeePolicy = await this.policies.findOne({ key: `EMPLOYEE:${row.employeeProfileId}` }).session(session);
    const location = String(row.divisionId);
    const same = (a: unknown, b: unknown) => String(a || '') === String(b || '');
    const valid = authorization?.status === 'COMMITTED' && authorization.purpose === 'ONLINE_PAYOUT_AUTHORIZATION'
      && !!authorization.committedAt && authorization.amountPaise === row.amountPaise && authorization.currency === row.currency
      && same(authorization.pickupId, row.pickupId) && same(authorization.reservationId, row.reservationId)
      && same(authorization.divisionId, location) && same(authorization.customerId, row.customerId)
      && same(authorization.employeeProfileId, row.employeeProfileId)
      && (row.method === 'UPI' || row.method === 'BANK_TRANSFER')
      && authorization.method === row.method && authorization.maskedDestination === row.maskedDestination
      && same(authorization.beneficiaryId, selection?.beneficiaryId)
      && authorization.beneficiaryVersion === beneficiary?.version
      && !!authorization.customerApprovedAt && !!authorization.verifiedAt
      && selection?.active === true && !!selection.committedAt && selection.approvalStatus === 'APPROVED'
      && selection.verificationStatus === 'VERIFIED' && selection.summaryHash === authorization.summaryHash
      && selection.amountPaise === row.amountPaise && same(selection.customerId, row.customerId)
      && same(selection.employeeProfileId, row.employeeProfileId)
      && same(selection.divisionId, location) && selection.method === row.method
      && selection.maskedDestination === row.maskedDestination && selection.beneficiaryVersion === beneficiary?.version
      && beneficiary?.active === true && beneficiary.blocked === false
      && beneficiary.approvalStatus === 'APPROVED' && beneficiary.verificationStatus === 'VERIFIED'
      && beneficiary.method === row.method
      && beneficiary.verificationSource === (this.verificationProvider?.id || process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID)
      && !!beneficiary.verificationReference
      && !!beneficiary.verifiedAt && (!beneficiary.verificationExpiresAt || beneficiary.verificationExpiresAt > new Date())
      && same(beneficiary.customerId, row.customerId) && same(authorization.beneficiaryId, beneficiary._id)
      && reservation?.state === 'COMMITTED' && reservation.committedPaise === row.amountPaise
      && reservation.summaryHash === authorization.summaryHash && same(reservation.pickupId, row.pickupId)
      && same(reservation.divisionId, location) && same(reservation.employeeProfileId, row.employeeProfileId)
      && company?.active === true && company.suspended === false && company.revision === reservation.companyPolicyRevision
      && employeePolicy?.active === true && employeePolicy.suspended === false
      && employeePolicy.revision === reservation.employeePolicyRevision
      && settlement?.status === SettlementStatus.COMPLETED && settlement.payoutStatus === PayoutStatus.PENDING_CONFIRMATION
      && settlement.amount === row.amountPaise && settlement.type === row.method && same(settlement.pickupId, row.pickupId)
      && !!pickup && same(pickup.customerId, row.customerId)
      && same(pickup.assignment?.employeeProfileId, row.employeeProfileId)
      && pickup.confirmation?.summaryHash === authorization.summaryHash && pickup.totals?.totalAmount === row.amountPaise
      && employee?.status === EmployeeStatus.APPROVED && employeeUser?.status === UserStatus.ACTIVE
      && customer?.status === UserStatus.ACTIVE;
    if (!valid || !beneficiary || !employee) throw new ConflictException('Committed payout source records are stale or inconsistent.');
    const verificationProviderId = this.verificationProvider?.id || process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID || '';
    const verificationEnvironment = this.verificationProvider?.environment
      || process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT || '';
    if (!verificationProviderId || beneficiary.verificationSource !== verificationProviderId
      || beneficiary.verificationEnvironment !== verificationEnvironment
      || (this.verificationProvider?.configurationReady === false)
      || (row.method === 'UPI' && this.verificationProvider
        && !this.verificationProvider.verificationCapabilities.upiVerification)
      || (row.method === 'BANK_TRANSFER' && this.verificationProvider
        && !this.verificationProvider.verificationCapabilities.bankAccountVerification)) {
      throw new ConflictException('Approved beneficiary verification evidence is unavailable or mismatched.');
    }
    assertCurrentVerification({ id: String(beneficiary._id), version: beneficiary.version,
      fingerprint: beneficiary.fingerprint, method: beneficiary.method, verificationMethod: beneficiary.verificationMethod,
      verificationStatus: beneficiary.verificationStatus,
      verificationVersion: beneficiary.verificationVersion, verificationFingerprint: beneficiary.verificationFingerprint,
      verificationReference: beneficiary.verificationReference, verificationSource: beneficiary.verificationSource,
      verificationEnvironment: beneficiary.verificationEnvironment,
      verificationFundAccountId: beneficiary.verificationFundAccountId,
      verificationNameDecision: beneficiary.verificationNameDecision,
      verificationNamePolicyVersion: beneficiary.verificationNamePolicyVersion,
      verificationNameReviewedBy: beneficiary.verificationNameReviewedBy,
      verificationNameReviewedAt: beneficiary.verificationNameReviewedAt,
      verificationNameReviewReason: beneficiary.verificationNameReviewReason,
      verificationExpiresAt: beneficiary.verificationExpiresAt, active: beneficiary.active,
      blocked: beneficiary.blocked, approvalStatus: beneficiary.approvalStatus },
    { providerId: verificationProviderId, environment: verificationEnvironment, method: row.method,
      namePolicyVersion: approvedNamePolicy().version });
    const safety = await this.recipientSafety.check(row, beneficiary, employee, session);
    if (!safety.safe || !safety.evidenceReference) throw new ConflictException('Recipient self-payment safeguard is unavailable.');
    const fundingCode = process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE;
    if (process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED !== 'true'
      || (fundingCode !== 'BANK' && fundingCode !== 'UPI_CLEARING' && fundingCode !== 'PAYMENT_CLEARING')) {
      throw new ServiceUnavailableException('Approved payout accounting mapping is required.');
    }
    await this.posting.accountId('PICKUP_PAYABLES', location, session);
    await this.posting.accountId(fundingCode, location, session);
    let providerRecipientReference: string | undefined;
    if (this.provider.requiresBeneficiaryRegistration) {
      if (!this.provider.capabilities.beneficiaryRegistration || !this.provider.beneficiaryRegistration.supported) {
        throw new ServiceUnavailableException('Payout provider requires registration but does not support it.');
      }
      const links = this.providerLinks;
      if (!links) throw new ServiceUnavailableException('Provider beneficiary mapping is unavailable.');
      const link = await links.findOne().where('beneficiaryId').equals(beneficiary._id)
        .where('beneficiaryVersion').equals(beneficiary.version)
        .where('customerId').equals(row.customerId)
        .where('providerId').equals(this.provider.id)
        .where('environment').equals(this.provider.environment)
        .where('maskedDestination').equals(row.maskedDestination).select('+destinationFingerprint').session(session).exec();
      const recipientReference = registeredRecipientReference(link);
      if (!link || !recipientReference || link.destinationFingerprint !== beneficiary.fingerprint) {
        throw new ConflictException('Provider fund account is not registered for current verification.');
      }
      providerRecipientReference = recipientReference;
    } else if (this.provider.capabilities.beneficiaryRegistration) {
      // Optional registration may be used by an adapter, but is never a core requirement.
    }
    if (requireDispatchEligibility) {
      assertDispatchEligibility({ state: 'DISPATCH_ELIGIBLE', dispatchEligible: true,
        authorizationCommitted: true, reservationCommitted: true, amountPaise: row.amountPaise,
        authorizedAmountPaise: authorization!.amountPaise, reservationAmountPaise: reservation!.committedPaise,
        currency: row.currency, beneficiaryVerified: true, customerApproved: true, locationMatches: true,
        conflicts: !!row.submissionIntentAt || !!row.providerPayoutReference || row.state === 'SUCCESSFUL',
        providerApproved: this.provider.configurationReady, fundingApproved: true, riskApproved: true });
    }
    return providerRecipientReference;
  }

  /** Explicitly release one current obligation. Historical instructions are never swept into dispatch. */
  async release(instructionId: string, releaseReference: string): Promise<boolean> {
    const config = this.config(true);
    try {
      if (!releaseReference.trim()) throw new ServiceUnavailableException('Funding evidence is required.');
      const funding = await this.observeFunding(config, { instructionId, phase: 'MANUAL_RELEASE' }); // Never inside a MongoDB transaction.
      return await this.transactions.runInTransaction(async session => {
        const row = await this.instructions.findById(instructionId).session(session);
        if (!row || row.state !== 'COMMITTED_NOT_DISPATCHABLE' || row.dispatchEligible || row.releaseReference
          || row.submissionIntentAt || row.providerPayoutReference) throw new ConflictException('Instruction is not eligible for explicit release.');
        this.assertInstructionProvider(row, config);
        if (funding.availablePaise < row.amountPaise) throw new ServiceUnavailableException('Company payout funding is insufficient.');
        let validatedFunding: { evidenceId: string; fundingPolicyVersion: number } | null = null;
        if (this.fundingEvidence) {
          if (!funding.evidenceId) throw new ServiceUnavailableException('Durable funding evidence is required.');
          const merchantContext = process.env.PAYOUT_MERCHANT_CONTEXT?.trim() || 'DEFAULT';
          validatedFunding = await this.fundingEvidence.validateForDispatch(funding.evidenceId, {
            payoutProviderId: config.providerId,
            providerEnvironment: config.environment,
            fundingSourceId: config.fundingSourceId,
            merchantContext,
            currency: 'INR',
            requiredAmountPaise: row.amountPaise,
            instructionId,
          }, session);
        }
        await this.assertSourceReady(row, session);
        await this.recovery?.assertNotSuspended({
          providerId: config.providerId,
          fundingSourceReference: config.fundingSourceId,
          method: row.method,
          divisionId: String(row.divisionId),
          employeeProfileId: String(row.employeeProfileId),
          actionScope: 'EXTERNAL_DISPATCH',
        }, session);
        if (this.financialSecurity) {
          const risk = await this.financialSecurity.evaluateExposureAndRisk({
            entityType: 'INSTRUCTION',
            entityId: instructionId,
            pickupId: String(row.pickupId),
            instructionId,
            customerId: String(row.customerId),
            divisionId: String(row.divisionId),
            employeeProfileId: String(row.employeeProfileId),
            providerId: config.providerId,
            fundingContextId: config.fundingSourceId,
            method: row.method,
            amountPaise: row.amountPaise,
            environment: config.environment,
          }, session);
          if (['REJECTED', 'SUSPENDED', 'TEMPORARILY_BLOCKED', 'REVIEW_REQUIRED'].includes(risk.decision)) {
            throw new ConflictException(`Payout dispatch release blocked by financial security risk decision (${risk.decision}).`);
          }
        }
        const previous = row.state;
        const dispatchDecisionAt = new Date();
        const changed = await this.instructions.updateOne({ _id: row._id, state: previous, dispatchEligible: false,
          releaseReference: null, submissionIntentAt: null }, { $set: { state: 'DISPATCH_ELIGIBLE', dispatchEligible: true,
            releaseReference, dispatchBlockReason: '', nextAttemptAt: new Date(),
            ...(validatedFunding ? {
              fundingEvidenceId: validatedFunding.evidenceId,
              fundingPolicyVersion: validatedFunding.fundingPolicyVersion,
              dispatchDecisionAt,
            } : {}) } }, { session });
        if (changed.modifiedCount !== 1) throw new ConflictException('Instruction release conflicted with another change.');
        row.state = 'DISPATCH_ELIGIBLE'; row.dispatchEligible = true; row.releaseReference = releaseReference;
        await this.audit(row, 'DISPATCH_RELEASED', previous, session);
        return true;
      });
    } catch (error) {
      await this.auditOnce(instructionId, 'DISPATCH_DENIED', 'COMMITTED_NOT_DISPATCHABLE');
      throw error;
    }
  }

  async runNext(): Promise<{ instructionId: string; state: string } | null> {
    const config = this.config(false);
    let row = await this.instructions.findOne({ payoutProviderId: config.providerId,
      payoutProviderEnvironment: config.environment, state: 'DISPATCH_ELIGIBLE', dispatchEligible: true,
      $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: new Date() } }] })
      .sort({ createdAt: 1 }).exec();
    if (!row) {
      const committed = await this.instructions.find({ payoutProviderId: config.providerId,
        payoutProviderEnvironment: config.environment, state: 'COMMITTED_NOT_DISPATCHABLE', dispatchEligible: false,
        submissionIntentAt: null, providerPayoutReference: null,
        $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: new Date() } }] })
        .sort({ createdAt: 1 }).limit(config.batchLimit).exec();
      for (const candidate of committed) {
        if (await this.prepareAutomaticDispatch(String(candidate._id), config)) break;
      }
      row = await this.instructions.findOne({ payoutProviderId: config.providerId,
        payoutProviderEnvironment: config.environment, state: 'DISPATCH_ELIGIBLE', dispatchEligible: true,
        $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: new Date() } }] })
        .sort({ createdAt: 1 }).exec();
    }
    if (!row) return null;
    return this.runOnce(String(row._id), config);
  }

  /** Promote only a current, fully revalidated instruction after an independent funding check. */
  private async prepareAutomaticDispatch(instructionId: string, config: PayoutRuntimeConfig): Promise<boolean> {
    const snapshot = await this.instructions.findOne({ _id: instructionId,
      state: 'COMMITTED_NOT_DISPATCHABLE', dispatchEligible: false, submissionIntentAt: null,
      payoutProviderId: config.providerId, payoutProviderEnvironment: config.environment }).exec();
    if (!snapshot) return false;
    this.assertInstructionProvider(snapshot, config);
    const funding = await this.observeFunding(config, { instructionId, phase: 'AUTOMATIC_PREPARE' });
    if (funding.availablePaise < snapshot.amountPaise) {
      await this.auditOnce(instructionId, 'AUTOMATIC_DISPATCH_FUNDING_BLOCKED', 'COMMITTED_NOT_DISPATCHABLE');
      return false;
    }
    return this.transactions.runInTransaction(async session => {
      const row = await this.instructions.findOne({ _id: instructionId,
        state: 'COMMITTED_NOT_DISPATCHABLE', dispatchEligible: false, submissionIntentAt: null,
        payoutProviderId: config.providerId, payoutProviderEnvironment: config.environment }).session(session);
      if (!row) return false;
      this.assertInstructionProvider(row, config);
      let validatedFunding: { evidenceId: string; fundingPolicyVersion: number } | null = null;
      if (this.fundingEvidence) {
        if (!funding.evidenceId) return false;
        const merchantContext = process.env.PAYOUT_MERCHANT_CONTEXT?.trim() || 'DEFAULT';
        validatedFunding = await this.fundingEvidence.validateForDispatch(funding.evidenceId, {
          payoutProviderId: config.providerId,
          providerEnvironment: config.environment,
          fundingSourceId: config.fundingSourceId,
          merchantContext,
          currency: 'INR',
          requiredAmountPaise: row.amountPaise,
          instructionId,
        }, session);
      }
      await this.assertSourceReady(row, session, false);
      await this.recovery?.assertNotSuspended({
        providerId: config.providerId,
        fundingSourceReference: config.fundingSourceId,
        method: row.method,
        divisionId: String(row.divisionId),
        employeeProfileId: String(row.employeeProfileId),
        actionScope: 'EXTERNAL_DISPATCH',
      }, session);
      if (this.financialSecurity) {
        const risk = await this.financialSecurity.evaluateExposureAndRisk({
          entityType: 'INSTRUCTION',
          entityId: instructionId,
          pickupId: String(row.pickupId),
          instructionId,
          customerId: String(row.customerId),
          divisionId: String(row.divisionId),
          employeeProfileId: String(row.employeeProfileId),
          providerId: config.providerId,
          fundingContextId: config.fundingSourceId,
          method: row.method,
          amountPaise: row.amountPaise,
          environment: config.environment,
        }, session);
        if (['REJECTED', 'SUSPENDED', 'TEMPORARILY_BLOCKED', 'REVIEW_REQUIRED'].includes(risk.decision)) {
          return false;
        }
      }
      const dispatchDecisionAt = new Date();
      const changed = await this.instructions.updateOne({ _id: row._id,
        state: 'COMMITTED_NOT_DISPATCHABLE', dispatchEligible: false, submissionIntentAt: null,
        payoutProviderId: config.providerId, payoutProviderEnvironment: config.environment },
      { $set: { state: 'DISPATCH_ELIGIBLE', dispatchEligible: true, dispatchBlockReason: '',
        ...(validatedFunding ? {
          fundingEvidenceId: validatedFunding.evidenceId,
          fundingPolicyVersion: validatedFunding.fundingPolicyVersion,
          dispatchDecisionAt,
        } : {}) } }, { session });
      if (changed.modifiedCount !== 1) return false;
      const previous = row.state;
      row.state = 'DISPATCH_ELIGIBLE'; row.dispatchEligible = true; row.dispatchBlockReason = '';
      await this.audit(row, 'AUTOMATIC_DISPATCH_ELIGIBLE', previous, session);
      return true;
    });
  }

  /** The scheduled worker is inert unless an explicitly enabled sandbox adapter is configured. */
  @Cron(CronExpression.EVERY_10_SECONDS)
  async scheduledSandboxWorker(): Promise<void> {
    if (this.workerRunning || process.env.NODE_ENV === 'production'
      || process.env.PAYOUT_EXECUTION_ENABLED !== 'true'
      || process.env.PAYOUT_PROVIDER_ENVIRONMENT !== 'SANDBOX') return;
    this.workerRunning = true;
    try {
      await this.runBatch();
      if (process.env.PAYOUT_RECOVERY_WORKER_ENABLED === 'true') {
        await this.runRecoveryBatch();
      }
    }
    catch { this.logger.warn('Sandbox payout worker cycle blocked; no payout success was inferred.'); }
    finally { this.workerRunning = false; }
  }

  /** Automatic scheduled recovery execution with fenced claims and strict action separation. */
  async runRecoveryBatch(
    now = new Date(),
    options?: { forceEnableInTest?: boolean; limit?: number },
  ): Promise<Array<{ recoveryId: string; instructionId: string; action: string; resultingState: string }>> {
    if (this.shuttingDown) return [];
    if (
      !options?.forceEnableInTest &&
      (process.env.NODE_ENV === 'production' || process.env.PAYOUT_RECOVERY_WORKER_ENABLED !== 'true')
    ) {
      return [];
    }
    if (!this.recovery) {
      throw new ServiceUnavailableException('PayoutRecoveryService is required for recovery execution.');
    }
    const config = readPayoutRuntimeConfig();
    const dueIds = await this.recovery.findDueRecoveryIds(now, options?.limit ?? config.batchLimit);
    const results: Array<{ recoveryId: string; instructionId: string; action: string; resultingState: string }> = [];
    for (const recoveryId of dueIds) {
      const outcome = await this.runRecoveryRecord(recoveryId, now, options);
      if (outcome) results.push(outcome);
    }
    return results;
  }

  async runRecoveryRecord(
    recoveryId: string,
    now = new Date(),
    options?: { forceEnableInTest?: boolean },
  ): Promise<{ recoveryId: string; instructionId: string; action: string; resultingState: string } | null> {
    if (
      !options?.forceEnableInTest &&
      (process.env.NODE_ENV === 'production' || process.env.PAYOUT_RECOVERY_WORKER_ENABLED !== 'true')
    ) {
      return null;
    }
    if (!this.recovery) {
      throw new ServiceUnavailableException('PayoutRecoveryService is required for recovery execution.');
    }
    const config = readPayoutRuntimeConfig();
    const owner = randomUUID();
    const rec = await this.recovery.claimRecoveryRecord(recoveryId, owner, now, config.leaseMs);
    if (!rec) return null;

    const action = rec.recoveryState;
    if (action === 'ELIGIBLE_FOR_ENQUIRY') {
      try {
        const res = await this.recover(rec.instructionId);
        if (res.state === 'SUCCESSFUL') {
          await this.recovery.markRecoveryResolved(
            String(rec._id), owner, rec.claimVersion, 'RESOLVED_SUCCESSFUL',
            'Authenticated status enquiry confirmed payout success.',
          );
          return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: 'RESOLVED_SUCCESSFUL' };
        }
        if (res.state === 'REVERSED') {
          await this.recovery.markRecoveryResolved(
            String(rec._id), owner, rec.claimVersion, 'RESOLVED_REVERSED',
            'Authenticated status enquiry confirmed reversal.',
          );
          return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: 'RESOLVED_REVERSED' };
        }
        if (res.state === 'DEFINITIVELY_FAILED') {
          await this.recovery.markRecoveryResolved(
            String(rec._id), owner, rec.claimVersion, 'REPLACEMENT_REVIEW_REQUIRED',
            'Authenticated status enquiry confirmed definitive non-execution.',
          );
          return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: 'REPLACEMENT_REVIEW_REQUIRED' };
        }
      } catch {
        // Unresolved or unsupported enquiry increments attempt counter and schedules backoff or dead-letters.
      }
      const enquiryState = await this.recovery.recordEnquiryAttemptAndCheckDeadLetter(
        String(rec._id), owner, rec.claimVersion,
      );
      return {
        recoveryId: String(rec._id),
        instructionId: rec.instructionId,
        action,
        resultingState: enquiryState.deadLettered ? 'DEAD_LETTER' : 'ELIGIBLE_FOR_ENQUIRY',
      };
    }

    if (action === 'ELIGIBLE_FOR_INTERNAL_RETRY') {
      if (!rec.lastEvidenceId) {
        await this.recovery.rescheduleRecovery(String(rec._id), owner, rec.claimVersion, {
          recoveryState: 'RECONCILIATION_REQUIRED',
          errorCode: 'MISSING_EVIDENCE_ID',
          reason: 'Internal posting retry cannot proceed without evidenceId.',
        });
        return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: 'RECONCILIATION_REQUIRED' };
      }
      try {
        const retried = await this.payoutEvents.retryPendingEvidence(rec.lastEvidenceId);
        if (retried.state === 'SUCCESSFUL') {
          await this.recovery.markRecoveryResolved(
            String(rec._id), owner, rec.claimVersion, 'RESOLVED_SUCCESSFUL',
            'Internal financial finalization retry succeeded without external repayment.',
          );
          return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: 'RESOLVED_SUCCESSFUL' };
        }
      } catch {
        // Reschedule internal retry without ever invoking provider payoutCreation.
      }
      await this.recovery.rescheduleRecovery(String(rec._id), owner, rec.claimVersion, {
        errorCode: 'INTERNAL_FINALIZATION_PENDING',
        reason: 'Internal financial finalization still pending; rescheduled.',
      });
      return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: 'ELIGIBLE_FOR_INTERNAL_RETRY' };
    }

    if (action === 'ELIGIBLE_FOR_SAME_OP_RETRY') {
      try {
        await this.recovery.validateSameOperationRetry(rec.instructionId);
        assertPayoutRuntimeReady(config, this.provider, true);
        const instruction = await this.instructions.findById(rec.instructionId).select('+encryptedDestinationSnapshot').exec();
        if (!instruction || !instruction.providerOperationId || !instruction.encryptedDestinationSnapshot) {
          throw new ConflictException('Original instruction or operation identity is incomplete.');
        }
        const providerRecipientReference = await this.transactions.runInTransaction(async (session) => {
          await this.recovery!.assertNotSuspended({
            providerId: config.providerId,
            fundingSourceReference: config.fundingSourceId,
            method: instruction.method,
            divisionId: String(instruction.divisionId),
            employeeProfileId: String(instruction.employeeProfileId),
          }, session);
          return this.assertSourceReady(instruction, session, false);
        });
        if (this.fundingEvidence) {
          const funding = await this.observeFunding(config, { instructionId: String(instruction._id), phase: 'DISPATCH_RUN' });
          if (!funding.evidenceId || funding.availablePaise < instruction.amountPaise) {
            throw new ServiceUnavailableException('Durable funding evidence or balance is insufficient for retry.');
          }
          await this.transactions.runInTransaction(async (session) => {
            const merchantContext = process.env.PAYOUT_MERCHANT_CONTEXT?.trim() || 'DEFAULT';
            await this.fundingEvidence!.validateForDispatch(funding.evidenceId!, {
              payoutProviderId: config.providerId,
              providerEnvironment: config.environment,
              fundingSourceId: config.fundingSourceId,
              merchantContext,
              currency: 'INR',
              requiredAmountPaise: instruction.amountPaise,
              instructionId: String(instruction._id),
            }, session);
          });
        }
        await this.recovery.recordSameOpRetryAttempt(String(rec._id), owner, rec.claimVersion);
        if (this.financialSecurity) {
          const retryRisk = await this.financialSecurity.evaluateExposureAndRisk({
            entityType: 'INSTRUCTION',
            entityId: String(instruction._id),
            pickupId: String(instruction.pickupId),
            instructionId: String(instruction._id),
            customerId: String(instruction.customerId),
            divisionId: String(instruction.divisionId),
            employeeProfileId: String(instruction.employeeProfileId),
            providerId: config.providerId,
            fundingContextId: config.fundingSourceId,
            method: instruction.method,
            amountPaise: instruction.amountPaise,
            environment: config.environment,
          });
          if (['REJECTED', 'SUSPENDED', 'TEMPORARILY_BLOCKED', 'REVIEW_REQUIRED'].includes(retryRisk.decision)) {
            throw new ConflictException(`Same-operation retry blocked by security risk decision (${retryRisk.decision}).`);
          }
        }
        const result = await this.withTimeout(
          this.provider.payoutCreation.execute({
            instructionId: String(instruction._id),
            idempotencyKey: instruction.providerOperationId,
            amountPaise: instruction.amountPaise,
            currency: 'INR',
            encryptedDestinationSnapshot: instruction.encryptedDestinationSnapshot,
            method: instruction.method === 'UPI' ? 'UPI' : 'BANK_TRANSFER',
            ...(providerRecipientReference ? { providerRecipientReference } : {}),
          }),
          config.timeoutMs,
        );
        assertPayoutResult(result);
        if (result.outcome === 'DEFINITIVELY_FAILED') {
          await this.recovery.markRecoveryResolved(
            String(rec._id), owner, rec.claimVersion, 'REPLACEMENT_REVIEW_REQUIRED',
            'Same-operation retry returned definitive failure.',
          );
          return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: 'REPLACEMENT_REVIEW_REQUIRED' };
        }
        await this.recovery.rescheduleRecovery(String(rec._id), owner, rec.claimVersion, {
          recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
          reason: `Same-operation retry submitted with preserved operationId ${instruction.providerOperationId}; awaiting confirmation.`,
        });
        return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: 'ELIGIBLE_FOR_ENQUIRY' };
      } catch (error) {
        await this.recovery.rescheduleRecovery(String(rec._id), owner, rec.claimVersion, {
          recoveryState: error instanceof ConflictException ? 'DEAD_LETTER' : 'ELIGIBLE_FOR_SAME_OP_RETRY',
          errorCode: error instanceof Error ? error.message.slice(0, 60) : 'SAME_OP_RETRY_BLOCKED',
          reason: 'Same-operation retry deferred or blocked.',
        });
        return {
          recoveryId: String(rec._id),
          instructionId: rec.instructionId,
          action,
          resultingState: error instanceof ConflictException ? 'DEAD_LETTER' : 'ELIGIBLE_FOR_SAME_OP_RETRY',
        };
      }
    }

    if (action === 'WAITING_FUNDING' || action === 'WAITING_OUTAGE_CLEARANCE') {
      try {
        await this.recovery.assertNotSuspended({
          providerId: rec.providerId,
          fundingSourceReference: rec.fundingSourceReference,
          method: rec.method,
          divisionId: rec.divisionId,
          employeeProfileId: rec.employeeProfileId,
        });
        if (!this.provider.configurationReady) {
          throw new ServiceUnavailableException('Provider not ready.');
        }
        const funding = await this.observeFunding(config, { instructionId: rec.instructionId, phase: 'AUTOMATIC_PREPARE' });
        if (funding.availablePaise < rec.amountPaise) {
          throw new ServiceUnavailableException('Funding still insufficient.');
        }
        await this.recovery.rescheduleRecovery(String(rec._id), owner, rec.claimVersion, {
          recoveryState: 'ELIGIBLE_FOR_SAME_OP_RETRY',
          nextRetryAt: new Date(),
          reason: 'Funding and provider readiness revalidated; ready for controlled resumption.',
        });
        return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: 'ELIGIBLE_FOR_SAME_OP_RETRY' };
      } catch {
        await this.recovery.rescheduleRecovery(String(rec._id), owner, rec.claimVersion, {
          reason: `${action} revalidation not yet clear; rescheduled.`,
        });
        return { recoveryId: String(rec._id), instructionId: rec.instructionId, action, resultingState: action };
      }
    }

    return null;
  }

  async runBatch(): Promise<Array<{ instructionId: string; state: string }>> {
    if (this.shuttingDown) return [];
    const config = this.config(false);
    const results: Array<{ instructionId: string; state: string }> = [];
    for (let index = 0; index < config.batchLimit; index += 1) {
      const next = await this.runNext();
      if (!next) break;
      results.push(next);
    }
    return results;
  }

  async runOnce(instructionId: string, knownConfig?: PayoutRuntimeConfig): Promise<{ instructionId: string; state: string } | null> {
    const config = knownConfig || this.config(false);
    if (config.suspended) {
      await this.auditOnce(instructionId, 'SUBMISSION_SUSPENDED');
      throw new ServiceUnavailableException('Payout submissions are suspended.');
    }
    assertPayoutRuntimeReady(config, this.provider, true);
    const candidate = await this.instructions.findById(instructionId)
      .select('method payoutProviderId payoutProviderEnvironment fundingSourceReference fundingSourceFingerprint').lean().exec();
    if (!candidate) throw new NotFoundException('Payment instruction not found.');
    this.assertInstructionProvider(candidate as PaymentInstructionDocument, config);
    if (
      this.acceptance &&
      (process.env.NODE_ENV === 'production' || process.env.PAYOUT_RECOVERY_REQUIRED === 'true')
    ) {
      this.acceptance.assertActivationSafeguards({
        payoutProvider: this.provider,
        method: candidate.method === 'UPI' ? 'UPI' : 'BANK_TRANSFER',
        targetEnvironment: config.environment,
      });
    }
    if ((candidate.method === 'UPI' && !this.provider.capabilities.upiPayouts)
      || (candidate.method === 'BANK_TRANSFER' && !this.provider.capabilities.bankPayouts)) {
      throw new ServiceUnavailableException('Configured payout provider does not support this payment method.');
    }
    const owner = randomUUID();
    const claimed = await this.claims.claim(instructionId, owner, new Date(), config.leaseMs);
    if (!claimed) return null;
    const claimVersion = claimed.claimVersion;
    const providerRecipientReference = await this.transactions.runInTransaction(async session => {
      const row = await this.instructions.findOne({ _id: instructionId, state: 'DISPATCH_CLAIMED', claimOwner: owner,
        claimVersion, claimExpiresAt: { $gt: new Date() } }).session(session);
      if (!row) throw new ConflictException('Payout claim expired before validation.');
      this.assertInstructionProvider(row, config);
      const recipientReference = await this.assertSourceReady(row, session);
      await this.recovery?.assertNotSuspended({
        providerId: config.providerId,
        fundingSourceReference: config.fundingSourceId,
        method: row.method,
        divisionId: String(row.divisionId),
        employeeProfileId: String(row.employeeProfileId),
      }, session);
      await this.audit(row, 'CLAIM_ACQUIRED', 'DISPATCH_ELIGIBLE', session);
      return recipientReference;
    });
    let funding: { availablePaise: number; evidenceId: string | null } = { availablePaise: 0, evidenceId: null };
    try { funding = await this.observeFunding(config, { instructionId, phase: 'DISPATCH_RUN' }); } // External call stays outside the transaction.
    catch (error) {
      await this.deferUnsubmittedClaim(instructionId, owner, claimVersion, config, 'FUNDING_EVIDENCE_UNAVAILABLE');
      throw error;
    }
    if (funding.availablePaise < claimed.amountPaise) {
      await this.deferUnsubmittedClaim(instructionId, owner, claimVersion, config, 'FUNDING_INSUFFICIENT');
      await this.financialSecurity?.raiseOperationalAlert({
        alertKey: `funding_insufficient:${config.fundingSourceId}`,
        category: 'FUNDING_INSUFFICIENCY',
        severity: 'HIGH',
        divisionId: String(claimed.divisionId),
        safeSummary: `Insufficient company payout funding observed for instruction ${instructionId}.`,
      });
      throw new ServiceUnavailableException('Company payout funding is insufficient.');
    }
    if (this.fundingEvidence) {
      if (!funding.evidenceId) {
        await this.deferUnsubmittedClaim(instructionId, owner, claimVersion, config, 'FUNDING_EVIDENCE_UNAVAILABLE');
        throw new ServiceUnavailableException('Durable funding evidence is required.');
      }
      const evidenceId = funding.evidenceId;
      try {
        await this.transactions.runInTransaction(async session => {
          const merchantContext = process.env.PAYOUT_MERCHANT_CONTEXT?.trim() || 'DEFAULT';
          const validated = await this.fundingEvidence!.validateForDispatch(evidenceId, {
            payoutProviderId: config.providerId,
            providerEnvironment: config.environment,
            fundingSourceId: config.fundingSourceId,
            merchantContext,
            currency: 'INR',
            requiredAmountPaise: claimed.amountPaise,
            instructionId,
          }, session);
          await this.instructions.updateOne(
            { _id: instructionId, state: 'DISPATCH_CLAIMED', claimOwner: owner, claimVersion },
            {
              $set: {
                fundingEvidenceId: validated.evidenceId,
                fundingPolicyVersion: validated.fundingPolicyVersion,
                dispatchDecisionAt: new Date(),
              },
            },
            { session },
          );
        });
      } catch (error) {
        await this.deferUnsubmittedClaim(instructionId, owner, claimVersion, config, 'FUNDING_EVIDENCE_UNAVAILABLE');
        throw error;
      }
    }
    const intent = await this.claims.recordSubmissionIntent(instructionId, owner, new Date(), claimVersion);
    if (!intent) throw new ConflictException('Payout claim expired before durable submission intent.');
    const row = await this.instructions.findOne({ _id: instructionId, state: 'SUBMISSION_IN_PROGRESS',
      claimOwner: owner, claimVersion }).select('+encryptedDestinationSnapshot').exec();
    if (!row?.providerOperationId || !row.encryptedDestinationSnapshot || !row.claimExpiresAt
      || row.claimExpiresAt <= new Date()) throw new ConflictException('Durable payout intent or claim is incomplete.');
    this.assertInstructionProvider(row, config, true);
    await this.auditCurrent(row, 'SUBMISSION_INTENT', 'DISPATCH_CLAIMED');
    this.config(true); // A newly enabled emergency suspension stops submission after commitment.
    if (this.shuttingDown) {
      throw new ServiceUnavailableException('Payout worker is shutting down gracefully before external submission.');
    }
    await this.recovery?.assertNotSuspended({
      providerId: config.providerId,
      fundingSourceReference: config.fundingSourceId,
      method: row.method,
      divisionId: String(row.divisionId),
      employeeProfileId: String(row.employeeProfileId),
      actionScope: 'EXTERNAL_DISPATCH',
    });
    if (this.financialSecurity) {
      const risk = await this.financialSecurity.evaluateExposureAndRisk({
        entityType: 'INSTRUCTION',
        entityId: instructionId,
        pickupId: String(row.pickupId),
        instructionId,
        customerId: String(row.customerId),
        divisionId: String(row.divisionId),
        employeeProfileId: String(row.employeeProfileId),
        providerId: config.providerId,
        fundingContextId: config.fundingSourceId,
        method: row.method,
        amountPaise: row.amountPaise,
        environment: config.environment,
      });
      if (['REJECTED', 'SUSPENDED', 'TEMPORARILY_BLOCKED', 'REVIEW_REQUIRED'].includes(risk.decision)) {
        throw new ConflictException(`External payout submission blocked by financial security control (${risk.decision}).`);
      }
      await this.financialSecurity.transitionExposureState(`pickup:${String(row.pickupId)}`, 'SUBMITTED');
    }
    await this.auditCurrent(row, 'PROVIDER_SUBMISSION_ATTEMPT', 'SUBMISSION_IN_PROGRESS');
    let result: PayoutResult;
    try {
      result = await this.withTimeout(this.provider.payoutCreation.execute({ instructionId,
        idempotencyKey: row.providerOperationId, amountPaise: row.amountPaise, currency: 'INR',
        encryptedDestinationSnapshot: row.encryptedDestinationSnapshot,
        method: row.method === 'UPI' ? 'UPI' : 'BANK_TRANSFER',
        ...(providerRecipientReference ? { providerRecipientReference } : {}) }), config.timeoutMs);
      assertPayoutResult(result);
    } catch (error) {
      const failure = await this.classifyFailure(error, config, 'SUBMISSION');
      await this.recordResult(instructionId, owner, claimVersion, null, failure.config, failure.action);
      if (this.financialSecurity) {
        await this.financialSecurity.transitionExposureState(`pickup:${String(row.pickupId)}`, 'UNKNOWN_OUTCOME');
        await this.financialSecurity.raiseOperationalAlert({
          alertKey: `provider_submission_unknown:${instructionId}`,
          category: failure.action.includes('AUTH') ? 'PROVIDER_AUTH_FAILURE' : 'UNKNOWN_OUTCOME_SUBMISSION',
          severity: 'HIGH',
          divisionId: String(row.divisionId),
          safeSummary: `Payout submission entered UNKNOWN_OUTCOME (${failure.action}) for instruction ${instructionId}; exposure retained.`,
        });
      }
      if (this.recovery) {
        await this.recovery.recordFailureOrHold(row, {
          code: failure.action.includes('TIMEOUT')
            ? 'TIMEOUT'
            : failure.action.includes('RATE_LIMITED')
              ? 'RATE_LIMITED'
              : 'UNKNOWN',
          submissionMayHaveOccurred: true,
          retryAfterMs: failure.config.enquiryDelayMs,
          reason: failure.action,
        });
      }
      return { instructionId, state: 'UNKNOWN_OUTCOME' };
    }
    const state = await this.recordResult(instructionId, owner, claimVersion, result, config, 'PROVIDER_RESPONSE');
    if (result.rawEvidence !== undefined) {
      if (!Buffer.isBuffer(result.rawEvidence)) throw new ConflictException('Authenticated status evidence must preserve the provider response bytes.');
      await this.payoutEvents.process({ providerId: config.providerId, environment: config.environment,
        source: 'SUBMISSION_RESPONSE', rawBody: result.rawEvidence, headers: {}, receivedAt: result.observedAt });
      const current = await this.instructions.findById(instructionId).select('state').exec();
      return { instructionId, state: current?.state || state };
    }
    return { instructionId, state };
  }

  /** A submitted instruction is only enquired, never submitted a second time. */
  async recover(instructionId: string): Promise<{ instructionId: string; state: string }> {
    const config = this.config(false); // Emergency suspension must not block authenticated recovery.
    const owner = randomUUID();
    const row = await this.claims.claimRecovery(instructionId, owner, new Date(), config.leaseMs);
    if (!row?.providerOperationId) throw new ConflictException('No durable provider operation is available for enquiry.');
    this.assertInstructionProvider(row, config, true);
    await this.auditCurrent(row, 'STATUS_ENQUIRY_STARTED', row.state);
    if (!this.provider.capabilities.statusEnquiry || !this.provider.statusEnquiry.supported) {
      const state = await this.recordResult(instructionId, owner, row.claimVersion, null, config, 'ENQUIRY_UNSUPPORTED', true);
      return { instructionId, state };
    }
    let result: PayoutResult;
    try { result = await this.withTimeout(this.provider.statusEnquiry.execute(row.providerOperationId), config.timeoutMs);
      assertPayoutResult(result); }
    catch (error) {
      const failure = await this.classifyFailure(error, config, 'ENQUIRY');
      const state = await this.recordResult(instructionId, owner, row.claimVersion, null, failure.config, failure.action, true);
      return { instructionId, state };
    }
    const state = await this.recordResult(instructionId, owner, row.claimVersion, result, config, 'ENQUIRY_RESPONSE', true);
    if (result.rawEvidence !== undefined) {
      if (!Buffer.isBuffer(result.rawEvidence)) throw new ConflictException('Authenticated status evidence must preserve the provider response bytes.');
      await this.payoutEvents.process({ providerId: config.providerId, environment: config.environment,
        source: 'STATUS_ENQUIRY', rawBody: result.rawEvidence, headers: {}, receivedAt: result.observedAt });
      const current = await this.instructions.findById(instructionId).select('state').exec();
      return { instructionId, state: current?.state || state };
    }
    return { instructionId, state };
  }

  async recoverExpiredUnsubmitted(instructionId: string): Promise<boolean> {
    this.config(false);
    const recovered = await this.claims.recoverExpired(instructionId);
    if (recovered) {
      const row = await this.instructions.findById(instructionId).exec();
      if (row) await this.auditCurrent(row, 'CLAIM_RECOVERED', 'DISPATCH_CLAIMED');
    }
    return recovered;
  }

  private async auditOnce(instructionId: string, action: string, requiredState?: string): Promise<void> {
    await this.transactions.runInTransaction(async session => {
      const row = await this.instructions.findById(instructionId).session(session);
      if (!row || (requiredState && row.state !== requiredState)) return;
      const prior = await this.auditEvents.findOne({ instructionId, action,
        claimVersion: row.claimVersion || 0 }).session(session);
      if (!prior) await this.audit(row, action, row.state, session);
    });
  }

  private async auditCurrent(row: PaymentInstructionDocument, action: string, priorState: string): Promise<void> {
    await this.transactions.runInTransaction(async session => { await this.audit(row, action, priorState, session); });
  }

  private async deferUnsubmittedClaim(instructionId: string, owner: string, claimVersion: number,
    config: PayoutRuntimeConfig, reason: 'FUNDING_EVIDENCE_UNAVAILABLE' | 'FUNDING_INSUFFICIENT'): Promise<void> {
    await this.transactions.runInTransaction(async session => {
      const row = await this.instructions.findOne({ _id: instructionId, state: 'DISPATCH_CLAIMED',
        claimOwner: owner, claimVersion, submissionIntentAt: null }).session(session);
      if (!row) return;
      const previous = row.state;
      const changed = await this.instructions.updateOne({ _id: row._id, state: previous,
        claimOwner: owner, claimVersion, submissionIntentAt: null }, { $set: {
        state: 'COMMITTED_NOT_DISPATCHABLE', dispatchEligible: false,
        dispatchBlockReason: reason, claimOwner: null, claimExpiresAt: null,
        nextAttemptAt: new Date(Date.now() + config.enquiryDelayMs),
      } }, { session });
      if (changed.modifiedCount !== 1) throw new ConflictException('Funding hold conflicted with a payout state change.');
      row.state = 'COMMITTED_NOT_DISPATCHABLE'; row.dispatchEligible = false;
      row.dispatchBlockReason = reason; row.claimOwner = null; row.claimExpiresAt = null;
      await this.audit(row, reason, previous, session);
    });
  }

  private async recordResult(instructionId: string, owner: string, claimVersion: number, result: PayoutResult | null,
    config: PayoutRuntimeConfig, action: string, enquiry = false): Promise<string> {
    return this.transactions.runInTransaction(async session => {
      const row = await this.instructions.findOne({ _id: instructionId, claimOwner: owner, claimVersion,
        submissionIntentAt: { $ne: null }, claimExpiresAt: { $gt: new Date() } }).session(session);
      if (!row) throw new ConflictException('Stale payout worker cannot change authoritative state.');
      const previous = row.state;
      const state = result?.rawEvidence !== undefined || (enquiry && result !== null) ? previous
        : !result ? (action === 'ENQUIRY_UNSUPPORTED' ? 'RECONCILIATION_REQUIRED' : 'UNKNOWN_OUTCOME')
        : result.outcome === 'ACCEPTED' ? 'PROVIDER_ACCEPTED'
          : result.outcome === 'PROCESSING' ? 'PROCESSING'
            : result.outcome === 'DEFINITIVELY_FAILED' ? 'DEFINITIVELY_FAILED'
              : result.outcome === 'RECONCILIATION_REQUIRED' || result.outcome === 'REVERSED' ? 'RECONCILIATION_REQUIRED'
                : result.outcome === 'UNKNOWN' ? 'UNKNOWN_OUTCOME' : 'PENDING_CONFIRMATION';
      if (row.providerPayoutReference && result?.providerPayoutReference
        && row.providerPayoutReference !== result.providerPayoutReference) throw new ConflictException('Provider payout reference changed.');
      const observedAt = result?.observedAt instanceof Date && Number.isFinite(result.observedAt.getTime())
        ? result.observedAt : new Date();
      const changed = await this.instructions.updateOne({ _id: instructionId, state: previous, claimOwner: owner,
        claimVersion, claimExpiresAt: { $gt: new Date() } }, { $set: { state,
          claimOwner: null, claimExpiresAt: null, lastProviderOutcome: result?.outcome || 'UNKNOWN',
          lastProviderObservedAt: observedAt, ...(enquiry ? { lastEnquiryAt: new Date() } : {}),
          ...(result?.providerPayoutReference ? { providerPayoutReference: result.providerPayoutReference } : {}),
          dispatchBlockReason: state === 'UNKNOWN_OUTCOME' || state === 'RECONCILIATION_REQUIRED'
            || state === 'DEFINITIVELY_FAILED' ? 'PROVIDER_OUTCOME_REQUIRES_RECONCILIATION' : '',
          nextAttemptAt: new Date(Date.now() + config.enquiryDelayMs),
        } }, { session });
      if (changed.modifiedCount !== 1) throw new ConflictException('Payout outcome changed concurrently.');
      row.state = state; row.providerPayoutReference = result?.providerPayoutReference || row.providerPayoutReference;
      await this.audit(row, action, previous, session, observedAt);
      return state;
    });
  }

  private async withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([work, new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error('PAYOUT_PROVIDER_TIMEOUT')), timeoutMs);
    })]); }
    finally { if (timer) clearTimeout(timer); }
  }

  private async classifyFailure(error: unknown, config: PayoutRuntimeConfig, phase: 'SUBMISSION' | 'ENQUIRY') {
    let action = error instanceof Error && error.message === 'PAYOUT_PROVIDER_TIMEOUT'
      ? `${phase}_TIMEOUT` : `${phase}_UNKNOWN`;
    let delay = config.enquiryDelayMs;
    if (this.provider.errorNormalization.supported) {
      try {
        const failure = await this.provider.errorNormalization.execute(error);
        if (failure.code === 'RATE_LIMITED') action = `${phase}_RATE_LIMITED`;
        if (failure.retryAfterMs !== undefined && Number.isSafeInteger(failure.retryAfterMs)
          && failure.retryAfterMs > 0 && failure.retryAfterMs <= 3_600_000) delay = Math.max(delay, failure.retryAfterMs);
      } catch { /* A failed classifier never converts an uncertain outcome into failure. */ }
    }
    return { action, config: { ...config, enquiryDelayMs: delay } };
  }
}

/** The sole runtime registration until a provider is approved. */
export const disabledRuntimeProvider = disabledPayoutProvider;
