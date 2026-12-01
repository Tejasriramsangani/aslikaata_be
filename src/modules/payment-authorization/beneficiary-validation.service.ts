import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model, type ClientSession } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { Beneficiary, BeneficiaryEvent, type BeneficiaryDocument, type BeneficiaryEventDocument } from '../beneficiaries/beneficiary.schema.js';
import { approvedNamePolicy, bindVerification, recipientNameDecision } from '../beneficiaries/beneficiary-verification.js';
import { encryptDestination } from '../beneficiaries/beneficiary-data.js';
import { User, UserStatus, type UserDocument } from '../identity/schemas/user.schema.js';
import { PayoutBeneficiaryLink, type PayoutBeneficiaryLinkDocument, registeredContactReference,
  registeredRecipientReference } from './payout-beneficiary-link.schema.js';
import type { BeneficiaryVerificationProvider, ProviderValidationRequest, ProviderValidationResult } from './payout-execution.js';
import { BENEFICIARY_VERIFICATION_PROVIDER } from './provider.tokens.js';
import { PayoutBeneficiaryLinkService } from './payout-beneficiary-link.service.js';
import { VerificationEntitlementService, type AuthorizeVerificationChargeInput } from './verification-entitlement.service.js';
import { FinancialSecurityService } from './financial-security.service.js';

export type VerificationReconciliationDecision =
  | 'AWAIT_PROVIDER_EVIDENCE'
  | 'ESCALATE_INVESTIGATION'
  | 'REQUEST_CUSTOMER_CORRECTION'
  | 'REJECT_DESTINATION'
  | 'CONFIRM_DEFINITIVE_NON_EXECUTION';

/** Provider I/O is always outside MongoDB transactions. Production binding remains disabled. */
@Injectable()
export class BeneficiaryValidationService {
  constructor(
    @InjectModel(Beneficiary.name) private readonly beneficiaries: Model<BeneficiaryDocument>,
    @InjectModel(BeneficiaryEvent.name) private readonly events: Model<BeneficiaryEventDocument>,
    @InjectModel(PayoutBeneficiaryLink.name) private readonly links: Model<PayoutBeneficiaryLinkDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly transactions: TransactionRunner,
    @Inject(BENEFICIARY_VERIFICATION_PROVIDER) private readonly provider: BeneficiaryVerificationProvider,
    private readonly registrations: PayoutBeneficiaryLinkService,
    @Optional() private readonly entitlement?: VerificationEntitlementService,
    @Optional() private readonly financialSecurity?: FinancialSecurityService,
  ) {}

  private ready(method: 'UPI' | 'BANK_TRANSFER') {
    const expectedEnvironment = process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT;
    const capability = method === 'UPI' ? this.provider.verificationCapabilities.upiVerification
      : this.provider.verificationCapabilities.bankAccountVerification;
    if (process.env.BENEFICIARY_PROVIDER_VALIDATION_ENABLED !== 'true'
      || !this.provider.configurationReady || this.provider.environment !== 'PRODUCTION'
      || this.provider.id !== process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID
      || expectedEnvironment !== this.provider.environment || !capability
      || !this.provider.verificationCapabilities.recipientNameEvidence
      || (this.provider.requiresBeneficiaryRegistration
        && (!this.provider.verificationCapabilities.beneficiaryRegistration || !this.provider.beneficiaryRegistration.supported))
      || !(method === 'UPI' ? this.provider.upiVerification : this.provider.bankVerification).supported) {
      throw new ServiceUnavailableException('Provider account validation is unavailable.');
    }
    return approvedNamePolicy();
  }

  private async audit(row: BeneficiaryDocument, action: string, reason: string, session: ClientSession,
    evidence: { providerId?: string; providerEnvironment?: string; providerReference?: string;
      destinationFingerprint?: string; verificationState?: string; nameDecision?: string } = {}) {
    await this.events.create([{ correlationKey: `${action}:${randomUUID()}`, action,
      actorId: String(row.customerId), actorRole: 'CUSTOMER', customerId: String(row.customerId),
      beneficiaryId: String(row._id), beneficiaryVersion: row.version, reason, ...evidence }], { session, ordered: true });
  }

  private async owned(customerId: string, id: string, session: ClientSession) {
    const row = await this.beneficiaries.findById(id).select('+encryptedDestination +fingerprint').session(session);
    const user = await this.users.findById(customerId).session(session);
    if (!row) throw new NotFoundException('Payment destination not found.');
    if (String(row.customerId) !== customerId || user?.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Payment destination is unavailable.');
    }
    if (!row.active || row.blocked || row.approvalStatus !== 'APPROVED') {
      throw new ConflictException('Payment destination requires customer approval or review.');
    }
    return row;
  }

  private async mapping(row: BeneficiaryDocument, session: ClientSession) {
    if (!this.provider.requiresBeneficiaryRegistration) return null;
    const environment = this.provider.environment;
    if (environment === 'DISABLED') throw new ServiceUnavailableException('Provider mapping is unavailable.');
    const link = await this.links.findOne({ beneficiaryId: String(row._id), beneficiaryVersion: row.version,
      customerId: String(row.customerId), providerId: this.provider.id, environment })
      .select('+destinationFingerprint').session(session);
    const recipientReference = registeredRecipientReference(link);
    if (!link || !recipientReference
      || link.destinationFingerprint !== row.fingerprint
      || link.maskedDestination !== row.maskedDestination) {
      throw new ConflictException('Current provider fund account mapping is required.');
    }
    return link;
  }

  private requestInput(row: BeneficiaryDocument, link: PayoutBeneficiaryLinkDocument | null): ProviderValidationRequest {
    return { method: row.method, ...(link ? { registration: { recipientReference: registeredRecipientReference(link) || '',
      contactReference: registeredContactReference(link) } } : {}),
      encryptedDestination: row.encryptedDestination, keyVersion: row.keyVersion };
  }

  private async applyResult(customerId: string, id: string, token: string, link: PayoutBeneficiaryLinkDocument | null,
    result: ProviderValidationResult) {
    return this.transactions.runInTransaction(async session => {
      const row = await this.owned(customerId, id, session);
      if (row.verificationRequestToken !== token || row.verificationVersion !== row.version
        || row.verificationFingerprint !== row.fingerprint || row.verificationMethod !== row.method
        || (row.verificationRecipientReference || row.verificationFundAccountId || null)
          !== (registeredRecipientReference(link) || null)
        || row.verificationEnvironment !== this.provider.environment
        || result.providerId !== this.provider.id || result.environment !== this.provider.environment
        || (link && result.recipientReference !== registeredRecipientReference(link))
        || !/^[A-Za-z0-9_:-]{4,100}$/.test(result.reference)
        || !Number.isFinite(result.observedAt?.getTime())
        || !row.verificationRequestedAt
        || result.observedAt.getTime() < row.verificationRequestedAt.getTime() - 30_000
        || result.observedAt.getTime() > Date.now() + 30_000) {
        throw new ConflictException('Stale or mismatched provider validation result.');
      }
      const policy = this.ready(row.method);
      if (row.verificationNamePolicyVersion !== policy.version) {
        throw new ConflictException('Validation policy changed during provider request.');
      }
      const decision = recipientNameDecision(result.registeredName, row.displayName);
      const state = result.state === 'ACTIVE' && decision !== 'EXACT_MATCH' ? 'REVIEW_REQUIRED' : result.state;
      if (row.verificationReference === result.reference && row.verificationRequestState === state
        && row.verificationNameDecision === decision) {
        return { verificationStatus: row.verificationStatus, verificationState: state,
          nameDecision: decision, reference: row.verificationReference, expiresAt: row.verificationExpiresAt };
      }
      row.verificationReference = result.reference;
      row.verificationNameDecision = decision;
      const registeredName = result.registeredName?.trim();
      const registeredNameCipher = registeredName ? encryptDestination(registeredName) : null;
      row.verificationRegisteredNameEncrypted = registeredNameCipher?.encrypted || null;
      row.verificationRegisteredNameKeyVersion = registeredNameCipher?.keyVersion || null;
      row.verificationNamePolicyVersion = policy.version;
      row.verificationProviderState = result.state;
      row.verificationObservedAt = result.observedAt;
      row.verificationNameReviewedBy = null;
      row.verificationNameReviewedAt = null;
      row.verificationNameReviewReason = null;
      row.verificationRequestState = state;
      row.verificationStatus = result.state === 'FAILED' || result.state === 'INACTIVE' ? 'FAILED' : 'PENDING';
      row.verifiedAt = null;
      row.verificationExpiresAt = null;
      row.verificationFailureReason = result.state === 'INACTIVE' ? 'INACTIVE_DESTINATION' : null;
      if (result.state === 'ACTIVE' && decision === 'EXACT_MATCH') {
        const bound = bindVerification({ beneficiaryId: id, beneficiaryVersion: row.version,
          destinationFingerprint: row.fingerprint, method: row.method,
          recipientReference: registeredRecipientReference(link),
          customerApprovedName: row.displayName, evidence: result, policy });
        row.verificationStatus = 'VERIFIED';
        row.verifiedAt = bound.observedAt;
        row.verificationExpiresAt = bound.expiresAt;
      }
      await row.save({ session });
      await this.audit(row, result.state === 'ACTIVE' && decision !== 'EXACT_MATCH'
        ? 'BENEFICIARY_NAME_REVIEW_REQUIRED' : 'BENEFICIARY_PROVIDER_RESULT',
      `Provider validation ${row.verificationRequestState}; recipient name ${decision}`, session, {
        providerId: result.providerId, providerEnvironment: result.environment,
        providerReference: result.reference, destinationFingerprint: row.fingerprint,
        verificationState: result.state, nameDecision: decision,
      });
      return { verificationStatus: row.verificationStatus, verificationState: row.verificationRequestState,
        nameDecision: decision, reference: row.verificationReference, expiresAt: row.verificationExpiresAt };
    });
  }

  async request(
    customerId: string,
    id: string,
    options?: {
      merchantContext?: string;
      chargeApproval?: AuthorizeVerificationChargeInput['chargeApproval'];
      preAuthorizedOperationId?: string;
    },
  ) {
    if (this.provider.requiresBeneficiaryRegistration) {
      const current = await this.transactions.runInTransaction(session => this.owned(customerId, id, session));
      await this.registrations.registerForVerification(String(current._id));
    }
    // A durable claim precedes the chargeable provider POST. Unknown outcomes are never blindly re-posted.
    const claim = await this.transactions.runInTransaction(async session => {
      const row = await this.owned(customerId, id, session);
      const policy = this.ready(row.method);
      if (this.financialSecurity) {
        const risk = await this.financialSecurity.evaluateExposureAndRisk(
          {
            entityType: 'BENEFICIARY',
            entityId: String(row._id),
            customerId,
            beneficiaryId: String(row._id),
            divisionId: 'GLOBAL',
            method: row.method,
            amountPaise: 100,
          },
          session,
        );
        if (risk.decision === 'REJECTED' || risk.decision === 'SUSPENDED') {
          throw new ForbiddenException(`Beneficiary verification blocked by financial security policy (${risk.decision}).`);
        }
      }
      const previous = row.verificationRequestState;
      const expired = row.verificationStatus === 'VERIFIED'
        && !!row.verificationExpiresAt && row.verificationExpiresAt.getTime() <= Date.now();
      const retryable = previous === 'FAILED' || previous === 'INACTIVE' || expired;
      if (row.verificationRequestToken && !retryable) {
        throw new ConflictException('Validation already exists; use status enquiry or authorized review.');
      }
      if (row.verificationStatus === 'VERIFIED' && !expired) {
        throw new ConflictException('Current verification is still valid.');
      }
      if (retryable) {
        const cooldownHours = Number(process.env.BENEFICIARY_VERIFICATION_RETRY_COOLDOWN_HOURS);
        if (!Number.isSafeInteger(cooldownHours) || cooldownHours < 1 || cooldownHours > 720) {
          throw new ServiceUnavailableException('Approved re-verification policy is unavailable.');
        }
        if (!row.verificationRequestedAt
          || Date.now() - row.verificationRequestedAt.getTime() < cooldownHours * 3_600_000) {
          throw new ConflictException('Re-verification cooldown has not elapsed.');
        }
      }
      const link = await this.mapping(row, session);
      const token = options?.preAuthorizedOperationId || randomUUID();
      if (this.entitlement && this.provider.environment !== 'DISABLED') {
        const merchantContext = options?.merchantContext || process.env.BENEFICIARY_VERIFICATION_MERCHANT_CONTEXT || 'DEFAULT';
        if (options?.preAuthorizedOperationId) {
          const authPolicy = await this.entitlement.getActiveEntitlement(
            this.provider.id, this.provider.environment, row.method, merchantContext, session,
          );
          await this.entitlement.enforceAbuseLimits(authPolicy, customerId, String(row._id), row.version, session);
          await this.entitlement.consumePreAuthorizedCharge(
            options.preAuthorizedOperationId, String(row._id), row.version, row.fingerprint, session,
          );
        } else {
          await this.entitlement.authorizeAndCommitCharge({
            operationId: token,
            customerId,
            beneficiaryId: String(row._id),
            beneficiaryVersion: row.version,
            destinationFingerprint: row.fingerprint,
            providerId: this.provider.id,
            providerEnvironment: this.provider.environment,
            method: row.method,
            merchantContext,
            chargeApproval: options?.chargeApproval,
          }, session);
        }
      }
      const changed = await this.beneficiaries.updateOne({ _id: row._id, version: row.version,
        fingerprint: row.fingerprint, verificationRequestToken: row.verificationRequestToken ?? null,
        verificationRequestState: row.verificationRequestState ?? null, active: true, blocked: false },
      { $set: { verificationRequestToken: token, verificationRequestState: 'REQUESTED',
        verificationRequestedAt: new Date(), verificationVersion: row.version,
        verificationFingerprint: row.fingerprint, verificationSource: this.provider.id,
        verificationNamePolicyVersion: policy.version,
        verificationEnvironment: this.provider.environment, verificationMethod: row.method,
        verificationRecipientReference: registeredRecipientReference(link) || null,
        verificationFundAccountId: null,
        verificationStatus: 'PENDING', verificationReference: null, verifiedAt: null,
        verificationExpiresAt: null, verificationProviderState: null, verificationObservedAt: null,
        verificationRegisteredNameEncrypted: null, verificationRegisteredNameKeyVersion: null,
        verificationNameReviewedBy: null, verificationNameReviewedAt: null,
        verificationNameReviewReason: null } }, { session });
      if (changed.modifiedCount !== 1) throw new ConflictException('Validation request already in progress.');
      if (expired) await this.audit(row, 'BENEFICIARY_VERIFICATION_EXPIRED',
        'Previous provider evidence expired before re-verification', session);
      await this.audit(row, 'BENEFICIARY_VERIFICATION_REQUESTED', 'Provider validation requested for current destination version', session);
      return { row, link, token };
    });
    let result: ProviderValidationResult;
    try {
      const capability = claim.row.method === 'UPI' ? this.provider.upiVerification : this.provider.bankVerification;
      result = await capability.execute(this.requestInput(claim.row, claim.link));
      if (this.entitlement) {
        await this.entitlement.markSubmitted(claim.token);
      }
    } catch {
      await this.transactions.runInTransaction(async session => {
        const row = await this.owned(customerId, id, session);
        if (row.verificationRequestToken !== claim.token) throw new ConflictException('Validation claim changed.');
        row.verificationRequestState = 'UNKNOWN';
        await row.save({ session });
        if (this.entitlement) {
          await this.entitlement.markChargeOutcomeUnknown(claim.token, 'Provider validation request outcome unknown', session);
        }
        await this.audit(row, 'BENEFICIARY_VERIFICATION_UNKNOWN', 'Provider request outcome unknown; no automatic retry', session);
      });
      throw new ServiceUnavailableException('Validation outcome is unknown; contact support before retrying.');
    }
    return this.applyResult(customerId, id, claim.token, claim.link, result);
  }

  async enquire(customerId: string, id: string) {
    const state = await this.transactions.runInTransaction(async session => {
      const row = await this.owned(customerId, id, session);
      this.ready(row.method);
      if (!row.verificationReference || !row.verificationRequestToken) {
        throw new ConflictException('No provider validation reference is available for enquiry.');
      }
      return { row, link: await this.mapping(row, session) };
    });
    if (!this.provider.validationEnquiry?.supported) throw new ServiceUnavailableException('Validation enquiry is unavailable.');
    const result = await this.provider.validationEnquiry.execute({ reference: state.row.verificationReference!,
      input: this.requestInput(state.row, state.link) });
    return this.applyResult(customerId, id, state.row.verificationRequestToken!, state.link, result);
  }

  async enquireAsOperator(actor: CurrentUserPayload, beneficiaryId: string) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required for operational verification enquiry.');
    }
    const state = await this.transactions.runInTransaction(async session => {
      const row = await this.beneficiaries.findById(beneficiaryId).select('+encryptedDestination +fingerprint').session(session);
      if (!row || !row.active || row.blocked || row.approvalStatus !== 'APPROVED') {
        throw new NotFoundException('Active approved beneficiary not found.');
      }
      this.ready(row.method);
      if (!row.verificationRequestToken) {
        throw new ConflictException('No verification operation identity is available for enquiry.');
      }
      if (row.verificationSource !== this.provider.id || row.verificationEnvironment !== this.provider.environment) {
        throw new ConflictException('Verification operation provider or environment does not match active provider.');
      }
      if (row.verificationVersion !== row.version || row.verificationFingerprint !== row.fingerprint) {
        throw new ConflictException('Verification operation no longer matches the current beneficiary version.');
      }
      return { row, link: await this.mapping(row, session) };
    });

    const reference = state.row.verificationReference || state.row.verificationRequestToken!;
    if (!this.provider.validationEnquiry?.supported) {
      await this.transactions.runInTransaction(async session => {
        const row = await this.beneficiaries.findById(beneficiaryId).select('+fingerprint').session(session);
        if (!row) return;
        if (row.verificationRequestState === 'REQUESTED') {
          row.verificationRequestState = 'UNKNOWN';
          await row.save({ session });
        }
        await this.events.create([{
          correlationKey: `VERIFICATION_ENQUIRY_UNSUPPORTED:${randomUUID()}`,
          action: 'VERIFICATION_ENQUIRY_UNSUPPORTED',
          actorId: actor.userId,
          actorRole: 'SUPER_ADMIN',
          customerId: String(row.customerId),
          beneficiaryId: String(row._id),
          beneficiaryVersion: row.version,
          providerId: row.verificationSource,
          providerEnvironment: row.verificationEnvironment,
          providerReference: reference,
          destinationFingerprint: row.fingerprint,
          verificationState: row.verificationRequestState || 'UNKNOWN',
          reason: 'Selected verification provider does not support status enquiry; reconciliation hold preserved',
        }], { session, ordered: true });
      });
      throw new ServiceUnavailableException('Verification status enquiry is unsupported; reconciliation hold preserved.');
    }

    const result = await this.provider.validationEnquiry.execute({
      reference,
      input: this.requestInput(state.row, state.link),
    });
    return this.applyResult(String(state.row.customerId), beneficiaryId, state.row.verificationRequestToken!, state.link, result);
  }

  async reconcileUnknownVerification(
    actor: CurrentUserPayload,
    beneficiaryId: string,
    decision: string | undefined,
    reason: string | undefined,
    evidence?: { evidenceReference?: string },
  ) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required for verification reconciliation.');
    }
    const allowed: readonly VerificationReconciliationDecision[] = [
      'AWAIT_PROVIDER_EVIDENCE',
      'ESCALATE_INVESTIGATION',
      'REQUEST_CUSTOMER_CORRECTION',
      'REJECT_DESTINATION',
      'CONFIRM_DEFINITIVE_NON_EXECUTION',
    ];
    if (!allowed.includes(decision as VerificationReconciliationDecision)) {
      throw new BadRequestException('A supported verification reconciliation decision is required; manual active verification is prohibited.');
    }
    const note = typeof reason === 'string' ? reason.trim() : '';
    if (note.length < 10 || note.length > 500) {
      throw new ConflictException('A reconciliation reason of 10 to 500 characters is required.');
    }
    const typedDecision = decision as VerificationReconciliationDecision;

    return this.transactions.runInTransaction(async session => {
      const row = await this.beneficiaries.findById(beneficiaryId).select('+fingerprint').session(session);
      if (!row || !row.active || row.blocked || row.approvalStatus !== 'APPROVED') {
        throw new NotFoundException('Active approved beneficiary not found.');
      }
      if (!['UNKNOWN', 'REQUESTED', 'REVIEW_REQUIRED'].includes(row.verificationRequestState || '')) {
        throw new ConflictException('Beneficiary verification is not awaiting reconciliation.');
      }

      if (typedDecision === 'CONFIRM_DEFINITIVE_NON_EXECUTION') {
        const ref = evidence?.evidenceReference?.trim();
        if (!ref || ref.length < 4) {
          throw new ConflictException('Trusted provider non-execution evidenceReference is required.');
        }
        const operationId = row.verificationRequestToken;
        if (operationId && this.entitlement) {
          await this.entitlement.recordChargeOutcome(
            operationId,
            'DEFINITIVELY_NOT_CHARGED',
            { evidenceReference: ref, reason: note },
            { userId: actor.userId, role: 'SUPER_ADMIN' },
            session,
          );
        }
        row.verificationStatus = 'FAILED';
        row.verificationRequestState = 'FAILED';
        row.verificationFailureReason = 'CONFIRMED_NON_EXECUTION';
        row.verifiedAt = null;
        row.verificationExpiresAt = null;
      } else if (typedDecision === 'REQUEST_CUSTOMER_CORRECTION') {
        row.verificationStatus = 'PENDING';
        row.verificationRequestState = 'CORRECTION_REQUIRED';
        row.verifiedAt = null;
        row.verificationExpiresAt = null;
      } else if (typedDecision === 'REJECT_DESTINATION') {
        row.active = false;
        row.blocked = true;
        row.approvalStatus = 'REJECTED';
        row.verificationStatus = 'FAILED';
        row.verificationRequestState = 'REJECTED';
        row.verificationFailureReason = 'AUTHORIZED_RECONCILIATION_REJECTION';
        row.deactivatedAt = new Date();
        row.verifiedAt = null;
        row.verificationExpiresAt = null;
      } else {
        row.verificationRequestState = 'UNKNOWN';
        row.verificationStatus = 'PENDING';
        row.verifiedAt = null;
        row.verificationExpiresAt = null;
      }

      await row.save({ session });
      await this.events.create([{
        correlationKey: `VERIFICATION_RECONCILIATION:${randomUUID()}`,
        action: typedDecision,
        actorId: actor.userId,
        actorRole: 'SUPER_ADMIN',
        customerId: String(row.customerId),
        beneficiaryId: String(row._id),
        beneficiaryVersion: row.version,
        providerId: row.verificationSource || null,
        providerEnvironment: row.verificationEnvironment || null,
        providerReference: evidence?.evidenceReference?.trim() || row.verificationReference || row.verificationRequestToken || null,
        destinationFingerprint: row.fingerprint,
        verificationState: row.verificationRequestState,
        reason: note,
      }], { session, ordered: true });

      return {
        id: String(row._id),
        decision: typedDecision,
        verificationStatus: row.verificationStatus,
        verificationRequestState: row.verificationRequestState,
      };
    });
  }
}
