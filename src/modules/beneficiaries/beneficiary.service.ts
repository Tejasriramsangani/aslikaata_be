import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type ClientSession } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { User, UserStatus, type UserDocument } from '../identity/schemas/user.schema.js';
import { EmployeeProfile, EmployeeStatus, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { Division, type DivisionDocument } from '../routing/schemas/division.schema.js';
import { CustomerProfile, type CustomerProfileDocument } from '../customers/schemas/customer-profile.schema.js';
import { Pickup, type PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { Beneficiary, type BeneficiaryDocument, BeneficiaryEvent, type BeneficiaryEventDocument, PickupBeneficiarySelection, type PickupBeneficiarySelectionDocument } from './beneficiary.schema.js';
import { encryptDestination, normalizeDestination, parseUpiPaymentQr, type DestinationInput } from './beneficiary-data.js';
import { UnavailableBeneficiaryVerifier, type BeneficiaryVerifier } from './beneficiary-verifier.js';
import { FinancialSecurityService } from '../payment-authorization/financial-security.service.js';
import { PayoutRecoveryService } from '../payment-authorization/payout-recovery.service.js';

type AddInput = DestinationInput | { method: 'UPI_QR'; qrPayload: string; displayName?: string };
const objectId = (value: string) => /^[a-f\d]{24}$/i.test(value);
const eligibleStatuses = new Set([PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED]);
const duplicateKey = (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === 11000);

@Injectable()
export class BeneficiaryService {
  private readonly verifier: BeneficiaryVerifier = new UnavailableBeneficiaryVerifier();
  constructor(
    @InjectModel(Beneficiary.name) private readonly beneficiaries: Model<BeneficiaryDocument>,
    @InjectModel(PickupBeneficiarySelection.name) private readonly selections: Model<PickupBeneficiarySelectionDocument>,
    @InjectModel(BeneficiaryEvent.name) private readonly events: Model<BeneficiaryEventDocument>,
    @InjectModel(Pickup.name) private readonly pickups: Model<PickupDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employees: Model<EmployeeProfileDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(AdminCredential.name) private readonly credentials: Model<AdminCredentialDocument>,
    @InjectModel(Division.name) private readonly divisions: Model<DivisionDocument>,
    @InjectModel(CustomerProfile.name) private readonly customerProfiles: Model<CustomerProfileDocument>,
    private readonly transactions: TransactionRunner,
    @Optional() private readonly financialSecurity?: FinancialSecurityService,
    @Optional() private readonly recovery?: PayoutRecoveryService,
  ) {}

  enabled() { return process.env.ENABLE_CUSTOMER_BENEFICIARIES === 'true'; }
  private requireEnabled() { if (!this.enabled()) throw new ServiceUnavailableException('Saved payment methods are not enabled.'); }
  private async audit(action: string, actorId: string, actorRole: string, customerId: string, reason: string,
    session: ClientSession, extra: { beneficiaryId?: string; pickupId?: string; divisionId?: string; beneficiaryVersion?: number; summaryHash?: string } = {}) {
    await this.events.create([{ action, actorId, actorRole, customerId, reason, ...extra, correlationKey: `${action}:${randomUUID()}` }], { session, ordered: true });
  }
  private publicView(row: BeneficiaryDocument) {
    return { id: String(row._id), method: row.method, displayName: row.displayName, maskedDestination: row.maskedDestination,
      verificationStatus: row.verificationStatus, approvalStatus: row.approvalStatus, active: row.active, blocked: row.blocked,
      verificationState: row.verificationRequestState || 'NOT_VERIFIED',
      verificationExpiresAt: row.verificationExpiresAt || null,
      verificationGuidance: row.blocked ? 'Payment destination is blocked.'
        : row.verificationRequestState === 'UNKNOWN' ? 'Verification outcome is being reviewed; do not retry.'
          : row.verificationRequestState === 'REVIEW_REQUIRED' ? 'Recipient name requires authorized review.'
            : row.verificationStatus === 'VERIFIED' ? 'Destination validated; customer approval is separate.'
              : 'Provider verification is required before online payout.',
      isDefault: row.isDefault, version: row.version, origin: row.origin, recipientCheck: 'NOT_EVALUATED', payoutEligible: false,
      createdAt: row.createdAt, updatedAt: row.updatedAt };
  }
  private selectedView(row: PickupBeneficiarySelectionDocument | null, pickup: PickupDocument, beneficiaryAvailable = true) {
    if (!row) return null;
    const stale = !beneficiaryAvailable || row.summaryHash !== pickup.confirmation?.summaryHash || row.amountPaise !== pickup.totals.totalAmount
      || String(row.employeeProfileId) !== String(pickup.assignment?.employeeProfileId)
      || new Date(row.assignedAt).getTime() !== new Date(pickup.assignment?.assignedAt || 0).getTime();
    return { id: String(row._id), beneficiaryId: String(row.beneficiaryId), beneficiaryVersion: row.beneficiaryVersion, payoutEligible: false,
      method: row.method, maskedDestination: row.maskedDestination, verificationStatus: row.verificationStatus,
      approvalStatus: row.approvalStatus, effectiveApprovalStatus: stale ? 'STALE' : row.approvalStatus,
      revision: row.revision, amountPaise: row.amountPaise, summaryHash: row.summaryHash, stale };
  }
  private normalizeInput(input: AddInput) {
    if (input?.method === 'UPI_QR') {
      const parsed = parseUpiPaymentQr(input.qrPayload);
      return normalizeDestination({ method: 'UPI', upiId: parsed.upiId, displayName: String(input.displayName || parsed.displayName || '').trim() });
    }
    return normalizeDestination(input as DestinationInput);
  }
  private async activeCustomer(customerId: string, session: ClientSession) {
    const user = await this.users.findById(customerId).session(session);
    if (!user || user.status !== UserStatus.ACTIVE) throw new ForbiddenException('Customer account is unavailable.');
  }
  private async addInternal(customerId: string, actorId: string, origin: 'CUSTOMER' | 'EMPLOYEE_ASSISTED', input: AddInput,
    session: ClientSession, pickupId?: string, replaces?: BeneficiaryDocument) {
    const normalized = this.normalizeInput(input);
    const secured = encryptDestination(normalized.canonical);
    const duplicate = await this.beneficiaries.findOne({ customerId, method: normalized.method, fingerprint: secured.fingerprint, active: true }).session(session);
    if (duplicate) throw new ConflictException('This payment destination is already saved.');
    if (this.recovery) {
      await this.recovery.assertNotSuspended({ method: normalized.method, actionScope: 'BENEFICIARY', divisionId: 'GLOBAL' }, session);
    }
    if (process.env.NODE_ENV === 'production' && !this.employees) {
      throw new ServiceUnavailableException('Employee identity safety repository is unavailable in production.');
    }
    const empQuery = this.employees?.findOne({ 'paymentIdentityFingerprints.fingerprint': secured.fingerprint });
    const matchedEmployee = empQuery
      ? typeof (empQuery as any).select === 'function'
        ? await (empQuery as any).select('paymentIdentityFingerprints').session(session).lean().exec()
        : await empQuery
      : null;
    const knownEmployeeMatch = Boolean(
      matchedEmployee &&
        Array.isArray((matchedEmployee as any).paymentIdentityFingerprints) &&
        (matchedEmployee as any).paymentIdentityFingerprints.some((fp: any) => fp?.fingerprint === secured.fingerprint),
    );
    if (process.env.NODE_ENV === 'production' && typeof (this.beneficiaries as any).exists !== 'function') {
      throw new ServiceUnavailableException('Beneficiary repository query capability is unavailable in production.');
    }
    const sharedAcrossCustomers = typeof (this.beneficiaries as any).exists === 'function'
      ? Boolean(
          await (this.beneficiaries as any)
            .exists({ customerId: { $ne: customerId }, fingerprint: secured.fingerprint, active: true })
            .session(session),
        )
      : false;
    const dayAgo = new Date(Date.now() - 86_400_000);
    const changesToday = typeof this.events?.countDocuments === 'function'
      ? await this.events
          .countDocuments({
            customerId,
            action: { $in: ['BENEFICIARY_CREATED', 'BENEFICIARY_REPLACED', 'EMPLOYEE_BENEFICIARY_PROPOSED'] },
            createdAt: { $gte: dayAgo },
          })
          .session(session)
          .exec()
      : 0;
    let initialRiskHold = false;
    if (knownEmployeeMatch) {
      await this.financialSecurity?.evaluateExposureAndRisk(
        {
          entityType: 'BENEFICIARY',
          entityId: customerId,
          pickupId,
          customerId,
          divisionId: 'GLOBAL',
          method: normalized.method,
          amountPaise: 100,
          knownEmployeeDestinationMatch: true,
        },
        session,
      );
      throw new ForbiddenException('Selected payment destination matches a known employee payment identity.');
    }
    if (this.financialSecurity && (sharedAcrossCustomers || changesToday >= 3)) {
      const evalRes = await this.financialSecurity.evaluateExposureAndRisk(
        {
          entityType: 'BENEFICIARY',
          entityId: customerId,
          pickupId,
          customerId,
          divisionId: 'GLOBAL',
          method: normalized.method,
          amountPaise: 100,
          beneficiaryChangesToday: changesToday,
          sharedBeneficiaryAcrossCustomers: sharedAcrossCustomers,
        },
        session,
      );
      initialRiskHold = evalRes.decision === 'REVIEW_REQUIRED' || evalRes.decision === 'REJECTED';
    }
    const verification = await this.verifier.verify(normalized.method, secured.encrypted);
    if (verification.status !== 'PENDING') throw new ServiceUnavailableException('Provider verification is not configured for this phase.');
    let created: BeneficiaryDocument;
    try {
      [created] = await this.beneficiaries.create([{ customerId, method: normalized.method, displayName: normalized.displayName,
      encryptedDestination: secured.encrypted, keyVersion: secured.keyVersion, fingerprint: secured.fingerprint,
      maskedDestination: normalized.masked, verificationStatus: 'PENDING', verificationSource: 'NOT_CONFIGURED',
      approvalStatus: origin === 'CUSTOMER' ? 'APPROVED' : 'PENDING', approvedAt: origin === 'CUSTOMER' ? new Date() : null,
      active: true, blocked: false, isDefault: false, version: (replaces?.version ?? 0) + 1,
      replacesId: replaces ? String(replaces._id) : null, origin, createdBy: actorId, proposedForPickupId: pickupId ?? null }], { session, ordered: true });
    } catch (error) {
      if (duplicateKey(error)) throw new ConflictException('This payment destination is already saved.');
      throw error;
    }
    await this.audit('BENEFICIARY_FORMAT_VALIDATED', actorId, origin === 'CUSTOMER' ? 'CUSTOMER' : 'EMPLOYEE', customerId,
      'Local payment destination format validated; provider verification not performed', session,
      { beneficiaryId: String(created._id), pickupId, beneficiaryVersion: created.version });
    await this.audit(origin === 'CUSTOMER' ? 'BENEFICIARY_CREATED' : 'EMPLOYEE_BENEFICIARY_PROPOSED', actorId, origin === 'CUSTOMER' ? 'CUSTOMER' : 'EMPLOYEE', customerId,
      initialRiskHold ? 'Format validated; risk review flagged on creation' : 'Format validated; provider verification pending', session, { beneficiaryId: String(created._id), pickupId, beneficiaryVersion: created.version });
    if (origin === 'CUSTOMER') await this.audit('CUSTOMER_BENEFICIARY_APPROVED', actorId, 'CUSTOMER', customerId,
      'Customer saved and approved payment destination; provider verification pending', session,
      { beneficiaryId: String(created._id), beneficiaryVersion: created.version });
    return created;
  }
  private async canonicalId(divisionId: string, session: ClientSession): Promise<string> {
    if (!objectId(divisionId)) throw new BadRequestException('Invalid Service Location.');
    const source = await this.divisions.findById(divisionId).session(session);
    if (!source) throw new NotFoundException('Service Location not found.');
    const id = String(source.operationalOwnerDivisionId || source._id);
    const owner = await this.divisions.findById(id).session(session);
    if (!owner?.isActive) throw new ForbiddenException('Service Location is inactive.');
    return id;
  }
  private async pickupAccess(pickupId: string, actorId: string, role: 'CUSTOMER' | 'EMPLOYEE', session: ClientSession) {
    if (!objectId(pickupId)) throw new BadRequestException('Invalid pickup ID.');
    const pickup = await this.pickups.findById(pickupId).session(session);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (role === 'CUSTOMER') {
      if (String(pickup.customerId) !== actorId) throw new ForbiddenException('Pickup does not belong to this customer.');
      await this.activeCustomer(actorId, session);
    } else {
      const employee = await this.employees.findOne({ userId: actorId }).session(session);
      const account = await this.users.findById(actorId).session(session);
      if (!employee || employee.status !== EmployeeStatus.APPROVED || account?.status !== UserStatus.ACTIVE
        || String(pickup.assignment?.employeeProfileId) !== String(employee._id) || !employee.divisionId
        || await this.canonicalId(String(employee.divisionId), session) !== await this.canonicalId(String(pickup.divisionId), session)) {
        throw new ForbiddenException('Only the assigned employee in this Service Location can assist.');
      }
    }
    return pickup;
  }
  private eligible(pickup: PickupDocument) {
    if (!eligibleStatuses.has(pickup.status) || !pickup.assignment?.employeeProfileId || !pickup.assignment.assignedAt
      || !pickup.confirmation?.summaryHash || !Number.isSafeInteger(pickup.totals.totalAmount) || pickup.totals.totalAmount < 0) {
      throw new ConflictException('Final pickup summary and current assignment are required.');
    }
  }

  async listCustomer(customerId: string) {
    if (!this.enabled()) return { enabled: false, items: [] };
    const rows = await this.beneficiaries.find({ customerId }).sort({ createdAt: -1 }).exec();
    return { enabled: true, items: rows.map(row => this.publicView(row)) };
  }
  async addCustomer(customerId: string, input: AddInput) {
    this.requireEnabled();
    return this.transactions.runInTransaction(async session => {
      await this.activeCustomer(customerId, session);
      return this.publicView(await this.addInternal(customerId, customerId, 'CUSTOMER', input, session));
    });
  }
  async parseQr(raw: string) { this.requireEnabled(); return parseUpiPaymentQr(raw); }

  async setDefault(customerId: string, id: string) {
    this.requireEnabled();
    if (!objectId(id)) throw new BadRequestException('Invalid payment method ID.');
    return this.transactions.runInTransaction(async session => {
      const row = await this.beneficiaries.findOne({ _id: id, customerId }).session(session);
      if (!row || !row.active || row.blocked || row.approvalStatus !== 'APPROVED') throw new NotFoundException('Active approved payment method not found.');
      if (row.isDefault) return this.publicView(row);
      await this.beneficiaries.updateMany({ customerId, isDefault: true }, { $set: { isDefault: false } }, { session });
      row.isDefault = true;
      try { await row.save({ session }); } catch (error) {
        if (duplicateKey(error)) throw new ConflictException('Default payment method changed concurrently. Refresh and retry.');
        throw error;
      }
      await this.audit('DEFAULT_BENEFICIARY_CHANGED', customerId, 'CUSTOMER', customerId, 'Customer selected default payment method', session, { beneficiaryId: id, beneficiaryVersion: row.version });
      return this.publicView(row);
    });
  }

  private async requireUncommitted(id: string, session: ClientSession) {
    if (await this.selections.findOne({ beneficiaryId: id, committedAt: { $ne: null } }).session(session)) throw new ConflictException('Committed payment destination cannot be changed.');
  }
  async deactivate(customerId: string, id: string) {
    this.requireEnabled();
    if (!objectId(id)) throw new BadRequestException('Invalid payment method ID.');
    return this.transactions.runInTransaction(async session => {
      const row = await this.beneficiaries.findOne({ _id: id, customerId }).session(session);
      if (!row) throw new NotFoundException('Payment method not found.');
      if (!row.active) return this.publicView(row);
      await this.requireUncommitted(id, session);
      row.active = false; row.isDefault = false; row.deactivatedAt = new Date();
      await row.save({ session });
      await this.audit('BENEFICIARY_DEACTIVATED', customerId, 'CUSTOMER', customerId, 'Customer deactivated saved payment method', session, { beneficiaryId: id, beneficiaryVersion: row.version });
      return this.publicView(row);
    });
  }
  async replace(customerId: string, id: string, input: AddInput) {
    this.requireEnabled();
    if (!objectId(id)) throw new BadRequestException('Invalid payment method ID.');
    return this.transactions.runInTransaction(async session => {
      const previous = await this.beneficiaries.findOne({ _id: id, customerId, active: true }).session(session);
      if (!previous) throw new NotFoundException('Active payment method not found.');
      await this.requireUncommitted(id, session);
      previous.active = false; previous.isDefault = false; previous.deactivatedAt = new Date();
      await previous.save({ session });
      const next = await this.addInternal(customerId, customerId, 'CUSTOMER', input, session, undefined, previous);
      previous.replacedById = String(next._id);
      await previous.save({ session });
      await this.audit('BENEFICIARY_REPLACED', customerId, 'CUSTOMER', customerId, 'Destination changed; prior verification and selection invalidated', session, { beneficiaryId: String(next._id), beneficiaryVersion: next.version });
      return this.publicView(next);
    });
  }

  async pickupMethods(pickupId: string, actorId: string, role: 'CUSTOMER' | 'EMPLOYEE') {
    if (!this.enabled()) return { enabled: false, items: [], selected: null };
    return this.transactions.runInTransaction(async session => {
      const pickup = await this.pickupAccess(pickupId, actorId, role, session);
      const rows = await this.beneficiaries.find({ customerId: String(pickup.customerId), active: true, blocked: false,
        ...(role === 'EMPLOYEE' ? { approvalStatus: 'APPROVED' } : {}) }).sort({ createdAt: -1 }).session(session);
      const selected = await this.selections.findOne({ pickupId, active: true }).session(session);
      const selectedBeneficiary = selected ? await this.beneficiaries.findById(selected.beneficiaryId).session(session) : null;
      const available = !selected || Boolean(selectedBeneficiary?.active && !selectedBeneficiary.blocked
        && selectedBeneficiary.version === selected.beneficiaryVersion
        && selectedBeneficiary.verificationStatus === selected.verificationStatus);
      return { enabled: true, items: rows.map(row => this.publicView(row)), selected: this.selectedView(selected, pickup, available) };
    });
  }
  private async selectInternal(pickup: PickupDocument, beneficiary: BeneficiaryDocument, actorId: string,
    role: 'CUSTOMER' | 'EMPLOYEE', expectedRevision: number, summaryHash: string, session: ClientSession) {
    this.eligible(pickup);
    if (typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new BadRequestException('Expected selection revision is required.');
    if (summaryHash !== pickup.confirmation?.summaryHash) throw new ConflictException('Pickup summary changed. Review the latest amount.');
    if (String(beneficiary.customerId) !== String(pickup.customerId) || !beneficiary.active || beneficiary.blocked) throw new ForbiddenException('Payment method does not belong to this customer or is unavailable.');
    if (role === 'CUSTOMER' && beneficiary.approvalStatus !== 'APPROVED') throw new ForbiddenException('Review and approve this proposed payment destination first.');
    if (role === 'EMPLOYEE' && beneficiary.approvalStatus !== 'APPROVED' && String(beneficiary.proposedForPickupId) !== String(pickup._id)) throw new ForbiddenException('Employee cannot select an unapproved payment destination.');
    const current = await this.selections.findOne({ pickupId: String(pickup._id), active: true }).session(session);
    if ((current?.revision ?? 0) !== expectedRevision) throw new ConflictException('Payment destination changed. Refresh and review it again.');
    if (current?.committedAt) throw new ConflictException('Committed payment destination cannot be changed.');
    if (current && String(current.beneficiaryId) === String(beneficiary._id) && current.beneficiaryVersion === beneficiary.version
      && current.summaryHash === summaryHash && current.amountPaise === pickup.totals.totalAmount
      && current.verificationStatus === beneficiary.verificationStatus
      && current.approvalStatus === (role === 'CUSTOMER' ? 'APPROVED' : 'PENDING')) return this.selectedView(current, pickup);
    if (current) { current.active = false; await current.save({ session }); }
    // This is a historical selection snapshot, not a payout instruction.
    let selection: PickupBeneficiarySelectionDocument;
    try {
      [selection] = await this.selections.create([{ pickupId: String(pickup._id), customerId: String(pickup.customerId),
      employeeProfileId: String(pickup.assignment!.employeeProfileId), assignedAt: pickup.assignment!.assignedAt,
      divisionId: String(pickup.divisionId), beneficiaryId: String(beneficiary._id), beneficiaryVersion: beneficiary.version,
      method: beneficiary.method, encryptedDestinationSnapshot: beneficiary.encryptedDestination, keyVersion: beneficiary.keyVersion,
      maskedDestination: beneficiary.maskedDestination, verificationStatus: beneficiary.verificationStatus,
      approvalStatus: role === 'CUSTOMER' ? 'APPROVED' : 'PENDING', summaryHash, amountPaise: pickup.totals.totalAmount,
      revision: expectedRevision + 1, active: true, approvedAt: role === 'CUSTOMER' ? new Date() : null,
      selectedByRole: role, selectedBy: actorId }], { session, ordered: true });
    } catch (error) {
      if (duplicateKey(error)) throw new ConflictException('Payment destination changed concurrently. Refresh before retrying.');
      throw error;
    }
    await this.audit(role === 'CUSTOMER' ? 'CUSTOMER_BENEFICIARY_SELECTED' : 'EMPLOYEE_BENEFICIARY_PROPOSED_FOR_PICKUP', actorId, role,
      String(pickup.customerId), 'Payment destination selected for final summary; no payout initiated', session,
      { beneficiaryId: String(beneficiary._id), pickupId: String(pickup._id), divisionId: String(pickup.divisionId), beneficiaryVersion: beneficiary.version, summaryHash });
    return this.selectedView(selection, pickup);
  }
  async selectCustomer(pickupId: string, customerId: string, beneficiaryId: string, expectedRevision: number, summaryHash: string) {
    this.requireEnabled();
    if (!objectId(beneficiaryId)) throw new BadRequestException('Invalid payment method ID.');
    return this.transactions.runInTransaction(async session => {
      const pickup = await this.pickupAccess(pickupId, customerId, 'CUSTOMER', session);
      const beneficiary = await this.beneficiaries.findOne({ _id: beneficiaryId, customerId }).select('+encryptedDestination').session(session);
      if (!beneficiary) throw new NotFoundException('Payment method not found.');
      return this.selectInternal(pickup, beneficiary, customerId, 'CUSTOMER', expectedRevision, summaryHash, session);
    });
  }
  async selectEmployee(pickupId: string, userId: string, beneficiaryId: string, expectedRevision: number, summaryHash: string) {
    this.requireEnabled();
    if (!objectId(beneficiaryId)) throw new BadRequestException('Invalid payment method ID.');
    return this.transactions.runInTransaction(async session => {
      const pickup = await this.pickupAccess(pickupId, userId, 'EMPLOYEE', session);
      const beneficiary = await this.beneficiaries.findById(beneficiaryId).select('+encryptedDestination').session(session);
      if (!beneficiary) throw new NotFoundException('Payment method not found.');
      return this.selectInternal(pickup, beneficiary, userId, 'EMPLOYEE', expectedRevision, summaryHash, session);
    });
  }
  async proposeEmployee(pickupId: string, userId: string, input: AddInput, expectedRevision: number, summaryHash: string) {
    this.requireEnabled();
    return this.transactions.runInTransaction(async session => {
      const pickup = await this.pickupAccess(pickupId, userId, 'EMPLOYEE', session);
      this.eligible(pickup);
      const created = await this.addInternal(String(pickup.customerId), userId, 'EMPLOYEE_ASSISTED', input, session, pickupId);
      return this.selectInternal(pickup, created, userId, 'EMPLOYEE', expectedRevision, summaryHash, session);
    });
  }
  async decideCustomer(pickupId: string, customerId: string, approved: boolean, expectedRevision: number) {
    this.requireEnabled();
    if (typeof approved !== 'boolean' || !Number.isSafeInteger(expectedRevision)) throw new BadRequestException('Decision and selection revision are required.');
    return this.transactions.runInTransaction(async session => {
      const pickup = await this.pickupAccess(pickupId, customerId, 'CUSTOMER', session);
      this.eligible(pickup);
      const selected = await this.selections.findOne({ pickupId, active: true }).session(session);
      if (!selected || selected.revision !== expectedRevision || selected.approvalStatus !== 'PENDING') throw new ConflictException('No current beneficiary proposal is pending customer approval.');
      if (this.selectedView(selected, pickup)?.stale) throw new ConflictException('Assignment or summary changed. Review a new beneficiary selection.');
      selected.approvalStatus = approved ? 'APPROVED' : 'REJECTED';
      selected.approvedAt = approved ? new Date() : null;
      await selected.save({ session });
      const beneficiary = await this.beneficiaries.findOne({ _id: selected.beneficiaryId, customerId }).session(session);
      if (!beneficiary?.active || beneficiary.blocked || beneficiary.version !== selected.beneficiaryVersion) throw new ConflictException('Payment destination changed or is no longer available.');
      if (beneficiary?.origin === 'EMPLOYEE_ASSISTED' && String(beneficiary.proposedForPickupId) === pickupId) {
        beneficiary.approvalStatus = approved ? 'APPROVED' : 'REJECTED';
        beneficiary.approvedAt = approved ? new Date() : null;
        await beneficiary.save({ session });
      }
      await this.audit(approved ? 'CUSTOMER_BENEFICIARY_APPROVED' : 'CUSTOMER_BENEFICIARY_REJECTED', customerId, 'CUSTOMER', customerId,
        approved ? 'Customer approved proposed payment destination' : 'Customer rejected proposed payment destination', session,
        { beneficiaryId: String(selected.beneficiaryId), pickupId, divisionId: String(pickup.divisionId), beneficiaryVersion: selected.beneficiaryVersion, summaryHash: selected.summaryHash });
      return this.selectedView(selected, pickup);
    });
  }
  async adminList(actor: CurrentUserPayload, divisionId?: string) {
    if (!this.enabled()) return { enabled: false, items: [], history: [] };
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) throw new ForbiddenException('Finance access required.');
    let scope: string | null = null;
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      const credential = await this.credentials.findOne({ userId: actor.userId }).lean().exec();
      if (!credential?.divisionId) throw new ForbiddenException('Assigned Service Location required.');
      scope = String(credential.divisionId);
      if (divisionId && divisionId !== scope) throw new ForbiddenException('Outside assigned Service Location.');
    } else if (divisionId) {
      if (!objectId(divisionId)) throw new BadRequestException('Invalid Service Location.');
      scope = divisionId;
    }
    const selections = await this.selections.find(scope ? { divisionId: scope } : {}).sort({ createdAt: -1 }).limit(100).lean().exec();
    const linkedIds = [...new Set(selections.map(row => String(row.beneficiaryId)))];
    const [linked, unlinkedCandidates] = await Promise.all([
      linkedIds.length ? this.beneficiaries.find({ _id: { $in: linkedIds } }).exec() : Promise.resolve([]),
      actor.staffRole === StaffRole.SUPER_ADMIN && !scope ? this.beneficiaries.find({}).sort({ createdAt: -1 }).limit(100).exec() : Promise.resolve([]),
    ]);
    const beneficiaries = [...new Map([...linked, ...unlinkedCandidates].map(row => [String(row._id), row])).values()];
    const byId = new Map(beneficiaries.map(row => [String(row._id), row]));
    const customerIds = [...new Set([...selections.map(row => String(row.customerId)), ...unlinkedCandidates.map(row => String(row.customerId))])];
    const profiles = customerIds.length ? await this.customerProfiles.find({ userId: { $in: customerIds } }).select('userId fullName').lean().exec() : [];
    const names = new Map(profiles.map(row => [String(row.userId), row.fullName]));
    const pickupIds = [...new Set(selections.map(row => String(row.pickupId)))];
    const beneficiaryIds = beneficiaries.map(row => String(row._id));
    // A saved destination can be selected for pickups in several locations.
    // Scoped staff may only inspect events tied to pickups in their own location.
    const historyFilter = scope
      ? { pickupId: { $in: pickupIds } }
      : { $or: [{ pickupId: { $in: pickupIds } }, { beneficiaryId: { $in: beneficiaryIds } }] };
    const history = pickupIds.length || (!scope && beneficiaryIds.length)
      ? await this.events.find(historyFilter).sort({ createdAt: -1 }).limit(100).lean().exec() : [];
    const unlinked = actor.staffRole === StaffRole.SUPER_ADMIN && !scope
      ? unlinkedCandidates.filter(row => !linkedIds.includes(String(row._id))).map(row => ({ pickupId: null, divisionId: null,
        customerId: String(row.customerId), customerName: names.get(String(row.customerId)) || null,
        selectionRevision: null, selectionApprovalStatus: null, amountPaise: null, beneficiary: this.publicView(row) })) : [];
    return { enabled: true, history: history.map(row => ({ id: String(row._id), action: row.action, actorRole: row.actorRole,
      pickupId: row.pickupId ? String(row.pickupId) : null, beneficiaryId: row.beneficiaryId ? String(row.beneficiaryId) : null,
      createdAt: row.createdAt, reason: row.reason })),
      items: [...selections.map(row => ({ pickupId: String(row.pickupId), divisionId: String(row.divisionId), customerId: String(row.customerId), customerName: names.get(String(row.customerId)) || null,
      selectionRevision: row.revision, selectionApprovalStatus: row.approvalStatus, amountPaise: row.amountPaise,
      beneficiary: byId.get(String(row.beneficiaryId)) ? this.publicView(byId.get(String(row.beneficiaryId))!) : null })), ...unlinked] };
  }
  async block(actor: CurrentUserPayload, id: string, reason: string) {
    this.requireEnabled();
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) throw new ForbiddenException('Only Super Admin can block a beneficiary.');
    if (!objectId(id) || typeof reason !== 'string' || reason.trim().length < 10) throw new BadRequestException('Beneficiary ID and reason are required.');
    return this.transactions.runInTransaction(async session => {
      const row = await this.beneficiaries.findById(id).session(session);
      if (!row) throw new NotFoundException('Payment method not found.');
      if (row.blocked) return this.publicView(row);
      // Blocking a compromised destination must remain possible after commitment.
      // The committed instruction remains immutable; only a new submission is held.
      row.blocked = true;
      row.isDefault = false;
      await row.save({ session });
      await this.audit('BENEFICIARY_BLOCKED', actor.userId, actor.staffRole!, String(row.customerId), reason.trim(), session,
        { beneficiaryId: id, beneficiaryVersion: row.version });
      return this.publicView(row);
    });
  }
}
