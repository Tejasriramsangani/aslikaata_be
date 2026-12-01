import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type ClientSession } from 'mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { Pickup, type PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus, SettlementPreference } from '../pickups/schemas/pickup-status.enum.js';
import { EmployeeProfile, EmployeeStatus, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { User, UserStatus, type UserDocument } from '../identity/schemas/user.schema.js';
import { Division, type DivisionDocument } from '../routing/schemas/division.schema.js';
import { Beneficiary, type BeneficiaryDocument, PickupBeneficiarySelection, type PickupBeneficiarySelectionDocument } from '../beneficiaries/beneficiary.schema.js';
import { FundReservation, type FundReservationDocument } from '../fund-authorization/schemas/fund-authorization.schema.js';
import { FundAuthorizationService } from '../fund-authorization/fund-authorization.service.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { TransactionAuthorization, type TransactionAuthorizationDocument, PaymentInstruction, type PaymentInstructionDocument, PaymentAuthorizationEvent, type PaymentAuthorizationEventDocument } from './payment-authorization.schema.js';
import { PhysicalCashService } from '../operations/physical-cash.service.js';
import { approvedNamePolicy, assertCurrentVerification } from '../beneficiaries/beneficiary-verification.js';
import type { BeneficiaryVerificationProvider, PayoutProvider } from './payout-execution.js';
import { PayoutBeneficiaryLink, type PayoutBeneficiaryLinkDocument,
  registeredRecipientReference } from './payout-beneficiary-link.schema.js';
import { BENEFICIARY_VERIFICATION_PROVIDER } from './provider.tokens.js';
import { PAYOUT_PROVIDER, PAYOUT_RECIPIENT_SAFETY } from './provider.tokens.js';
import type { RecipientSafetyCheck } from './payout-runtime.service.js';
import { FinancialSecurityService } from './financial-security.service.js';
import { PayoutRecoveryService } from './payout-recovery.service.js';

const challengeStatuses = new Set([PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING, PickupStatus.SETTLED]);

@Injectable()
export class PaymentAuthorizationService {
  constructor(
    @InjectModel(TransactionAuthorization.name) private readonly authorizations: Model<TransactionAuthorizationDocument>,
    @InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>,
    @InjectModel(PaymentAuthorizationEvent.name) private readonly events: Model<PaymentAuthorizationEventDocument>,
    @InjectModel(Pickup.name) private readonly pickups: Model<PickupDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employees: Model<EmployeeProfileDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Division.name) private readonly divisions: Model<DivisionDocument>,
    @InjectModel(Beneficiary.name) private readonly beneficiaries: Model<BeneficiaryDocument>,
    @InjectModel(PickupBeneficiarySelection.name) private readonly selections: Model<PickupBeneficiarySelectionDocument>,
    @InjectModel(FundReservation.name) private readonly reservations: Model<FundReservationDocument>,
    @InjectModel(AdminCredential.name) private readonly credentials: Model<AdminCredentialDocument>,
    private readonly fundAuthorization: FundAuthorizationService,
    @Optional() @Inject(BENEFICIARY_VERIFICATION_PROVIDER) private readonly verificationProvider?: BeneficiaryVerificationProvider,
    @Optional() @Inject(PAYOUT_PROVIDER) private readonly payoutProvider?: PayoutProvider,
    @Optional() private readonly physicalCash?: PhysicalCashService,
    @Optional() @InjectModel(PayoutBeneficiaryLink.name) private readonly providerLinks?: Model<PayoutBeneficiaryLinkDocument>,
    @Optional() @Inject(PAYOUT_RECIPIENT_SAFETY) private readonly recipientSafety?: RecipientSafetyCheck,
    @Optional() private readonly financialSecurity?: FinancialSecurityService,
    @Optional() private readonly recovery?: PayoutRecoveryService,
  ) {}

  enabled() { return process.env.ENABLE_TRANSACTION_AUTHORIZATION === 'true'; }
  private onlineEnabled(method: 'UPI' | 'BANK_TRANSFER') {
    if (process.env.ENABLE_ONLINE_PAYMENT_COMMITMENT !== 'true' || process.env.ENABLE_CUSTOMER_BENEFICIARIES !== 'true'
      || process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION !== 'true') {
      throw new ServiceUnavailableException('Online transaction authorization is not configured.');
    }
    const expectedEnvironment = process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT;
    const provider = this.verificationProvider;
    const methodSupported = method === 'UPI' ? provider?.verificationCapabilities.upiVerification
      : provider?.verificationCapabilities.bankAccountVerification;
    if (!provider?.configurationReady
      || provider.id !== process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID
      || provider.environment !== expectedEnvironment || !methodSupported
      || !provider.verificationCapabilities.recipientNameEvidence
      || !process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID
      || /^mock|test|local/i.test(process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID)
      || (process.env.NODE_ENV !== 'test' && expectedEnvironment !== 'PRODUCTION')
      || (expectedEnvironment === 'SANDBOX' && process.env.NODE_ENV !== 'test')) {
      throw new ServiceUnavailableException('Approved beneficiary verification provider is required for online authorization.');
    }
  }
  private async canonicalId(divisionId: string, session: ClientSession) {
    const division = await this.divisions.findById(divisionId).session(session);
    const ownerId = division ? String(division.operationalOwnerDivisionId || division._id) : null;
    const owner = ownerId ? await this.divisions.findById(ownerId).session(session) : null;
    if (!owner?.isActive) throw new ForbiddenException('Service Location is not operational.');
    return ownerId!;
  }
  private async event(action: string, row: TransactionAuthorizationDocument, actorId: string, reason: string, session: ClientSession) {
    await this.events.create([{
      correlationKey: `${row.correlationKey}:${action}`, pickupId: row.pickupId, authorizationId: String(row._id),
      actorId, action, reason, summaryHash: row.summaryHash, amountPaise: row.amountPaise, method: row.method,
    }], { session, ordered: true });
  }
  private publicView(row: TransactionAuthorizationDocument, instruction?: PaymentInstructionDocument | null) {
    return { id: String(row._id), pickupId: String(row.pickupId), purpose: row.purpose, method: row.method,
      status: row.status, amountPaise: row.amountPaise, currency: row.currency, summaryHash: row.summaryHash,
      maskedDestination: row.maskedDestination || null, beneficiaryId: row.beneficiaryId || null,
      verificationStatus: row.method === 'CASH' ? 'NOT_APPLICABLE' : 'VERIFIED_AT_AUTHORIZATION',
      reservationId: row.reservationId || null, expiresAt: row.expiresAt, committedAt: row.committedAt || null,
      cashReservationId: row.cashReservationId || null, cashHandoverId: row.cashHandoverId || null,
      invalidationReason: row.invalidationReason || null, departurePermitted: row.method === 'CASH' && row.status === 'COMMITTED',
      instruction: instruction ? { id: String(instruction._id), state: instruction.state,
        dispatchEligible: instruction.dispatchEligible, amountPaise: instruction.amountPaise,
        maskedDestination: instruction.maskedDestination,
        confirmedAt: instruction.state === 'SUCCESSFUL' ? instruction.confirmedAt || null : null,
        providerPayoutReference: instruction.state === 'SUCCESSFUL' ? instruction.providerPayoutReference || null : null,
        paymentConfirmed: instruction.state === 'SUCCESSFUL',
        instructionEmployeeRestriction: instruction.state !== 'SUCCESSFUL',
        customerGuidance: instruction.state === 'SUCCESSFUL' ? 'Payout confirmed.'
          : instruction.state === 'DEFINITIVELY_FAILED' ? 'Payout failed. Support will review the payment obligation.'
            : instruction.state === 'UNKNOWN_OUTCOME' || instruction.state === 'RECONCILIATION_REQUIRED'
              ? 'Payment outcome is being reviewed. Do not request a replacement payment.'
              : 'Payment is pending provider confirmation.',
        reconciliationRequired: instruction.state === 'RECONCILIATION_REQUIRED'
          || instruction.state === 'UNKNOWN_OUTCOME' } : null };
  }
  private async eligible(pickup: PickupDocument, session: ClientSession) {
    if (!challengeStatuses.has(pickup.status) || !pickup.assignment?.employeeProfileId || !pickup.assignment.assignedAt
      || !pickup.confirmation?.summaryHash || !Number.isSafeInteger(pickup.totals?.totalAmount)
      || pickup.totals.totalAmount <= 0) throw new ConflictException('Final pickup summary and assignment are required.');
    if (!pickup.timestamps?.verifiedAt || !pickup.timestamps?.weighingStartedAt || !pickup.timestamps?.handoverAt) {
      throw new ConflictException('Customer QR, weighing and physical handover must be recorded before final authorization.');
    }
    const employee = await this.employees.findById(pickup.assignment.employeeProfileId).session(session);
    const employeeUser = employee ? await this.users.findById(employee.userId).session(session) : null;
    const customer = await this.users.findById(pickup.customerId).session(session);
    if (!employee || employee.status !== EmployeeStatus.APPROVED || employeeUser?.status !== UserStatus.ACTIVE
      || customer?.status !== UserStatus.ACTIVE || !employee.divisionId) throw new ForbiddenException('Pickup parties are not active.');
    const locationId = await this.canonicalId(String(pickup.divisionId), session);
    if (await this.canonicalId(String(employee.divisionId), session) !== locationId) throw new ForbiddenException('Employee belongs to another Service Location.');
    return locationId;
  }
  private async onlineEvidence(pickup: PickupDocument, session: ClientSession) {
    this.onlineEnabled('UPI');
    const selection = await this.selections.findOne({ pickupId: String(pickup._id), active: true })
      .select('+encryptedDestinationSnapshot').session(session);
    if (!selection || selection.approvalStatus !== 'APPROVED' || !selection.approvedAt
      || selection.verificationStatus !== 'VERIFIED' || selection.summaryHash !== pickup.confirmation?.summaryHash
      || selection.amountPaise !== pickup.totals.totalAmount
      || String(selection.employeeProfileId) !== String(pickup.assignment?.employeeProfileId)
      || new Date(selection.assignedAt).getTime() !== new Date(pickup.assignment?.assignedAt || 0).getTime()) {
      throw new ConflictException('A current customer-approved, provider-verified payment destination is required.');
    }
    if (selection.method !== 'UPI' && selection.method !== 'BANK_TRANSFER') {
      throw new ConflictException('Unsupported beneficiary payment method.');
    }
    const beneficiary = await this.beneficiaries.findById(selection.beneficiaryId).select('+fingerprint').session(session);
    if (!beneficiary || !beneficiary.active || beneficiary.blocked || beneficiary.approvalStatus !== 'APPROVED'
      || beneficiary.verificationStatus !== 'VERIFIED' || beneficiary.verificationSource !== process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID
      || !beneficiary.verificationReference || !beneficiary.verifiedAt
      || (beneficiary.verificationExpiresAt && new Date(beneficiary.verificationExpiresAt).getTime() <= Date.now())
      || String(beneficiary.customerId) !== String(pickup.customerId) || beneficiary.version !== selection.beneficiaryVersion
      || beneficiary.method !== selection.method) throw new ConflictException('Payment destination verification or customer approval is no longer valid.');
    const providerId = process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID || '';
    const environment = process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT || '';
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
    { providerId, environment, method: beneficiary.method, namePolicyVersion: approvedNamePolicy().version });
    if (this.payoutProvider?.requiresBeneficiaryRegistration && this.payoutProvider.configurationReady) {
      const payoutProviderId = this.payoutProvider.id;
      const payoutEnvironment = this.payoutProvider.environment;
      if (!this.providerLinks || (payoutEnvironment !== 'SANDBOX' && payoutEnvironment !== 'PRODUCTION')) {
        throw new ServiceUnavailableException('Approved payout beneficiary registration is unavailable.');
      }
      const link = await this.providerLinks.findOne({ beneficiaryId: String(beneficiary._id),
        beneficiaryVersion: beneficiary.version, customerId: String(pickup.customerId),
        providerId: payoutProviderId, environment: payoutEnvironment })
        .select('+destinationFingerprint').session(session);
      if (!link || !registeredRecipientReference(link) || link.destinationFingerprint !== beneficiary.fingerprint) {
        throw new ConflictException('Current payout provider registration is required.');
      }
    }
    const employee = await this.employees.findById(pickup.assignment?.employeeProfileId)
      .select('+paymentIdentityFingerprints').session(session);
    const safety = employee && this.recipientSafety?.checkBeforeAuthorization
      ? await this.recipientSafety.checkBeforeAuthorization(beneficiary, employee, session) : null;
    if (!safety?.safe || !safety.evidenceReference) {
      throw new ConflictException('Assigned employee recipient safeguard is unavailable.');
    }
    if (!selection.encryptedDestinationSnapshot) throw new ServiceUnavailableException('Protected payment destination snapshot is unavailable.');
    await this.fundAuthorization.assertReadyForSettlement(pickup, session);
    const reservation = await this.reservations.findOne({ pickupId: String(pickup._id), active: true }).session(session);
    if (!reservation || reservation.state !== 'RESERVED' || reservation.summaryHash !== selection.summaryHash
      || reservation.finalAmountPaise !== selection.amountPaise) throw new ConflictException('Online fund reservation is stale.');
    return { selection, beneficiary, reservation };
  }
  private matches(row: TransactionAuthorizationDocument, pickup: PickupDocument, online?: Awaited<ReturnType<PaymentAuthorizationService['onlineEvidence']>>,
    cash?: { reservation: { _id: unknown }; handover: { _id: unknown } }) {
    return row.status === 'CHALLENGED' && row.summaryHash === pickup.confirmation?.summaryHash
      && row.amountPaise === pickup.totals.totalAmount && String(row.customerId) === String(pickup.customerId)
      && String(row.employeeProfileId) === String(pickup.assignment?.employeeProfileId)
      && new Date(row.assignedAt).getTime() === new Date(pickup.assignment?.assignedAt || 0).getTime()
      && row.method === (online?.selection.method || 'CASH')
      && String(row.selectionId || '') === String(online?.selection._id || '')
      && String(row.reservationId || '') === String(online?.reservation._id || '')
      && String(row.cashReservationId || '') === String(cash?.reservation._id || '')
      && String(row.cashHandoverId || '') === String(cash?.handover._id || '')
      && (!online || (row.beneficiaryVersion === online.beneficiary.version
        && row.verificationReference === online.beneficiary.verificationReference
        && new Date(row.customerApprovedAt || 0).getTime() === new Date(online.selection.approvedAt || 0).getTime()
        && row.employeePolicyRevision === online.reservation.employeePolicyRevision
        && row.companyPolicyRevision === online.reservation.companyPolicyRevision
        && String(row.approvalId || '') === String(online.reservation.approvalId || '')))
      && new Date(row.expiresAt).getTime() > Date.now();
  }
  async prepare(pickup: PickupDocument, customerId: string, expiresAt: Date, session: ClientSession) {
    if (!this.enabled()) throw new ServiceUnavailableException('Transaction authorization is disabled.');
    if (String(pickup.customerId) !== customerId) throw new ForbiddenException('Pickup does not belong to this customer.');
    // Write the source pickup first. Concurrent challenge issuance or a summary,
    // assignment, or cancellation edit will then conflict at the MongoDB transaction
    // boundary instead of producing two active authorizations from stale snapshots.
    const fence = await this.pickups.updateOne({ _id: pickup._id },
      { $inc: { authorizationWriteVersion: 1 } }, { session });
    if (fence.matchedCount !== 1) throw new NotFoundException('Pickup not found.');
    const locationId = await this.eligible(pickup, session);
    const online = pickup.settlementPreference === SettlementPreference.UPI ? await this.onlineEvidence(pickup, session) : undefined;
    if (pickup.settlementPreference !== SettlementPreference.CASH && !online) throw new BadRequestException('Unsupported final payment method.');
    if (this.recovery) {
      await this.recovery.assertNotSuspended(
        {
          method: online ? online.selection.method : 'CASH',
          divisionId: locationId,
          employeeProfileId: String(pickup.assignment!.employeeProfileId),
          beneficiaryId: online ? String(online.beneficiary._id) : null,
          actionScope: 'NEW_COMMITMENT',
        },
        session,
      );
    }
    if (online && this.financialSecurity) {
      const sharedAcrossCustomers = Boolean(
        await this.beneficiaries
          .exists({ customerId: { $ne: String(pickup.customerId) }, fingerprint: online.beneficiary.fingerprint, active: true })
          .session(session),
      );
      const risk = await this.financialSecurity.evaluateExposureAndRisk(
        {
          entityType: 'PICKUP',
          entityId: String(pickup._id),
          pickupId: String(pickup._id),
          customerId: String(pickup.customerId),
          beneficiaryId: String(online.beneficiary._id),
          divisionId: locationId,
          employeeProfileId: String(pickup.assignment!.employeeProfileId),
          method: online.selection.method,
          amountPaise: pickup.totals.totalAmount,
          environment: (process.env.PAYOUT_PROVIDER_ENVIRONMENT as 'SANDBOX' | 'PRODUCTION') || 'SANDBOX',
          sharedBeneficiaryAcrossCustomers: sharedAcrossCustomers,
        },
        session,
      );
      if (['REJECTED', 'SUSPENDED', 'TEMPORARILY_BLOCKED', 'REVIEW_REQUIRED'].includes(risk.decision)) {
        throw new ConflictException(`Transaction authorization held or rejected by financial security policy (${risk.decision}).`);
      }
    } else if (online && (process.env.NODE_ENV === 'production' || process.env.REQUIRE_FINANCIAL_SECURITY_POLICY === 'true')) {
      throw new ServiceUnavailableException('FinancialSecurityService is required before online transaction authorization.');
    }
    const priorCashHandover = !online && this.physicalCash ? await this.physicalCash.hasPickupCashHandover(String(pickup._id), session) : false;
    const enforcePhysicalCash = !online && (process.env.ENABLE_PHYSICAL_CASH_CUSTODY === 'true' || priorCashHandover);
    if (enforcePhysicalCash && !this.physicalCash) {
      throw new ServiceUnavailableException('Physical cash authorization service is unavailable.');
    }
    let cash: Awaited<ReturnType<PhysicalCashService['cashAuthorizationEvidence']>> | undefined;
    if (enforcePhysicalCash && this.physicalCash) cash = await this.physicalCash.cashAuthorizationEvidence(pickup, session);
    if (enforcePhysicalCash && !cash) throw new ServiceUnavailableException('Pickup cash reservation is unavailable.');
    const existing = await this.authorizations.findOne({ pickupId: String(pickup._id), active: true })
      .sort({ createdAt: -1 }).session(session);
    if (existing?.status === 'COMMITTED') throw new ConflictException('This pickup already has committed transaction authorization.');
    if (existing && this.matches(existing, pickup, online, cash)) return existing;
    if (existing) {
      existing.active = false; existing.status = 'INVALIDATED'; existing.invalidationReason = 'Bound pickup, payment destination, policy or challenge expired';
      await existing.save({ session });
      await this.event('AUTHORIZATION_INVALIDATED', existing, customerId, existing.invalidationReason, session);
    }
    const [row] = await this.authorizations.create([{
      pickupId: String(pickup._id), customerId, employeeProfileId: String(pickup.assignment!.employeeProfileId),
      assignedAt: pickup.assignment!.assignedAt, divisionId: locationId, summaryHash: pickup.confirmation!.summaryHash!,
      amountPaise: pickup.totals.totalAmount, currency: 'INR', method: online?.selection.method || 'CASH',
      purpose: online ? 'ONLINE_PAYOUT_AUTHORIZATION' : 'CASH_RECEIPT_ACKNOWLEDGMENT',
      selectionId: online ? String(online.selection._id) : null, beneficiaryId: online ? String(online.beneficiary._id) : null,
      beneficiaryVersion: online?.beneficiary.version ?? null,
      encryptedDestinationSnapshot: online?.selection.encryptedDestinationSnapshot || null,
      destinationKeyVersion: online?.selection.keyVersion ?? null,
      maskedDestination: online?.selection.maskedDestination || null,
      verificationReference: online?.beneficiary.verificationReference || null, verifiedAt: online?.beneficiary.verifiedAt || null,
      customerApprovedAt: online?.selection.approvedAt || null, reservationId: online ? String(online.reservation._id) : null,
      employeePolicyRevision: online?.reservation.employeePolicyRevision ?? null,
      companyPolicyRevision: online?.reservation.companyPolicyRevision ?? null,
      approvalId: online?.reservation.approvalId || null,
      cashReservationId: cash ? String(cash.reservation._id) : null,
      cashHandoverId: cash ? String(cash.handover._id) : null,
      correlationKey: `pickup:${String(pickup._id)}:authorization:${randomUUID()}`,
      status: 'CHALLENGED', active: true, expiresAt,
    }], { session, ordered: true });
    await this.event('AUTHORIZATION_CREATED', row, customerId, 'Final transaction reviewed by customer', session);
    return row;
  }
  async challengeIssued(row: TransactionAuthorizationDocument, customerId: string, session: ClientSession, challengeId: string) {
    await this.events.create([{
      correlationKey: `${row.correlationKey}:CHALLENGE_ISSUED:${challengeId}`, pickupId: row.pickupId,
      authorizationId: String(row._id), actorId: customerId, action: 'AUTHORIZATION_CHALLENGE_ISSUED',
      reason: 'Customer requested a completion code bound to this transaction', summaryHash: row.summaryHash,
      amountPaise: row.amountPaise, method: row.method,
    }], { session, ordered: true });
  }
  async assertChallenge(pickup: PickupDocument, employeeUserId: string, authorizationId: string | null | undefined,
    session: ClientSession, challengeId?: string) {
    if (!authorizationId) throw new ConflictException('This code was not issued for the current transaction authorization.');
    const row = await this.authorizations.findOne({ _id: authorizationId, pickupId: String(pickup._id), active: true }).select('+encryptedDestinationSnapshot').session(session);
    if (!row || row.status !== 'CHALLENGED') throw new ConflictException('Transaction authorization is no longer current.');
    await this.eligible(pickup, session);
    const employee = await this.employees.findById(pickup.assignment!.employeeProfileId).session(session);
    if (String(employee?.userId) !== employeeUserId) throw new ForbiddenException('Current employee assignment is required.');
    const online = row.purpose === 'ONLINE_PAYOUT_AUTHORIZATION' ? await this.onlineEvidence(pickup, session) : undefined;
    const priorCashHandover = !online && row.method === 'CASH' && this.physicalCash
      ? await this.physicalCash.hasPickupCashHandover(String(pickup._id), session) : false;
    const enforcePhysicalCash = !online && row.method === 'CASH'
      && (process.env.ENABLE_PHYSICAL_CASH_CUSTODY === 'true' || !!row.cashHandoverId || priorCashHandover);
    if (enforcePhysicalCash && !this.physicalCash) {
      throw new ServiceUnavailableException('Physical cash authorization service is unavailable.');
    }
    const cash = enforcePhysicalCash && this.physicalCash
      ? await this.physicalCash.assertCashAcknowledgmentReady(pickup, row.cashReservationId, row.cashHandoverId, session, challengeId)
      : undefined;
    if (row.purpose !== (online ? 'ONLINE_PAYOUT_AUTHORIZATION' : 'CASH_RECEIPT_ACKNOWLEDGMENT')
      || !this.matches(row, pickup, online, cash) || row.divisionId !== await this.canonicalId(String(pickup.divisionId), session)
      || (online && (row.beneficiaryVersion !== online.beneficiary.version
        || row.employeePolicyRevision !== online.reservation.employeePolicyRevision
        || row.companyPolicyRevision !== online.reservation.companyPolicyRevision
        || String(row.approvalId || '') !== String(online.reservation.approvalId || '')))) {
      throw new ConflictException('Pickup amount, assignment, beneficiary or authorization changed. Request a new code.');
    }
    return row;
  }
  async commit(row: TransactionAuthorizationDocument, pickup: PickupDocument, settlementId: string, actorId: string, session: ClientSession) {
    if (row.status !== 'CHALLENGED') throw new ConflictException('Transaction authorization was already committed.');
    await this.event('CUSTOMER_OTP_VERIFIED', row, actorId, 'Customer completion code matched the current transaction', session);
    let instruction: PaymentInstructionDocument | null = null;
    if (row.purpose === 'ONLINE_PAYOUT_AUTHORIZATION') {
      if (this.recovery) {
        await this.recovery.assertNotSuspended(
          {
            method: row.method,
            divisionId: row.divisionId,
            employeeProfileId: String(row.employeeProfileId),
            beneficiaryId: row.beneficiaryId ?? null,
            actionScope: 'NEW_COMMITMENT',
          },
          session,
        );
      }
      const selectedPayoutProvider = this.payoutProvider?.configurationReady
        && this.payoutProvider.id !== 'DISABLED'
        && this.payoutProvider.id === process.env.PAYOUT_PROVIDER_ID
        && this.payoutProvider.environment === process.env.PAYOUT_PROVIDER_ENVIRONMENT
        ? this.payoutProvider : null;
      const fundingSourceId = process.env.PAYOUT_FUNDING_SOURCE_ID?.trim()
        || process.env.PAYOUT_FUNDING_ACCOUNT_ID?.trim() || '';
      if (this.financialSecurity) {
        const risk = await this.financialSecurity.evaluateExposureAndRisk(
          {
            entityType: 'PICKUP',
            entityId: String(pickup._id),
            pickupId: String(pickup._id),
            customerId: String(pickup.customerId),
            beneficiaryId: row.beneficiaryId ?? undefined,
            divisionId: row.divisionId,
            employeeProfileId: String(row.employeeProfileId),
            providerId: selectedPayoutProvider?.id,
            fundingContextId: fundingSourceId || undefined,
            method: row.method,
            amountPaise: row.amountPaise,
            environment: (selectedPayoutProvider?.environment as 'SANDBOX' | 'PRODUCTION') || 'SANDBOX',
          },
          session,
        );
        if (['REJECTED', 'SUSPENDED', 'TEMPORARILY_BLOCKED', 'REVIEW_REQUIRED'].includes(risk.decision)) {
          throw new ConflictException(`Financial commitment blocked by security risk policy (${risk.decision}).`);
        }
        await this.financialSecurity.reserveExposureAtomically(
          {
            reservationKey: `pickup:${String(pickup._id)}`,
            pickupId: String(pickup._id),
            divisionId: row.divisionId,
            employeeProfileId: String(row.employeeProfileId),
            customerId: String(pickup.customerId),
            providerId: selectedPayoutProvider?.id,
            fundingContextId: fundingSourceId || undefined,
            method: row.method,
            amountPaise: row.amountPaise,
            environment: (selectedPayoutProvider?.environment as 'SANDBOX' | 'PRODUCTION') || 'SANDBOX',
          },
          session,
        );
      } else if (process.env.NODE_ENV === 'production' || process.env.REQUIRE_FINANCIAL_SECURITY_POLICY === 'true') {
        throw new ServiceUnavailableException('FinancialSecurityService is required before committing an online payment instruction.');
      }
      const reservation = await this.fundAuthorization.commitForPickup(pickup, actorId, session);
      if (String(reservation._id) !== String(row.reservationId) || !row.encryptedDestinationSnapshot || !row.destinationKeyVersion
        || !row.maskedDestination || (row.method !== 'UPI' && row.method !== 'BANK_TRANSFER')) {
        throw new ConflictException('Committed fund reservation does not match the authorized destination.');
      }
      const fence = await this.employees.updateOne({ _id: row.employeeProfileId },
        { $inc: { operationalGateVersion: 1 } }, { session });
      if (fence.matchedCount !== 1) throw new ConflictException('Assigned employee is no longer available.');
      const [created] = await this.instructions.create([{
        idempotencyKey: `pickup:${String(pickup._id)}:p5-payment`, pickupId: String(pickup._id), settlementId,
        authorizationId: String(row._id), reservationId: String(reservation._id), customerId: String(pickup.customerId),
        employeeProfileId: String(row.employeeProfileId),
        divisionId: row.divisionId, amountPaise: row.amountPaise, currency: 'INR', method: row.method,
        encryptedDestinationSnapshot: row.encryptedDestinationSnapshot, destinationKeyVersion: row.destinationKeyVersion,
        maskedDestination: row.maskedDestination, state: 'COMMITTED_NOT_DISPATCHABLE', dispatchEligible: false,
        dispatchBlockReason: 'P5_PROVIDER_DISABLED',
        payoutProviderId: selectedPayoutProvider?.id || null,
        payoutProviderEnvironment: selectedPayoutProvider?.environment || null,
        fundingSourceReference: selectedPayoutProvider ? process.env.PAYOUT_FUNDING_SOURCE_ID?.trim() || null : null,
        fundingSourceFingerprint: selectedPayoutProvider && fundingSourceId
          ? createHash('sha256').update(fundingSourceId).digest('hex') : null,
      }], { session, ordered: true });
      instruction = created;
      const lockedSelection = await this.selections.updateOne({ _id: row.selectionId, active: true, committedAt: null },
        { $set: { committedAt: new Date() } }, { session });
      if (lockedSelection.modifiedCount !== 1) throw new ConflictException('Customer payment destination changed during commitment.');
      await this.event('PAYMENT_INSTRUCTION_CREATED', row, actorId, 'Durable instruction held from provider dispatch', session);
    }
    row.status = 'COMMITTED'; row.committedAt = new Date();
    await row.save({ session });
    await this.event('AUTHORIZATION_COMMITTED', row, actorId, 'Customer completion code verified', session);
    return { authorization: this.publicView(row, instruction), instruction };
  }
  async view(pickupId: string, actorId: string, role: 'CUSTOMER' | 'EMPLOYEE') {
    if (!this.enabled()) return { enabled: false, authorization: null };
    const pickup = await this.pickups.findById(pickupId).lean().exec();
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (role === 'CUSTOMER' && String(pickup.customerId) !== actorId) throw new ForbiddenException('Pickup belongs to another customer.');
    if (role === 'EMPLOYEE') {
      const profile = await this.employees.findOne({ userId: actorId }).lean().exec();
      if (!profile || String(pickup.assignment?.employeeProfileId) !== String(profile._id)) throw new ForbiddenException('Pickup is not assigned to this employee.');
    }
    const row = await this.authorizations.findOne({ pickupId, active: true }).sort({ createdAt: -1 }).exec();
    const instruction = row?.status === 'COMMITTED' ? await this.instructions.findOne({ authorizationId: String(row._id) }).exec() : null;
    return { enabled: true, authorization: row ? this.publicView(row, instruction) : null };
  }
  async adminList(actor: CurrentUserPayload, divisionId?: string) {
    if (!this.enabled()) return { enabled: false, items: [], history: [] };
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) throw new ForbiddenException('Finance access required.');
    let scope = divisionId || null;
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      const credential = await this.credentials.findOne({ userId: actor.userId }).lean().exec();
      if (!credential?.divisionId) throw new ForbiddenException('Assigned Service Location required.');
      if (scope && scope !== String(credential.divisionId)) throw new ForbiddenException('Outside assigned Service Location.');
      scope = String(credential.divisionId);
    }
    if (scope && !/^[a-f\d]{24}$/i.test(scope)) throw new BadRequestException('Invalid Service Location.');
    const rows = await this.authorizations.find(scope ? { divisionId: scope } : {}).sort({ createdAt: -1 }).limit(100).exec();
    const ids = rows.map(row => String(row._id));
    const [instructions, history] = ids.length ? await Promise.all([
      this.instructions.find({ authorizationId: { $in: ids } }).exec(),
      this.events.find({ authorizationId: { $in: ids } }).sort({ createdAt: -1 }).limit(100).exec(),
    ]) : [[], []];
    const byAuthorization = new Map(instructions.map(row => [String(row.authorizationId), row]));
    return { enabled: true, items: rows.map(row => ({ ...this.publicView(row, byAuthorization.get(String(row._id))),
      customerId: String(row.customerId), employeeProfileId: String(row.employeeProfileId), divisionId: String(row.divisionId),
      reservationId: row.reservationId || null })),
      history: history.map(row => ({ id: String(row._id), pickupId: String(row.pickupId), authorizationId: String(row.authorizationId),
        action: row.action, reason: row.reason, createdAt: row.createdAt })) };
  }
}
