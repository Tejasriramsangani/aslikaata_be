import { BadRequestException, ConflictException, ForbiddenException, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type ClientSession } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { AuditLog, type AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { FinancialPostingService } from './financial-posting.service.js';
import { EmployeeProfile, type EmployeeProfileDocument, EmployeeStatus } from '../employees/schemas/employee-profile.schema.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { Division, type DivisionDocument } from '../routing/schemas/division.schema.js';
import { PhysicalCashPolicy, type PhysicalCashPolicyDocument, PhysicalCashMovement, type PhysicalCashMovementDocument, CashIssuanceRequest, type CashIssuanceRequestDocument, PhysicalCashControl, type PhysicalCashControlDocument, CashReturn, type CashReturnDocument, PickupCashReservation, type PickupCashReservationDocument } from './schemas/physical-cash.schema.js';
import { calculatePhysicalCashBalance, assertCashIssuanceApproval, assertPhysicalCashLimits, type CustodyBucket } from './physical-cash-balance.js';
import { CashHandover, type CashHandoverDocument } from './schemas/physical-cash.schema.js';
import { Pickup, type PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { Settlement, type SettlementDocument, PayoutStatus, SettlementStatus, SettlementType } from '../settlements/schemas/settlement.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { CashReconciliationService } from './cash-reconciliation.service.js';

type Actor = { userId: string; staffRole?: string; roles?: string[] };
const paise = (n: number) => Number.isSafeInteger(n) && n > 0;
const validOptionalCashLimit = (n: number) => Number.isSafeInteger(n) && n >= 0;
const businessDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

@Injectable()
export class PhysicalCashService {
  constructor(
    @InjectModel(EmployeeProfile.name) private readonly employees: Model<EmployeeProfileDocument>,
    @InjectModel(PhysicalCashPolicy.name) private readonly policies: Model<PhysicalCashPolicyDocument>,
    @InjectModel(PhysicalCashMovement.name) private readonly movements: Model<PhysicalCashMovementDocument>,
    @InjectModel(CashIssuanceRequest.name) private readonly requests: Model<CashIssuanceRequestDocument>,
    @InjectModel(PhysicalCashControl.name) private readonly controls: Model<PhysicalCashControlDocument>,
    @InjectModel(CashReturn.name) private readonly returns: Model<CashReturnDocument>,
    @InjectModel(PickupCashReservation.name) private readonly pickupReservations: Model<PickupCashReservationDocument>,
    @InjectModel(AdminCredential.name) private readonly admins: Model<AdminCredentialDocument>,
    @InjectModel(Division.name) private readonly divisions: Model<DivisionDocument>,
    private readonly transactions: TransactionRunner,
    private readonly posting: FinancialPostingService,
    @InjectModel(AuditLog.name) private readonly audits: Model<AuditLogDocument>,
    @InjectModel(CashHandover.name) private readonly handovers: Model<CashHandoverDocument>,
    @InjectModel(Pickup.name) private readonly pickups: Model<PickupDocument>,
    @InjectModel(Settlement.name) private readonly settlements: Model<SettlementDocument>,
    @Optional() private readonly outbox?: OutboxService,
    @Optional() private readonly cashReconciliation?: CashReconciliationService,
  ) {}

  isCustodyEnabled(): boolean { return process.env.ENABLE_PHYSICAL_CASH_CUSTODY === 'true'; }

  async hasPickupCashHandover(pickupId: string, session?: ClientSession): Promise<boolean> {
    let query = this.handovers.findOne({ pickupId });
    if (session) query = query.session(session);
    return !!(await query.select('_id status').lean().exec());
  }

  private assertSecureCashAcknowledgmentReady() {
    if (process.env.ENABLE_TRANSACTION_AUTHORIZATION !== 'true'
      || process.env.P7_CASH_ACKNOWLEDGMENT_DELIVERY_APPROVED !== 'true'
      || process.env.SMS_PROVIDER !== 'fast2sms'
      || (process.env.FAST2SMS_CHANNEL || 'sms').toLowerCase() !== 'sms'
      || (process.env.FAST2SMS_ROUTE || 'q').toLowerCase() === 'otp'
      || !process.env.FAST2SMS_API_KEY) {
      throw new ServiceUnavailableException('Approved secure customer cash acknowledgment delivery is not configured. No physical payment instruction can be issued.');
    }
  }

  private async lockCustomer(customerId: string, session: ClientSession) {
    const lock = await this.controls.findOneAndUpdate({ scopeKey: `CUSTOMER:${customerId}` }, { $inc: { lockVersion: 1 } },
      { session, new: true, upsert: true, setDefaultsOnInsert: true });
    if (!lock) throw new ConflictException('Could not acquire customer cash policy lock.');
  }

  private async lockEmployeeGate(employeeProfileId: string, session: ClientSession) {
    const result = await this.employees.updateOne({ _id: employeeProfileId }, { $inc: { operationalGateVersion: 1 } }, { session });
    if (result.matchedCount !== 1) throw new ConflictException('Assigned employee is no longer available for cash custody.');
  }

  async isEmployeeCashSuspended(employeeProfileId: string, session: ClientSession): Promise<boolean> {
    const row = await this.controls.findOne({ scopeKey: `EMPLOYEE_CASH_SUSPENSION:${employeeProfileId}` }).session(session).lean().exec();
    return row?.cashSuspended === true;
  }

  async assertEmployeeCashNotSuspended(employeeProfileId: string, session: ClientSession): Promise<void> {
    if (await this.isEmployeeCashSuspended(employeeProfileId, session)) {
      throw new ConflictException('Employee cash custody is suspended. Ask an authorized Accountant to review it.');
    }
  }

  private async canonicalLocation(divisionId: string, session: ClientSession) {
    const division = await this.divisions.findById(divisionId).session(session).lean().exec();
    const ownerId = division ? String(division.operationalOwnerDivisionId || division._id) : '';
    const owner = ownerId ? await this.divisions.findById(ownerId).session(session).lean().exec() : null;
    if (!division || !owner?.isActive) throw new ForbiddenException('Pickup Service Location is not operational.');
    return ownerId;
  }

  private controlledExposure(movements: Array<{ amountPaise: number; fromCustody: string; toCustody: string }>) {
    const controlled = new Set(['COMPANY', 'EMPLOYEE', 'IN_TRANSIT']);
    let amount = 0;
    for (const row of movements) {
      if (!Number.isSafeInteger(row.amountPaise) || row.amountPaise <= 0) throw new ConflictException('Physical cash ledger contains an invalid amount.');
      if (controlled.has(row.toCustody)) amount += row.amountPaise;
      if (controlled.has(row.fromCustody)) amount -= row.amountPaise;
    }
    if (!Number.isSafeInteger(amount) || amount < 0) throw new ConflictException('Physical cash exposure cannot be reconciled safely.');
    return amount;
  }

  private async writeCashOutbox(type: string, pickup: PickupDocument, handoverId: string, amountPaise: number, session: ClientSession) {
    if (this.outbox) await this.outbox.createEvent(type, { pickupId: String(pickup._id), pickupCode: pickup.pickupCode,
      handoverId, amountPaise, divisionId: String(pickup.divisionId) }, session);
  }
  private async writeReservationOutbox(type: string, pickup: PickupDocument, reservation: PickupCashReservationDocument,
    session: ClientSession, extra: Record<string, unknown> = {}) {
    if (this.outbox) await this.outbox.createEvent(type, { pickupId: String(pickup._id), pickupCode: pickup.pickupCode,
      reservationId: String(reservation._id), amountPaise: reservation.amountPaise, status: reservation.status,
      divisionId: String(reservation.divisionId), ...extra }, session);
  }

  private enabled() {
    if (process.env.ENABLE_PHYSICAL_CASH_CUSTODY !== 'true') throw new ServiceUnavailableException('Physical cash custody is not enabled.');
    this.requireAccountingMapping();
  }
  private requireAccountingMapping() {
    if (process.env.P7_ACCOUNTING_MAPPING_APPROVED !== 'true' || !process.env.P7_COMPANY_CASH_ACCOUNT_CODE
      || !process.env.P7_CASH_TRANSIT_ACCOUNT_CODE || !process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE || !process.env.P7_CASH_FUNDING_ACCOUNT_CODE) {
      throw new ServiceUnavailableException('Accountant-approved physical cash account mapping is required.');
    }
  }
  private async employee(userId: string, session?: ClientSession) {
    let query = this.employees.findOne({ userId, status: EmployeeStatus.APPROVED });
    if (session) query = query.session(session);
    const profile = await query.exec();
    if (!profile?.divisionId) throw new ForbiddenException('An approved employee and Service Location are required.');
    return profile;
  }
  private async policy(locationId: string, session: ClientSession) {
    const row = await this.policies.findOne({ divisionId: locationId, active: true, effectiveAt: { $lte: new Date() } }).sort({ revision: -1 }).session(session).exec();
    if (!row) throw new ServiceUnavailableException('Physical cash policy is not configured for this Service Location.');
    return row;
  }
  private async lock(locationId: string, session: ClientSession) {
    const lock = await this.controls.findOneAndUpdate({ scopeKey: `LOCATION:${locationId}` }, { $setOnInsert: { divisionId: locationId }, $inc: { lockVersion: 1 } }, { session, new: true, upsert: true, setDefaultsOnInsert: true });
    if (!lock) throw new ConflictException('Could not acquire physical cash custody lock.');
  }
  private async lockCompany(session: ClientSession) {
    const lock = await this.controls.findOneAndUpdate({ scopeKey: 'COMPANY' }, { $setOnInsert: { divisionId: null }, $inc: { lockVersion: 1 } }, { session, new: true, upsert: true, setDefaultsOnInsert: true });
    if (!lock) throw new ConflictException('Could not acquire physical cash custody lock.');
  }
  private async balance(locationId: string | null, employeeId: string | null, session: ClientSession) {
    const filter: Record<string, unknown> = locationId ? { divisionId: locationId } : {};
    if (employeeId) filter.employeeProfileId = employeeId;
    const movements = await this.movements.find(filter).session(session).lean().exec();
    const reservations = employeeId ? await this.pickupReservations.find({ divisionId: locationId, employeeProfileId: employeeId, status: { $in: ['ACTIVE', 'HANDOVER_PENDING', 'DISPUTED'] } }).session(session).lean().exec() : [];
    const heldReturns = employeeId ? await this.returns.find({ divisionId: locationId, employeeProfileId: employeeId, status: { $in: ['REQUESTED', 'APPROVED'] } }).session(session).lean().exec() : [];
    return calculatePhysicalCashBalance(movements.map((row) => ({ amountPaise: row.amountPaise,
      fromCustody: row.fromCustody as CustodyBucket, toCustody: row.toCustody as CustodyBucket })), [
      ...reservations.map((row) => ({ amountPaise: row.amountPaise, status: row.status as 'ACTIVE' | 'HANDOVER_PENDING' | 'DISPUTED' })),
      ...heldReturns.map((row) => ({ amountPaise: row.amountPaise, status: 'ACTIVE' as const })),
    ], employeeId ? 'EMPLOYEE' : 'COMPANY');
  }
  private async audit(actor: Actor, action: string, requestId: string, locationId: string, amount: number, session: ClientSession, metadata: Record<string, unknown> = {}, resource = 'CashIssuanceRequest') {
    await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'EMPLOYEE', action, resource, resourceId: requestId,
      metadata: { divisionId: locationId, amountPaise: amount, ...metadata } }], { session, ordered: true });
  }
  private assertCashAdmin(actor: Actor) {
    if (actor.staffRole !== 'SUPER_ADMIN' && actor.staffRole !== 'ACCOUNTANT') throw new ForbiddenException('Cash administration permission is required.');
  }
  private async assertAdminLocation(actor: Actor, divisionId: string, session: ClientSession) {
    if (actor.staffRole === 'SUPER_ADMIN') return;
    const credential = await this.admins.findOne({ userId: actor.userId }).session(session).lean().exec();
    if (!credential?.divisionId) throw new ForbiddenException('Cash custody Service Location is not assigned.');
    const [assigned, requested] = await Promise.all([
      this.divisions.findById(credential.divisionId).session(session).lean().exec(),
      this.divisions.findById(divisionId).session(session).lean().exec(),
    ]);
    const assignedOwner = String(assigned?.operationalOwnerDivisionId || assigned?._id || '');
    const requestedOwner = String(requested?.operationalOwnerDivisionId || requested?._id || '');
    if (!requested || !requested.isActive || !assignedOwner || assignedOwner !== requestedOwner) throw new ForbiddenException('Cash custody is outside the assigned Service Location.');
  }

  async setEmployeeCashSuspension(actor: Actor, employeeProfileId: string, suspended: boolean, reason: string) {
    this.assertCashAdmin(actor);
    if (!/^[a-f\d]{24}$/i.test(employeeProfileId) || typeof suspended !== 'boolean'
      || !reason?.trim() || reason.trim().length < 3 || reason.trim().length > 500) {
      throw new BadRequestException('Employee, suspension state and a reason of 3 to 500 characters are required.');
    }
    return this.transactions.runInTransaction(async (session) => {
      const profile = await this.employees.findById(employeeProfileId).session(session).exec();
      if (!profile?.divisionId) throw new ConflictException('Employee Service Location is unavailable.');
      const locationId = await this.canonicalLocation(String(profile.divisionId), session);
      await this.assertAdminLocation(actor, locationId, session);
      await this.lock(locationId, session);
      await this.lockEmployeeGate(employeeProfileId, session);
      const now = new Date();
      const row = await this.controls.findOneAndUpdate(
        { scopeKey: `EMPLOYEE_CASH_SUSPENSION:${employeeProfileId}` },
        { $setOnInsert: { scopeKey: `EMPLOYEE_CASH_SUSPENSION:${employeeProfileId}`, divisionId: locationId },
          $set: { cashSuspended: suspended, cashSuspensionReason: reason.trim(), cashSuspendedBy: actor.userId,
            cashSuspendedAt: suspended ? now : null } },
        { session, new: true, upsert: true, setDefaultsOnInsert: true },
      );
      if (!row) throw new ConflictException('Employee cash suspension could not be updated.');
      await this.audit(actor, suspended ? 'EMPLOYEE_CASH_CUSTODY_SUSPENDED' : 'EMPLOYEE_CASH_CUSTODY_REINSTATED',
        employeeProfileId, locationId, 0, session, { suspended, reason: reason.trim(), employeeProfileId }, 'EmployeeCashCustody');
      if (this.outbox) await this.outbox.createEvent('employee.cash-custody-restriction-changed', {
        employeeProfileId, employeeUserId: String(profile.userId), divisionId: locationId, suspended,
        reason: reason.trim(), actorId: actor.userId, changedAt: now,
      }, session);
      return { employeeProfileId, divisionId: locationId, suspended, reason: reason.trim(), changedAt: now };
    });
  }

  async recordCompanyCashReceipt(actor: Actor, input: { divisionId: string; amountPaise: number; sourceType: string; sourceId: string; evidenceReference: string; reason: string }) {
    this.enabled(); this.assertCashAdmin(actor);
    if (!/^[a-f\d]{24}$/i.test(input.divisionId) || !paise(input.amountPaise) || !input.sourceType?.trim() || !input.sourceId?.trim() || !input.evidenceReference?.trim() || input.reason?.trim().length < 3) throw new BadRequestException('A valid location, amount, funding source, evidence and reason are required.');
    return this.transactions.runInTransaction(async (session) => {
      await this.lock(input.divisionId, session);
      await this.lockCompany(session);
      await this.assertAdminLocation(actor, input.divisionId, session);
      const cash = await this.posting.accountId(process.env.P7_COMPANY_CASH_ACCOUNT_CODE!, input.divisionId, session);
      const funding = await this.posting.accountId(process.env.P7_CASH_FUNDING_ACCOUNT_CODE!, input.divisionId, session);
      const journal = await this.posting.post({ currency: 'INR', sourceType: input.sourceType.trim(), sourceId: input.sourceId.trim(), postingType: 'APPROVED_PHYSICAL_CASH_RECEIPT', idempotencyKey: `physical-cash-receipt:${input.sourceType}:${input.sourceId}`, divisionId: input.divisionId, actorId: actor.userId, actorRole: actor.staffRole!, lines: [
        { accountId: cash, debitPaise: input.amountPaise, creditPaise: 0, serviceLocationId: input.divisionId, memo: 'Documented company physical cash receipt' },
        { accountId: funding, debitPaise: 0, creditPaise: input.amountPaise, serviceLocationId: input.divisionId, memo: `Funding evidence ${input.evidenceReference}` },
      ] }, session);
      const [movement] = await this.movements.create([{ idempotencyKey: `physical-cash-receipt:${input.sourceType}:${input.sourceId}`, type: 'CASH_RECEIPT', divisionId: input.divisionId, businessDate: businessDate(), amountPaise: input.amountPaise, fromCustody: 'IN_TRANSIT', toCustody: 'COMPANY', sourceType: input.sourceType.trim(), sourceId: input.sourceId.trim(), actorId: actor.userId, actorRole: actor.staffRole!, reason: input.reason.trim(), journalId: String(journal._id), occurredAt: new Date() }], { session, ordered: true });
      await this.audit(actor, 'PHYSICAL_CASH_RECEIPT_RECORDED', String(movement!._id), input.divisionId, input.amountPaise, session, { sourceType: input.sourceType, sourceId: input.sourceId, evidenceReference: input.evidenceReference });
      return movement;
    });
  }

  async requestCash(actor: Actor, input: { amountPaise: number; purpose: 'INITIAL' | 'TOP_UP'; reason: string; idempotencyKey: string }) {
    this.enabled();
    if (!paise(input.amountPaise) || !input.idempotencyKey || input.idempotencyKey.length > 120 || input.reason?.trim().length < 3) throw new BadRequestException('A valid paise amount, idempotency key and reason are required.');
    return this.transactions.runInTransaction(async (session) => {
      const profile = await this.employee(actor.userId, session);
      const old = await this.requests.findOne({ idempotencyKey: input.idempotencyKey }).session(session).exec();
      if (old) {
        if (String(old.employeeProfileId) !== String(profile._id) || old.requestedPaise !== input.amountPaise) throw new ConflictException('Cash request idempotency key conflicts with existing request.');
        return old;
      }
      await this.assertEmployeeCashNotSuspended(String(profile._id), session);
      const policy = await this.policy(String(profile.divisionId), session);
      const [created] = await this.requests.create([{ idempotencyKey: input.idempotencyKey, employeeProfileId: String(profile._id), divisionId: String(profile.divisionId),
        requestedPaise: input.amountPaise, purpose: input.purpose, requestReason: input.reason.trim(), status: 'REQUESTED', requestedBy: actor.userId, policyRevision: policy.revision }], { session, ordered: true });
      await this.audit(actor, 'PHYSICAL_CASH_REQUESTED', String(created!._id), String(profile.divisionId), input.amountPaise, session, { purpose: input.purpose });
      return created;
    });
  }

  async listOwnRequests(actor: Actor) {
    const profile = await this.employee(actor.userId);
    return this.requests.find({ employeeProfileId: String(profile._id) }).sort({ createdAt: -1 }).limit(100).lean().exec();
  }

  async listRequests(actor: Actor, divisionId: string) {
    this.assertCashAdmin(actor);
    if (!/^[a-f\d]{24}$/i.test(divisionId)) throw new BadRequestException('Select a valid Service Location.');
    return this.transactions.runInTransaction(async (session) => {
      await this.assertAdminLocation(actor, divisionId, session);
      return this.requests.find({ divisionId }).sort({ createdAt: -1 }).limit(200).lean().session(session).exec();
    });
  }

  async revisePolicy(actor: Actor, input: {
    divisionId: string; limits: { companyExposureLimitPaise: number; locationExposureLimitPaise: number; employeeCustodyLimitPaise: number;
      employeeDailySpendLimitPaise: number; perPickupLimitPaise: number; customerDailyLimitPaise: number; approvalThresholdPaise: number; maxUnresolvedExposurePaise: number };
    effectiveAt: string; reason: string;
    reconciliation?: { required: boolean; countDeadlineHours?: number; reviewDeadlineHours?: number;
      overnightCustodyAllowed?: boolean; maxOvernightCustodyPaise?: number; maxUnresolvedDiscrepancyPaise?: number;
      restrictJourneyOnOverdue?: boolean; restrictCashOnDiscrepancy?: boolean; restrictJourneyOnOvernight?: boolean };
  }) {
    this.enabled(); this.assertCashAdmin(actor);
    if (!/^[a-f\d]{24}$/i.test(input.divisionId) || !input.reason?.trim() || input.reason.trim().length > 500 || !Number.isFinite(Date.parse(input.effectiveAt))) throw new BadRequestException('Valid Service Location, effective date and policy reason are required.');
    const values = Object.values(input.limits);
    if (values.some((amount) => !Number.isSafeInteger(amount) || amount <= 0)) throw new BadRequestException('Cash policy limits must be positive integer paise.');
    if (input.reconciliation && (typeof input.reconciliation.required !== 'boolean'
      || (input.reconciliation.countDeadlineHours !== undefined && (!Number.isSafeInteger(input.reconciliation.countDeadlineHours)
        || input.reconciliation.countDeadlineHours < 0 || input.reconciliation.countDeadlineHours > 168))
      || (input.reconciliation.reviewDeadlineHours !== undefined && (!Number.isSafeInteger(input.reconciliation.reviewDeadlineHours)
        || input.reconciliation.reviewDeadlineHours < 0 || input.reconciliation.reviewDeadlineHours > 168))
      || (input.reconciliation.maxOvernightCustodyPaise !== undefined && !validOptionalCashLimit(input.reconciliation.maxOvernightCustodyPaise))
      || (input.reconciliation.maxUnresolvedDiscrepancyPaise !== undefined && !validOptionalCashLimit(input.reconciliation.maxUnresolvedDiscrepancyPaise))
      || (input.reconciliation.overnightCustodyAllowed !== undefined && typeof input.reconciliation.overnightCustodyAllowed !== 'boolean')
      || (input.reconciliation.restrictJourneyOnOverdue !== undefined && typeof input.reconciliation.restrictJourneyOnOverdue !== 'boolean')
      || (input.reconciliation.restrictCashOnDiscrepancy !== undefined && typeof input.reconciliation.restrictCashOnDiscrepancy !== 'boolean')
      || (input.reconciliation.restrictJourneyOnOvernight !== undefined && typeof input.reconciliation.restrictJourneyOnOvernight !== 'boolean'))) {
      throw new BadRequestException('Cash reconciliation policy deadline must be between 0 and 168 hours.');
    }
    return this.transactions.runInTransaction(async (session) => {
      await this.assertAdminLocation(actor, input.divisionId, session);
      await this.lock(input.divisionId, session);
      const current = await this.policies.findOne({ divisionId: input.divisionId }).sort({ revision: -1 }).session(session).exec();
      const revision = (current?.revision || 0) + 1;
      if (current?.active) { current.active = false; await current.save({ session }); }
      const [policy] = await this.policies.create([{ divisionId: input.divisionId, revision, ...input.limits,
        reconciliationRequired: input.reconciliation?.required ?? current?.reconciliationRequired ?? false,
        countDeadlineHours: input.reconciliation?.countDeadlineHours ?? current?.countDeadlineHours ?? null,
        reviewDeadlineHours: input.reconciliation?.reviewDeadlineHours ?? current?.reviewDeadlineHours ?? null,
        overnightCustodyAllowed: input.reconciliation?.overnightCustodyAllowed ?? current?.overnightCustodyAllowed ?? null,
        maxOvernightCustodyPaise: input.reconciliation?.maxOvernightCustodyPaise ?? current?.maxOvernightCustodyPaise ?? null,
        maxUnresolvedDiscrepancyPaise: input.reconciliation?.maxUnresolvedDiscrepancyPaise ?? current?.maxUnresolvedDiscrepancyPaise ?? null,
        restrictJourneyOnOverdue: input.reconciliation?.restrictJourneyOnOverdue ?? current?.restrictJourneyOnOverdue ?? false,
        restrictCashOnDiscrepancy: input.reconciliation?.restrictCashOnDiscrepancy ?? current?.restrictCashOnDiscrepancy ?? false,
        restrictJourneyOnOvernight: input.reconciliation?.restrictJourneyOnOvernight ?? current?.restrictJourneyOnOvernight ?? false,
        effectiveAt: new Date(input.effectiveAt), active: true, updatedBy: actor.userId, reason: input.reason.trim() }], { session, ordered: true });
      await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole!, action: 'PHYSICAL_CASH_POLICY_REVISED', resource: 'PhysicalCashPolicy', resourceId: String(policy!._id), metadata: { divisionId: input.divisionId, revision, limits: input.limits, reconciliation: {
        required: policy!.reconciliationRequired, countDeadlineHours: policy!.countDeadlineHours,
        reviewDeadlineHours: policy!.reviewDeadlineHours, overnightCustodyAllowed: policy!.overnightCustodyAllowed,
        maxOvernightCustodyPaise: policy!.maxOvernightCustodyPaise,
        maxUnresolvedDiscrepancyPaise: policy!.maxUnresolvedDiscrepancyPaise,
        restrictJourneyOnOverdue: policy!.restrictJourneyOnOverdue, restrictCashOnDiscrepancy: policy!.restrictCashOnDiscrepancy,
        restrictJourneyOnOvernight: policy!.restrictJourneyOnOvernight,
      }, reason: input.reason.trim() } }], { session, ordered: true });
      return policy;
    });
  }

  async approveRequest(actor: Actor, requestId: string, decision: { approvedPaise?: number; reason: string; approve: boolean }) {
    this.enabled(); this.assertCashAdmin(actor);
    if (!decision.reason || decision.reason.trim().length < 3 || (decision.approve && !paise(Number(decision.approvedPaise)))) throw new BadRequestException('A reason and valid approved amount are required.');
    return this.transactions.runInTransaction(async (session) => {
      const request = await this.requests.findById(requestId).session(session).exec();
      if (!request || request.status !== 'REQUESTED') throw new ConflictException('Cash request is not pending.');
      await this.assertAdminLocation(actor, String(request.divisionId), session);
      if (request.requestedBy === actor.userId) throw new ForbiddenException('Requesters cannot approve their own cash request.');
      await this.lock(String(request.divisionId), session);
      await this.lockCompany(session);
      const profile = await this.employees.findById(request.employeeProfileId).session(session).exec();
      const policy = await this.policy(String(request.divisionId), session);
      if (!profile || profile.status !== EmployeeStatus.APPROVED || String(profile.divisionId) !== String(request.divisionId) || request.policyRevision !== policy.revision) throw new ConflictException('Employee or cash policy changed; review the request again.');
      if (decision.approve) {
        const company = await this.balance(null, null, session);
        const locationCompany = await this.balance(String(request.divisionId), null, session);
        const employee = await this.balance(String(request.divisionId), String(profile._id), session);
        const pending = await this.requests.aggregate([{ $match: { status: 'APPROVED' } }, { $group: { _id: null, amount: { $sum: '$approvedPaise' } } }]).session(session);
        const reserved = Number(pending[0]?.amount || 0);
        const pendingLocation = await this.requests.aggregate([{ $match: { divisionId: request.divisionId, status: 'APPROVED' } }, { $group: { _id: null, amount: { $sum: '$approvedPaise' } } }]).session(session);
        const reservedLocation = Number(pendingLocation[0]?.amount || 0);
        assertCashIssuanceApproval({ requestedBy: String(request.requestedBy), approvedBy: actor.userId, requestStatus: request.status,
          requestedPaise: request.requestedPaise, approvedPaise: Number(decision.approvedPaise), companyAvailablePaise: company.availablePaise - reserved,
          locationAvailablePaise: locationCompany.availablePaise - reservedLocation,
          employeeCustodyPaise: employee.expectedPaise, policy: policy.toObject() });
        request.approvedPaise = Number(decision.approvedPaise); request.status = 'APPROVED';
      } else request.status = 'REJECTED';
      request.decidedBy = actor.userId; request.decidedAt = new Date(); request.decisionReason = decision.reason.trim();
      await request.save({ session });
      await this.audit(actor, decision.approve ? 'PHYSICAL_CASH_REQUEST_APPROVED' : 'PHYSICAL_CASH_REQUEST_REJECTED', requestId, String(request.divisionId), Number(request.approvedPaise || 0), session, { reason: decision.reason });
      return request;
    });
  }

  async confirmIssue(actor: Actor, requestId: string, evidenceReference: string) {
    this.enabled(); this.assertCashAdmin(actor);
    if (!evidenceReference?.trim() || evidenceReference.length > 200) throw new BadRequestException('Handover evidence reference is required.');
    return this.transactions.runInTransaction(async (session) => {
      const request = await this.requests.findById(requestId).session(session).exec();
      if (!request || request.status !== 'APPROVED' || !request.approvedPaise) throw new ConflictException('Only approved reserved cash can be physically issued.');
      await this.assertAdminLocation(actor, String(request.divisionId), session);
      await this.lock(String(request.divisionId), session);
      await this.lockCompany(session);
      const companyCash = await this.posting.accountId(process.env.P7_COMPANY_CASH_ACCOUNT_CODE!, String(request.divisionId), session);
      const transit = await this.posting.accountId(process.env.P7_CASH_TRANSIT_ACCOUNT_CODE!, String(request.divisionId), session);
      const journal = await this.posting.post({ currency: 'INR', sourceType: 'PHYSICAL_CASH_ISSUANCE', sourceId: requestId, postingType: 'CASH_TO_TRANSIT',
        idempotencyKey: `physical-cash:${requestId}:issue`, divisionId: String(request.divisionId), actorId: actor.userId, actorRole: actor.staffRole!, lines: [
          { accountId: transit, debitPaise: request.approvedPaise, creditPaise: 0, serviceLocationId: String(request.divisionId), memo: 'Cash issued pending employee acknowledgment' },
          { accountId: companyCash, debitPaise: 0, creditPaise: request.approvedPaise, serviceLocationId: String(request.divisionId), memo: 'Company cash handed to employee in transit' },
        ] }, session);
      const [movement] = await this.movements.create([{ idempotencyKey: `cash-issue:${requestId}`, type: request.purpose === 'TOP_UP' ? 'TOP_UP' : 'ISSUANCE', employeeProfileId: String(request.employeeProfileId), divisionId: String(request.divisionId), businessDate: businessDate(), amountPaise: request.approvedPaise, fromCustody: 'COMPANY', toCustody: 'IN_TRANSIT', sourceType: 'CashIssuanceRequest', sourceId: requestId, actorId: actor.userId, actorRole: actor.staffRole!, reason: request.decisionReason, journalId: String(journal._id), occurredAt: new Date() }], { session, ordered: true });
      request.status = 'ISSUED_PENDING_ACK'; request.issuerId = actor.userId; request.issuedAt = new Date(); request.evidenceReference = evidenceReference.trim(); request.movementId = String(movement!._id);
      await request.save({ session });
      await this.audit(actor, 'PHYSICAL_CASH_ISSUED_PENDING_ACK', requestId, String(request.divisionId), request.approvedPaise, session, { evidenceReference });
      return request;
    });
  }

  async acknowledgeIssue(actor: Actor, requestId: string, receivedPaise: number) {
    if (!paise(receivedPaise)) throw new BadRequestException('Received amount must be integer paise.');
    return this.transactions.runInTransaction(async (session) => {
      const profile = await this.employee(actor.userId, session);
      await this.lock(String(profile.divisionId), session);
      const request = await this.requests.findById(requestId).session(session).exec();
      if (!request || String(request.employeeProfileId) !== String(profile._id) || String(request.divisionId) !== String(profile.divisionId)) throw new ForbiddenException('Cash issuance does not belong to this employee and location.');
      if (request.status === 'ACKNOWLEDGED' && request.approvedPaise === receivedPaise) return request;
      if (request.status !== 'ISSUED_PENDING_ACK' || request.approvedPaise !== receivedPaise) {
        if (request.status === 'ISSUED_PENDING_ACK') { request.status = 'DISPUTED'; await request.save({ session }); await this.audit(actor, 'PHYSICAL_CASH_ISSUANCE_DISPUTED', requestId, String(request.divisionId), request.approvedPaise || 0, session, { claimedAmountPaise: receivedPaise }); }
        return request;
      }
      this.requireAccountingMapping();
      const transit = await this.posting.accountId(process.env.P7_CASH_TRANSIT_ACCOUNT_CODE!, String(request.divisionId), session);
      const employeeCash = await this.posting.accountId(process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE!, String(request.divisionId), session);
      const journal = await this.posting.post({ currency: 'INR', sourceType: 'PHYSICAL_CASH_ISSUANCE', sourceId: requestId, postingType: 'TRANSIT_TO_EMPLOYEE', idempotencyKey: `physical-cash:${requestId}:ack`, divisionId: String(request.divisionId), actorId: actor.userId, actorRole: 'EMPLOYEE', lines: [
        { accountId: employeeCash, debitPaise: receivedPaise, creditPaise: 0, serviceLocationId: String(request.divisionId), memo: 'Acknowledged employee cash custody' },
        { accountId: transit, debitPaise: 0, creditPaise: receivedPaise, serviceLocationId: String(request.divisionId), memo: 'Employee acknowledged physical cash' },
      ] }, session);
      const [movement] = await this.movements.create([{ idempotencyKey: `cash-issue-ack:${requestId}`, type: 'ISSUANCE', employeeProfileId: String(profile._id), divisionId: String(profile.divisionId), businessDate: businessDate(), amountPaise: receivedPaise, fromCustody: 'IN_TRANSIT', toCustody: 'EMPLOYEE', sourceType: 'CashIssuanceRequest', sourceId: requestId, actorId: actor.userId, actorRole: 'EMPLOYEE', journalId: String(journal._id), occurredAt: new Date() }], { session, ordered: true });
      request.status = 'ACKNOWLEDGED'; request.acknowledgedBy = actor.userId; request.acknowledgedAt = new Date(); request.movementId = String(movement!._id); await request.save({ session });
      await this.audit(actor, 'PHYSICAL_CASH_ACKNOWLEDGED', requestId, String(request.divisionId), receivedPaise, session);
      return request;
    });
  }

  async requestReturn(actor: Actor, input: { amountPaise: number; idempotencyKey: string; reason: string }) {
    this.enabled();
    if (!paise(input.amountPaise) || !input.idempotencyKey?.trim() || input.idempotencyKey.trim().length > 120 || input.reason?.trim().length < 3) throw new BadRequestException('A positive paise amount, idempotency key and return reason are required.');
    const idempotencyKey = input.idempotencyKey.trim();
    return this.transactions.runInTransaction(async (session) => {
      const profile = await this.employee(actor.userId, session);
      const prior = await this.returns.findOne({ idempotencyKey }).session(session).exec();
      if (prior) {
        if (String(prior.employeeProfileId) !== String(profile._id) || prior.amountPaise !== input.amountPaise) throw new ConflictException('Return idempotency key conflicts with an existing request.');
        return prior;
      }
      await this.lock(String(profile.divisionId), session);
      const policy = await this.policy(String(profile.divisionId), session);
      const balance = await this.balance(String(profile.divisionId), String(profile._id), session);
      if (balance.availablePaise < input.amountPaise) throw new ConflictException('Return amount exceeds unreserved employee cash custody.');
      const [created] = await this.returns.create([{ idempotencyKey, employeeProfileId: String(profile._id), divisionId: String(profile.divisionId), amountPaise: input.amountPaise, requestedBy: actor.userId, requestedAt: new Date(), policyRevision: policy.revision, status: 'REQUESTED', reason: input.reason.trim() }], { session, ordered: true });
      await this.audit(actor, 'PHYSICAL_CASH_RETURN_REQUESTED', String(created!._id), String(profile.divisionId), input.amountPaise, session, { reason: input.reason.trim() }, 'CashReturn');
      return created;
    });
  }

  async listOwnReturns(actor: Actor) {
    const profile = await this.employee(actor.userId);
    return this.returns.find({ employeeProfileId: String(profile._id) }).sort({ createdAt: -1 }).limit(100).lean().exec();
  }

  async listReturns(actor: Actor, divisionId: string) {
    this.assertCashAdmin(actor);
    if (!/^[a-f\d]{24}$/i.test(divisionId)) throw new BadRequestException('Select a valid Service Location.');
    return this.transactions.runInTransaction(async (session) => {
      await this.assertAdminLocation(actor, divisionId, session);
      return this.returns.find({ divisionId }).sort({ createdAt: -1 }).limit(200).lean().session(session).exec();
    });
  }

  async decideReturn(actor: Actor, returnId: string, approve: boolean, reason: string) {
    this.assertCashAdmin(actor);
    if (!reason?.trim() || reason.trim().length < 3) throw new BadRequestException('A decision reason is required.');
    if (approve) this.enabled();
    return this.transactions.runInTransaction(async (session) => {
      const row = await this.returns.findById(returnId).session(session).exec();
      if (!row || row.status !== 'REQUESTED') throw new ConflictException('Cash return is not awaiting approval.');
      await this.assertAdminLocation(actor, String(row.divisionId), session);
      if (String(row.requestedBy) === actor.userId) throw new ForbiddenException('Return requester cannot approve their own return.');
      await this.lock(String(row.divisionId), session);
      await this.lockCompany(session);
      if (approve) { row.status = 'APPROVED'; row.approvedBy = actor.userId; row.approvedAt = new Date(); }
      else row.status = 'CANCELLED';
      row.decidedBy = actor.userId; row.decidedAt = new Date(); row.decisionReason = reason.trim();
      await row.save({ session });
      await this.audit(actor, approve ? 'PHYSICAL_CASH_RETURN_APPROVED' : 'PHYSICAL_CASH_RETURN_REJECTED', returnId, String(row.divisionId), row.amountPaise, session, { reason: reason.trim() }, 'CashReturn');
      return row;
    });
  }

  async handoverReturn(actor: Actor, returnId: string, evidenceReference: string) {
    if (!evidenceReference?.trim() || evidenceReference.length > 200) throw new BadRequestException('Physical return handover evidence is required.');
    return this.transactions.runInTransaction(async (session) => {
      const profile = await this.employee(actor.userId, session);
      const row = await this.returns.findById(returnId).session(session).exec();
      if (!row || String(row.employeeProfileId) !== String(profile._id) || String(row.divisionId) !== String(profile.divisionId)) throw new ForbiddenException('Cash return does not belong to this employee and location.');
      if (row.status === 'HANDOVER_PENDING') return row;
      if (row.status !== 'APPROVED') throw new ConflictException('Only an approved cash return can be handed over.');
      this.requireAccountingMapping();
      await this.lock(String(row.divisionId), session);
      await this.lockCompany(session);
      const employeeCash = await this.posting.accountId(process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE!, String(row.divisionId), session);
      const transit = await this.posting.accountId(process.env.P7_CASH_TRANSIT_ACCOUNT_CODE!, String(row.divisionId), session);
      const journal = await this.posting.post({ currency: 'INR', sourceType: 'PHYSICAL_CASH_RETURN', sourceId: returnId, postingType: 'EMPLOYEE_TO_TRANSIT', idempotencyKey: `physical-cash-return:${returnId}:handover`, divisionId: String(row.divisionId), actorId: actor.userId, actorRole: 'EMPLOYEE', lines: [
        { accountId: transit, debitPaise: row.amountPaise, creditPaise: 0, serviceLocationId: String(row.divisionId), memo: 'Cash returned pending custodian receipt' },
        { accountId: employeeCash, debitPaise: 0, creditPaise: row.amountPaise, serviceLocationId: String(row.divisionId), memo: 'Employee physical cash handover' },
      ] }, session);
      const [movement] = await this.movements.create([{ idempotencyKey: `cash-return-handover:${returnId}`, type: 'CASH_RETURN', employeeProfileId: String(profile._id), divisionId: String(row.divisionId), businessDate: businessDate(), amountPaise: row.amountPaise, fromCustody: 'EMPLOYEE', toCustody: 'IN_TRANSIT', sourceType: 'CashReturn', sourceId: returnId, actorId: actor.userId, actorRole: 'EMPLOYEE', reason: row.reason, journalId: String(journal._id), occurredAt: new Date() }], { session, ordered: true });
      row.status = 'HANDOVER_PENDING'; row.evidenceReference = evidenceReference.trim(); row.handedOverAt = new Date(); row.employeeMovementId = String(movement!._id); await row.save({ session });
      await this.audit(actor, 'PHYSICAL_CASH_RETURN_HANDED_OVER', returnId, String(row.divisionId), row.amountPaise, session, { evidenceReference }, 'CashReturn');
      return row;
    });
  }

  async acknowledgeReturn(actor: Actor, returnId: string, receivedPaise: number) {
    this.assertCashAdmin(actor);
    if (!paise(receivedPaise)) throw new BadRequestException('Received amount must be integer paise.');
    return this.transactions.runInTransaction(async (session) => {
      const row = await this.returns.findById(returnId).session(session).exec();
      if (!row) throw new ConflictException('Cash return was not found.');
      await this.assertAdminLocation(actor, String(row.divisionId), session);
      if (String(row.requestedBy) === actor.userId) throw new ForbiddenException('Employee cannot confirm receipt of their own return.');
      if (row.status === 'COMPLETED' && row.amountPaise === receivedPaise) return row;
      if (row.status !== 'HANDOVER_PENDING') throw new ConflictException('Return has no physical handover awaiting receipt.');
      await this.lock(String(row.divisionId), session);
      if (row.amountPaise !== receivedPaise) {
        row.status = 'DISPUTED'; row.disputedReceivedPaise = receivedPaise; row.disputedAt = new Date();
        await row.save({ session });
        await this.audit(actor, 'PHYSICAL_CASH_RETURN_DISPUTED', returnId, String(row.divisionId), row.amountPaise, session, { receivedPaise }, 'CashReturn');
        return row;
      }
      this.requireAccountingMapping();
      await this.lockCompany(session);
      const companyCash = await this.posting.accountId(process.env.P7_COMPANY_CASH_ACCOUNT_CODE!, String(row.divisionId), session);
      const transit = await this.posting.accountId(process.env.P7_CASH_TRANSIT_ACCOUNT_CODE!, String(row.divisionId), session);
      const journal = await this.posting.post({ currency: 'INR', sourceType: 'PHYSICAL_CASH_RETURN', sourceId: returnId, postingType: 'TRANSIT_TO_COMPANY', idempotencyKey: `physical-cash-return:${returnId}:receipt`, divisionId: String(row.divisionId), actorId: actor.userId, actorRole: actor.staffRole!, lines: [
        { accountId: companyCash, debitPaise: receivedPaise, creditPaise: 0, serviceLocationId: String(row.divisionId), memo: 'Custodian acknowledged returned cash' },
        { accountId: transit, debitPaise: 0, creditPaise: receivedPaise, serviceLocationId: String(row.divisionId), memo: 'Returned cash received by company custodian' },
      ] }, session);
      const [movement] = await this.movements.create([{ idempotencyKey: `cash-return-received:${returnId}`, type: 'CASH_RETURN', employeeProfileId: String(row.employeeProfileId), divisionId: String(row.divisionId), businessDate: businessDate(), amountPaise: receivedPaise, fromCustody: 'IN_TRANSIT', toCustody: 'COMPANY', sourceType: 'CashReturn', sourceId: returnId, actorId: actor.userId, actorRole: actor.staffRole!, reason: row.reason, journalId: String(journal._id), occurredAt: new Date() }], { session, ordered: true });
      row.status = 'COMPLETED'; row.receivingCustodianId = actor.userId; row.receivedAt = new Date(); row.companyMovementId = String(movement!._id); row.finalJournalId = String(journal._id); await row.save({ session });
      await this.audit(actor, 'PHYSICAL_CASH_RETURN_RECEIVED', returnId, String(row.divisionId), receivedPaise, session, {}, 'CashReturn');
      return row;
    });
  }

  async cancelReturn(actor: Actor, returnId: string, reason: string) {
    if (!reason?.trim() || reason.trim().length < 3) throw new BadRequestException('Cancellation reason is required.');
    return this.transactions.runInTransaction(async (session) => {
      const profile = await this.employee(actor.userId, session);
      const row = await this.returns.findById(returnId).session(session).exec();
      if (!row || String(row.employeeProfileId) !== String(profile._id)) throw new ForbiddenException('Cash return is not owned by this employee.');
      if (String(row.divisionId) !== String(profile.divisionId)) throw new ForbiddenException('Cash return is outside this employee Service Location.');
      if (row.status === 'HANDOVER_PENDING' || row.status === 'COMPLETED') throw new ConflictException('A physically handed-over return cannot be cancelled.');
      if (row.status !== 'REQUESTED' && row.status !== 'APPROVED') throw new ConflictException('Cash return cannot be cancelled from its current state.');
      await this.lock(String(row.divisionId), session);
      row.status = 'CANCELLED'; row.cancelledAt = new Date(); row.cancellationReason = reason.trim(); await row.save({ session });
      await this.audit(actor, 'PHYSICAL_CASH_RETURN_CANCELLED', returnId, String(row.divisionId), row.amountPaise, session, { reason: reason.trim() }, 'CashReturn');
      return row;
    });
  }

  private async pickupCashSnapshot(pickup: PickupDocument, session: ClientSession) {
    if (!pickup.assignment?.employeeProfileId || !pickup.assignment.assignedAt
      || !pickup.confirmation?.summaryHash || !Number.isSafeInteger(pickup.summaryVersion ?? 0)
      || !Number.isSafeInteger(pickup.assignmentRevision ?? 0) || !Number.isSafeInteger(pickup.totals?.totalAmount)
      || pickup.totals.totalAmount <= 0 || pickup.settlementPreference !== 'CASH') {
      throw new ConflictException('A final CASH pickup summary and current employee assignment are required.');
    }
    if (![PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING, PickupStatus.SETTLED].includes(pickup.status)
      || !pickup.timestamps?.verifiedAt || !pickup.timestamps?.weighingStartedAt || !pickup.timestamps?.handoverAt) {
      throw new ConflictException('Customer arrival verification, weighing and scrap handover must be complete before cash handover.');
    }
    const employee = await this.employees.findById(pickup.assignment.employeeProfileId).session(session).exec();
    if (!employee || employee.status !== EmployeeStatus.APPROVED || !employee.onDuty || !employee.divisionId) {
      throw new ForbiddenException('An active, approved assigned employee is required for cash handover.');
    }
    const locationId = await this.canonicalLocation(String(pickup.divisionId), session);
    if (await this.canonicalLocation(String(employee.divisionId), session) !== locationId) {
      throw new ForbiddenException('Employee is assigned to another Service Location.');
    }
    return { employee, locationId, customerId: String(pickup.customerId), amountPaise: pickup.totals.totalAmount,
      summaryHash: pickup.confirmation.summaryHash, summaryVersion: Number(pickup.summaryVersion || 0),
      assignmentRevision: Number(pickup.assignmentRevision || 0), businessDate: businessDate() };
  }

  private async cashLimitSnapshot(snapshot: Awaited<ReturnType<PhysicalCashService['pickupCashSnapshot']>>, session: ClientSession) {
    const { employee, locationId, customerId, businessDate: date } = snapshot;
    // MongoDB transaction sessions are deliberately used sequentially; the driver does
    // not support parallel operations on the same ClientSession.
    const policy = await this.policy(locationId, session);
    const employeeBalance = await this.balance(locationId, String(employee._id), session);
    const localMovements = await this.movements.find({ divisionId: locationId }).session(session).lean().exec();
    const allMovements = await this.movements.find({}).session(session).lean().exec();
    const activeReservations = await this.pickupReservations.find({ status: { $in: ['ACTIVE', 'HANDOVER_PENDING', 'DISPUTED'] } }).session(session).lean().exec();
    const paidEmployee = await this.movements.find({ divisionId: locationId, employeeProfileId: String(employee._id), businessDate: date, type: 'CUSTOMER_CASH_PAYMENT' }).session(session).lean().exec();
    const paidCustomer = await this.movements.find({ customerId, businessDate: date, type: 'CUSTOMER_CASH_PAYMENT' }).session(session).lean().exec();
    const dayStart = new Date(`${date}T00:00:00.000+05:30`);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    // Before P7, cash settlements had no physical-custody movement row. Include
    // same-day confirmed or unresolved cash obligations in both daily limits. A
    // P7 obligation already represented by a reservation or immutable movement is
    // excluded here so it is counted exactly once. Null payout status is treated
    // conservatively as unresolved; this read does not rewrite legacy records.
    const cashSettlementsForDailyExposure = await this.settlements.find({ type: SettlementType.CASH,
      status: SettlementStatus.COMPLETED, settledAt: { $gte: dayStart, $lt: dayEnd },
      $or: [{ payoutStatus: { $in: [PayoutStatus.CONFIRMED, PayoutStatus.PENDING_CONFIRMATION] } }, { payoutStatus: null }] })
      .session(session).lean().exec();
    const settledPickupIds = cashSettlementsForDailyExposure.map((row) => row.pickupId);
    const settledPickups = settledPickupIds.length ? await this.pickups.find({ _id: { $in: settledPickupIds },
      $or: [{ customerId }, { 'assignment.employeeProfileId': String(employee._id) }] })
      .select('_id customerId assignment.employeeProfileId').session(session).lean().exec() : [];
    const settledPickupById = new Map(settledPickups.map((row) => [String(row._id), row]));
    const movementBackedPickupIds = new Set([...paidEmployee, ...paidCustomer]
      .map((row) => String(row.pickupId || '')).filter(Boolean));
    const reservationBackedPickupIds = new Set(activeReservations.filter((row) => row.businessDate === date).map((row) => String(row.pickupId)));
    const reservationForThisPickup = activeReservations.find((row) => String(row.pickupId) === String((snapshot as any).pickupId));
    const otherReservations = activeReservations.filter((row) => String(row.pickupId) !== String((snapshot as any).pickupId));
    const localReserved = otherReservations.filter((row) => String(row.divisionId) === locationId).reduce((sum, row) => sum + row.amountPaise, 0);
    const globalReserved = otherReservations.reduce((sum, row) => sum + row.amountPaise, 0);
    const customerReservedToday = otherReservations.filter((row) => String(row.customerId) === customerId && row.businessDate === date).reduce((sum, row) => sum + row.amountPaise, 0);
    const employeeReservedToday = otherReservations.filter((row) => String(row.employeeProfileId) === String(employee._id) && row.businessDate === date).reduce((sum, row) => sum + row.amountPaise, 0);
    const legacyEmployeePaid = cashSettlementsForDailyExposure.reduce((sum, settlement) => {
      const pickupId = String(settlement.pickupId);
      const pickup = settledPickupById.get(pickupId);
      return pickup && String(pickup.assignment?.employeeProfileId || '') === String(employee._id)
        && !movementBackedPickupIds.has(pickupId) && !reservationBackedPickupIds.has(pickupId)
        ? sum + Number(settlement.amount || 0) : sum;
    }, 0);
    const legacyCustomerPaid = cashSettlementsForDailyExposure.reduce((sum, settlement) => {
      const pickupId = String(settlement.pickupId);
      const pickup = settledPickupById.get(pickupId);
      return pickup && String(pickup.customerId) === customerId && !movementBackedPickupIds.has(pickupId)
        && !reservationBackedPickupIds.has(pickupId)
        ? sum + Number(settlement.amount || 0) : sum;
    }, 0);
    const employeePaid = paidEmployee.reduce((sum, row) => sum + Number(row.amountPaise || 0), legacyEmployeePaid);
    const customerPaid = paidCustomer.reduce((sum, row) => sum + Number(row.amountPaise || 0), legacyCustomerPaid);
    const localExposure = this.controlledExposure(localMovements) + localReserved;
    const companyExposure = this.controlledExposure(allMovements) + globalReserved;
    const unresolvedExposure = globalReserved;
    if ([localReserved, globalReserved, customerReservedToday, employeeReservedToday, employeePaid, customerPaid].some((value) => !Number.isSafeInteger(value) || value < 0)) {
      throw new ConflictException('Cash reservation totals cannot be reconciled safely.');
    }
    return { policy, employeeBalance, availablePaise: employeeBalance.availablePaise + Number(reservationForThisPickup?.amountPaise || 0),
      companyExposure, localExposure, unresolvedExposure,
      employeeDailySpend: employeePaid + employeeReservedToday,
      customerDailySpend: customerPaid + customerReservedToday };
  }

  private async savePendingPickupReservation(pickup: PickupDocument, actor: Actor, session: ClientSession,
    snapshot: Awaited<ReturnType<PhysicalCashService['pickupCashSnapshot']>>, policyRevision: number, reason: string): Promise<PickupCashReservationDocument> {
    const idempotencyKey = `pickup-cash:${String(pickup._id)}:${snapshot.assignmentRevision}:${snapshot.summaryVersion}:${policyRevision}:pending:${reason}`;
    const existing = await this.pickupReservations.findOne({ idempotencyKey }).session(session).exec();
    if (existing) return existing;
    const [row] = await this.pickupReservations.create([{
      pickupId: String(pickup._id), customerId: snapshot.customerId, employeeProfileId: String(snapshot.employee._id),
      divisionId: snapshot.locationId, assignmentRevision: snapshot.assignmentRevision, summaryVersion: snapshot.summaryVersion,
      paymentMethod: 'CASH', policyRevision, summaryHash: snapshot.summaryHash, businessDate: snapshot.businessDate,
      amountPaise: snapshot.amountPaise, status: 'PENDING_ESTIMATE', active: false, idempotencyKey,
    }], { session, ordered: true });
    await this.audit(actor, 'PICKUP_CASH_RESERVATION_PENDING', String(row!._id), snapshot.locationId, snapshot.amountPaise, session,
      { pickupId: String(pickup._id), customerId: snapshot.customerId, reason }, 'PickupCashReservation');
    await this.writeReservationOutbox('physical-cash.pickup-reservation-pending', pickup, row!, session, { reason });
    return row!;
  }

  /** Called with the pickup's existing transaction session when a server-finalized summary is saved. */
  async reservePickupCash(pickup: PickupDocument, actor: Actor, session: ClientSession) {
    if (!this.isCustodyEnabled() || pickup.settlementPreference !== 'CASH') return { enabled: this.isCustodyEnabled(), status: 'NOT_REQUIRED' as const };
    const snapshot = { ...(await this.pickupCashSnapshot(pickup, session)), pickupId: String(pickup._id) };
    const restrictions = await this.cashReconciliation?.employeeRestrictionReasons(String(snapshot.employee._id), snapshot.locationId, session);
    if (restrictions?.cashSpending.length) throw new ConflictException({ message: 'Cash spending requires reconciliation review.',
      reasonCodes: restrictions.cashSpending });
    const priorHandover = await this.handovers.findOne({ pickupId: String(pickup._id) }).session(session).exec();
    if (priorHandover && ['AUTHORIZED', 'OUTCOME_UNCERTAIN', 'HANDED_OVER', 'ACKNOWLEDGMENT_PENDING', 'DISPUTED', 'RECONCILIATION_REQUIRED'].includes(priorHandover.status)) {
      if (priorHandover.summaryHash !== snapshot.summaryHash || priorHandover.amountPaise !== snapshot.amountPaise
        || priorHandover.assignmentRevision !== snapshot.assignmentRevision || priorHandover.summaryVersion !== snapshot.summaryVersion) {
        throw new ConflictException('An issued or uncertain cash handover prevents changing the pickup summary or assignment. Resolve the original handover first.');
      }
    }

    // Keep reservation history; only an unhanded, uncommitted reservation may be released.
    const active = await this.pickupReservations.findOne({ pickupId: String(pickup._id), status: { $in: ['ACTIVE', 'HANDOVER_PENDING', 'DISPUTED'] } }).session(session).exec();
    if (priorHandover?.instructionIssuedAt && active && priorHandover.summaryHash === snapshot.summaryHash
      && priorHandover.amountPaise === snapshot.amountPaise && priorHandover.assignmentRevision === snapshot.assignmentRevision
      && priorHandover.summaryVersion === snapshot.summaryVersion && String(priorHandover.reservationId) === String(active._id)) {
      return { enabled: true, eligible: ['ACTIVE', 'HANDOVER_PENDING'].includes(active.status), status: active.status,
        reservationId: String(active._id), requiredAmountPaise: snapshot.amountPaise, availableAmountPaise: null, shortfallPaise: 0 };
    }
    if (active && (active.summaryHash !== snapshot.summaryHash || active.amountPaise !== snapshot.amountPaise
      || active.assignmentRevision !== snapshot.assignmentRevision || active.summaryVersion !== snapshot.summaryVersion)) {
      if (priorHandover || active.status !== 'ACTIVE') throw new ConflictException('Cash exposure is already committed to the previous pickup summary.');
      active.status = 'RELEASED'; active.releasedAt = new Date(); active.releaseReason = 'Final pickup summary or assignment was revised before handover.';
      active.active = false;
      await active.save({ session });
      await this.audit(actor, 'PICKUP_CASH_RESERVATION_RELEASED', String(active._id), snapshot.locationId, active.amountPaise, session,
        { pickupId: String(pickup._id), reason: active.releaseReason }, 'PickupCashReservation');
      await this.writeReservationOutbox('physical-cash.pickup-reservation-released', pickup, active, session, { reason: active.releaseReason });
    }
    if (await this.isEmployeeCashSuspended(String(snapshot.employee._id), session)) {
      if (active?.status === 'ACTIVE' && !priorHandover) {
        active.status = 'RELEASED'; active.active = false; active.releasedAt = new Date();
        active.releaseReason = 'Employee cash custody is suspended before physical handover.'; await active.save({ session });
        await this.audit(actor, 'PICKUP_CASH_RESERVATION_RELEASED', String(active._id), snapshot.locationId,
          active.amountPaise, session, { pickupId: String(pickup._id), reason: active.releaseReason }, 'PickupCashReservation');
        await this.writeReservationOutbox('physical-cash.pickup-reservation-released', pickup, active, session, { reason: active.releaseReason });
      }
      const pending = await this.savePendingPickupReservation(pickup, actor, session, snapshot, active?.policyRevision || 0, 'EMPLOYEE_CASH_SUSPENDED');
      return { enabled: true, eligible: false, status: pending.status, reservationId: String(pending._id),
        requiredAmountPaise: snapshot.amountPaise, availableAmountPaise: 0, shortfallPaise: snapshot.amountPaise,
        reason: 'EMPLOYEE_CASH_SUSPENDED' };
    }
    if (process.env.P7_ACCOUNTING_MAPPING_APPROVED !== 'true' || !process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE) {
      await this.savePendingPickupReservation(pickup, actor, session, snapshot, 0, 'ACCOUNTING_MAPPING_UNAVAILABLE');
      return { enabled: true, eligible: false, status: 'PENDING_ESTIMATE', requiredAmountPaise: snapshot.amountPaise, availableAmountPaise: 0, shortfallPaise: snapshot.amountPaise };
    }
    // These write fences precede every aggregate limit read so concurrent reservations
    // for the same employee, location, company, or customer serialize in one transaction.
    await this.lock(snapshot.locationId, session); await this.lockCompany(session); await this.lockCustomer(snapshot.customerId, session);
    let details: Awaited<ReturnType<PhysicalCashService['cashLimitSnapshot']>>;
    try { details = await this.cashLimitSnapshot(snapshot, session); }
    catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      await this.savePendingPickupReservation(pickup, actor, session, snapshot, 0, 'POLICY_UNAVAILABLE');
      return { enabled: true, eligible: false, status: 'PENDING_ESTIMATE', requiredAmountPaise: snapshot.amountPaise, availableAmountPaise: 0, shortfallPaise: snapshot.amountPaise };
    }
    const policy = details.policy;
    if (active && active.status === 'ACTIVE' && active.policyRevision !== policy.revision && !priorHandover) {
      active.status = 'RELEASED'; active.releasedAt = new Date(); active.releaseReason = 'Cash policy revision changed before handover authorization.';
      active.active = false;
      await active.save({ session });
      await this.audit(actor, 'PICKUP_CASH_RESERVATION_RELEASED', String(active._id), snapshot.locationId, active.amountPaise, session,
        { pickupId: String(pickup._id), reason: active.releaseReason, previousPolicyRevision: active.policyRevision, nextPolicyRevision: policy.revision }, 'PickupCashReservation');
      await this.writeReservationOutbox('physical-cash.pickup-reservation-released', pickup, active, session,
        { reason: active.releaseReason, previousPolicyRevision: active.policyRevision, nextPolicyRevision: policy.revision });
    }
    const idempotencyKey = `pickup-cash:${String(pickup._id)}:${snapshot.assignmentRevision}:${snapshot.summaryVersion}:${policy.revision}`;
    let row: PickupCashReservationDocument | null = await this.pickupReservations.findOne({ idempotencyKey }).session(session).exec();
    const alreadyActive = row?.status === 'ACTIVE' && row.active;
    const shortfallPaise = Math.max(0, snapshot.amountPaise - details.availablePaise);
    let ineligibility: string | null = shortfallPaise ? 'INSUFFICIENT_EMPLOYEE_CASH' : null;
    try {
      assertPhysicalCashLimits({ limits: policy.toObject(), amountPaise: snapshot.amountPaise,
        companyExposurePaise: details.companyExposure, locationExposurePaise: details.localExposure,
        employeeCustodyPaise: details.employeeBalance.expectedPaise,
        employeeDailySpendPaise: details.employeeDailySpend, pickupCashPaise: 0,
        customerDailyCashPaise: details.customerDailySpend, unresolvedExposurePaise: details.unresolvedExposure });
    } catch (error) { ineligibility = error instanceof Error ? error.message : 'PHYSICAL_CASH_LIMIT_EXCEEDED'; }
    if (ineligibility) {
      const pending = row || await this.savePendingPickupReservation(pickup, actor, session, snapshot, policy.revision, ineligibility);
      await this.audit(actor, 'PICKUP_CASH_RESERVATION_REJECTED', String(pending._id), snapshot.locationId, snapshot.amountPaise, session,
        { pickupId: String(pickup._id), customerId: snapshot.customerId, reason: ineligibility, availableAmountPaise: details.availablePaise, shortfallPaise }, 'PickupCashReservation');
      await this.writeReservationOutbox('physical-cash.pickup-reservation-rejected', pickup, pending, session,
        { reason: ineligibility, requiredAmountPaise: snapshot.amountPaise });
      return { enabled: true, eligible: false, status: pending.status, reservationId: String(pending._id), requiredAmountPaise: snapshot.amountPaise,
        availableAmountPaise: details.availablePaise, shortfallPaise, reason: ineligibility };
    }
    if (row) {
      row.status = 'ACTIVE'; row.active = true; row.releasedAt = null; row.releaseReason = null; await row.save({ session });
    } else {
      const [created] = await this.pickupReservations.create([{
        pickupId: String(pickup._id), customerId: snapshot.customerId, employeeProfileId: String(snapshot.employee._id),
        divisionId: snapshot.locationId, assignmentRevision: snapshot.assignmentRevision, summaryVersion: snapshot.summaryVersion,
        paymentMethod: 'CASH', policyRevision: policy.revision, summaryHash: snapshot.summaryHash, businessDate: snapshot.businessDate,
        amountPaise: snapshot.amountPaise, status: 'ACTIVE', active: true, idempotencyKey,
      }], { session, ordered: true });
      row = created!;
    }
    await this.audit(actor, 'PICKUP_CASH_RESERVED', String(row._id), snapshot.locationId, snapshot.amountPaise, session,
      { pickupId: String(pickup._id), customerId: snapshot.customerId, summaryHash: snapshot.summaryHash,
        summaryVersion: snapshot.summaryVersion, assignmentRevision: snapshot.assignmentRevision, policyRevision: policy.revision }, 'PickupCashReservation');
    if (!alreadyActive) await this.writeReservationOutbox('physical-cash.pickup-reservation-active', pickup, row, session);
    return { enabled: true, eligible: true, status: 'ACTIVE', reservationId: String(row._id), requiredAmountPaise: snapshot.amountPaise,
      availableAmountPaise: details.availablePaise, shortfallPaise: 0 };
  }

  async getPickupCashEligibility(actor: Actor, pickupId: string): Promise<{ enabled: boolean; status: string; eligible?: boolean; requiredAmountPaise?: number; availableAmountPaise?: number; shortfallPaise?: number; paymentMethod?: string; locationId?: string; policyReady?: boolean }> {
    if (!this.isCustodyEnabled()) {
      if (!await this.hasPickupCashHandover(pickupId)) return { enabled: false, status: 'DISABLED', eligible: false };
      // A disabled rollout gate must never route an already-issued handover through
      // the legacy cash path. Permit only recovery of an exact, reported handover;
      // this does not create or extend a reservation.
      return this.transactions.runInTransaction(async (session) => {
        const pickup = await this.pickups.findById(pickupId).session(session).exec();
        if (!pickup) throw new ConflictException('Pickup was not found.');
        const profile = await this.employee(actor.userId, session);
        if (String(pickup.assignment?.employeeProfileId || '') !== String(profile._id)) throw new ForbiddenException('Pickup is not assigned to this employee.');
        const row = await this.handovers.findOne({ pickupId: String(pickup._id) }).session(session).exec();
        if (!row) return { enabled: false, status: 'DISABLED', eligible: false };
        try {
          const evidence = await this.cashAuthorizationEvidence(pickup, session);
          const eligible = !!evidence.handover.handedOverAt && evidence.handover.employeeReportedAmountPaise === evidence.handover.amountPaise;
          return { enabled: false, status: 'RECOVERY_REQUIRED', eligible,
            requiredAmountPaise: evidence.handover.amountPaise, paymentMethod: 'CASH',
            locationId: String(evidence.handover.divisionId) };
        } catch {
          return { enabled: false, status: 'RECOVERY_REQUIRED', eligible: false,
            requiredAmountPaise: row.amountPaise, paymentMethod: 'CASH', locationId: String(row.divisionId) };
        }
      });
    }
    return this.transactions.runInTransaction(async (session) => {
      const pickup = await this.pickups.findById(pickupId).session(session).exec();
      if (!pickup) throw new ConflictException('Pickup was not found.');
      const profile = await this.employee(actor.userId, session);
      if (String(pickup.assignment?.employeeProfileId || '') !== String(profile._id)) throw new ForbiddenException('Pickup is not assigned to this employee.');
      const snapshot = { ...(await this.pickupCashSnapshot(pickup, session)), pickupId: String(pickup._id) };
      if (await this.isEmployeeCashSuspended(String(profile._id), session)) return { enabled: true, status: 'SUSPENDED', eligible: false,
        requiredAmountPaise: snapshot.amountPaise, availableAmountPaise: 0, shortfallPaise: snapshot.amountPaise,
        paymentMethod: 'CASH', locationId: snapshot.locationId };
      const active = await this.pickupReservations.findOne({ pickupId: String(pickup._id), status: { $in: ['ACTIVE', 'HANDOVER_PENDING', 'DISPUTED'] } }).session(session).exec();
      const employeeBalance = await this.balance(snapshot.locationId, String(profile._id), session);
      const alreadyReserved = active && active.amountPaise === snapshot.amountPaise && active.summaryHash === snapshot.summaryHash ? active.amountPaise : 0;
      const availableAmountPaise = employeeBalance.availablePaise + alreadyReserved;
      const matchesCurrent = !!active && ['ACTIVE', 'HANDOVER_PENDING'].includes(active.status)
        && active.amountPaise === snapshot.amountPaise && active.summaryHash === snapshot.summaryHash
        && active.assignmentRevision === snapshot.assignmentRevision && active.summaryVersion === snapshot.summaryVersion;
      return { enabled: true, status: active?.status || (alreadyReserved ? 'ACTIVE' : 'ELIGIBILITY_PENDING'),
        eligible: matchesCurrent,
        requiredAmountPaise: snapshot.amountPaise, availableAmountPaise,
        shortfallPaise: Math.max(0, snapshot.amountPaise - availableAmountPaise), paymentMethod: 'CASH',
        locationId: snapshot.locationId, policyReady: !!(await this.policies.findOne({ divisionId: snapshot.locationId, active: true, effectiveAt: { $lte: new Date() } }).session(session).lean().exec()) };
    });
  }

  async createPickupCashHandoverIntent(actor: Actor, pickupId: string) {
    const hasPriorHandover = await this.hasPickupCashHandover(pickupId);
    if (this.isCustodyEnabled()) this.enabled();
    else if (!hasPriorHandover) throw new ServiceUnavailableException('Physical cash custody is not enabled.');
    this.assertSecureCashAcknowledgmentReady();
    return this.transactions.runInTransaction(async (session) => {
      const pickup = await this.pickups.findById(pickupId).session(session).exec();
      if (!pickup) throw new ConflictException('Pickup was not found.');
      const profile = await this.employee(actor.userId, session);
      if (String(pickup.assignment?.employeeProfileId || '') !== String(profile._id)) throw new ForbiddenException('Only the assigned employee may prepare this cash handover.');
      const existing = await this.handovers.findOne({ pickupId: String(pickup._id) }).session(session).exec();
      if (existing) {
        if (String(existing.employeeProfileId) !== String(profile._id)) throw new ForbiddenException('Cash handover belongs to another employee.');
        if (['ACKNOWLEDGED', 'DISPUTED', 'RECONCILIATION_REQUIRED'].includes(existing.status)) {
          return { handover: existing, instructionMayHaveBeenIssued: !!existing.instructionIssuedAt, recovered: true };
        }
        const snapshot = { ...(await this.pickupCashSnapshot(pickup, session)), pickupId: String(pickup._id) };
        if (existing.summaryHash !== snapshot.summaryHash || existing.amountPaise !== snapshot.amountPaise
          || existing.assignmentRevision !== snapshot.assignmentRevision || existing.summaryVersion !== snapshot.summaryVersion
          || String(existing.customerId) !== snapshot.customerId || String(existing.divisionId) !== snapshot.locationId) {
          existing.status = 'RECONCILIATION_REQUIRED'; await existing.save({ session });
          await this.audit(actor, 'PICKUP_CASH_HANDOVER_RECONCILIATION_REQUIRED', String(existing._id), String(existing.divisionId),
            existing.amountPaise, session, { pickupId: String(pickup._id), reason: 'Recovered handover no longer matches the pickup summary or assignment.' }, 'CashHandover');
          await this.writeCashOutbox('physical-cash.handover-reconciliation-required', pickup, String(existing._id), existing.amountPaise, session);
          return { handover: existing, instructionMayHaveBeenIssued: !!existing.instructionIssuedAt, recovered: true };
        }
        const reservation = await this.pickupReservations.findById(existing.reservationId).session(session).exec();
        if (!reservation || !['ACTIVE', 'HANDOVER_PENDING', 'DISPUTED'].includes(reservation.status)
          || reservation.amountPaise !== existing.amountPaise || reservation.summaryHash !== existing.summaryHash) {
          existing.status = 'RECONCILIATION_REQUIRED'; await existing.save({ session });
          await this.audit(actor, 'PICKUP_CASH_HANDOVER_RECONCILIATION_REQUIRED', String(existing._id), String(existing.divisionId),
            existing.amountPaise, session, { pickupId: String(pickup._id), reason: 'Original cash reservation is unavailable or inconsistent.' }, 'CashHandover');
          await this.writeCashOutbox('physical-cash.handover-reconciliation-required', pickup, String(existing._id), existing.amountPaise, session);
          return { handover: existing, instructionMayHaveBeenIssued: !!existing.instructionIssuedAt, recovered: true };
        }
        if (existing.status === 'AUTHORIZED' && existing.instructionIssuedAt) {
          existing.status = 'OUTCOME_UNCERTAIN'; await existing.save({ session });
          await this.audit(actor, 'PICKUP_CASH_HANDOVER_OUTCOME_UNCERTAIN', String(existing._id), snapshot.locationId,
            existing.amountPaise, session, { pickupId: String(pickup._id), reason: 'An issued instruction was recovered without a recorded employee handover response.' }, 'CashHandover');
          await this.writeCashOutbox('physical-cash.handover-outcome-uncertain', pickup, String(existing._id), existing.amountPaise, session);
        }
        return { handover: existing, instructionMayHaveBeenIssued: !!existing.instructionIssuedAt, recovered: true };
      }
      if (!this.isCustodyEnabled()) throw new ServiceUnavailableException('Physical cash custody is disabled; no new handover may be issued.');
      const snapshot = { ...(await this.pickupCashSnapshot(pickup, session)), pickupId: String(pickup._id) };
      await this.lock(snapshot.locationId, session); await this.lockCompany(session); await this.lockCustomer(snapshot.customerId, session);
      await this.lockEmployeeGate(String(snapshot.employee._id), session);
      // Resolve every source account before any physical instruction is displayed.
      await this.posting.accountId('PICKUP_ACQUISITION_EXPENSE', snapshot.locationId, session);
      await this.posting.accountId('PICKUP_PAYABLES', snapshot.locationId, session);
      await this.posting.accountId(process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE!, snapshot.locationId, session);
      const reservationResult = await this.reservePickupCash(pickup, actor, session);
      if (!reservationResult.eligible || !reservationResult.reservationId) {
        throw new ConflictException({ message: 'Cash cannot be authorized for this pickup. The customer obligation remains pending.',
          code: reservationResult.shortfallPaise ? 'INSUFFICIENT_EMPLOYEE_CASH' : 'CASH_RESERVATION_UNAVAILABLE',
          requiredAmountPaise: reservationResult.requiredAmountPaise ?? snapshot.amountPaise,
          availableAmountPaise: reservationResult.availableAmountPaise ?? 0,
          shortfallPaise: reservationResult.shortfallPaise ?? snapshot.amountPaise });
      }
      const reservation = await this.pickupReservations.findById(reservationResult.reservationId).session(session).exec();
      if (!reservation || reservation.status !== 'ACTIVE' || reservation.amountPaise !== snapshot.amountPaise) throw new ConflictException('Exact active pickup cash reservation is unavailable.');
      const idempotencyKey = `pickup-cash-handover:${String(pickup._id)}:${snapshot.assignmentRevision}:${snapshot.summaryVersion}:${snapshot.summaryHash}`;
      const [row] = await this.handovers.create([{
        idempotencyKey, pickupId: String(pickup._id), employeeProfileId: String(profile._id), customerId: snapshot.customerId,
        divisionId: snapshot.locationId, reservationId: String(reservation._id), summaryHash: snapshot.summaryHash,
        summaryVersion: snapshot.summaryVersion, amountPaise: snapshot.amountPaise, assignmentRevision: snapshot.assignmentRevision,
        policyRevision: reservation.policyRevision, paymentMethod: 'CASH', status: 'INTENDED',
      }], { session, ordered: true });
      await this.audit(actor, 'PICKUP_CASH_HANDOVER_INTENDED', String(row!._id), snapshot.locationId, snapshot.amountPaise, session,
        { pickupId: String(pickup._id), reservationId: String(reservation._id), assignmentRevision: snapshot.assignmentRevision,
          summaryVersion: snapshot.summaryVersion }, 'CashHandover');
      row!.status = 'AUTHORIZED'; row!.instructionIssuedAt = new Date(); await row!.save({ session });
      await this.audit(actor, 'PICKUP_CASH_HANDOVER_AUTHORIZED', String(row!._id), snapshot.locationId, snapshot.amountPaise, session,
        { instructionIssuedAt: row!.instructionIssuedAt, reservationId: String(reservation._id) }, 'CashHandover');
      await this.writeCashOutbox('physical-cash.handover-authorized', pickup, String(row!._id), snapshot.amountPaise, session);
      return { handover: row, instructionMayHaveBeenIssued: true, recovered: false };
    });
  }

  async confirmPickupCashHandover(actor: Actor, pickupId: string, handoverId: string, receivedPaise: number) {
    if (!paise(receivedPaise)) throw new BadRequestException('Reported cash must be a positive integer-paise amount.');
    // Existing issued physical exposure remains recoverable even if new P7 operations are disabled.
    return this.transactions.runInTransaction(async (session) => {
      const pickup = await this.pickups.findById(pickupId).session(session).exec();
      if (!pickup) throw new ConflictException('Pickup was not found.');
      const profile = await this.employee(actor.userId, session);
      if (String(pickup.assignment?.employeeProfileId || '') !== String(profile._id)) throw new ForbiddenException('Only the currently assigned employee may confirm handover.');
      const row = await this.handovers.findOne({ _id: handoverId, pickupId: String(pickup._id), employeeProfileId: String(profile._id) }).session(session).exec();
      if (!row) throw new ForbiddenException('Cash handover does not belong to this assigned pickup.');
      const snapshot = { ...(await this.pickupCashSnapshot(pickup, session)), pickupId: String(pickup._id) };
      if (row.summaryHash !== snapshot.summaryHash || row.summaryVersion !== snapshot.summaryVersion
        || row.assignmentRevision !== snapshot.assignmentRevision || row.amountPaise !== snapshot.amountPaise
        || String(row.customerId) !== snapshot.customerId || String(row.divisionId) !== snapshot.locationId) {
        row.status = 'RECONCILIATION_REQUIRED'; await row.save({ session });
        await this.audit(actor, 'PICKUP_CASH_HANDOVER_RECONCILIATION_REQUIRED', String(row._id), String(row.divisionId),
          row.amountPaise, session, { pickupId: String(pickup._id), reason: 'Authoritative pickup summary or assignment changed after cash instruction.' }, 'CashHandover');
        await this.writeCashOutbox('physical-cash.handover-reconciliation-required', pickup, String(row._id), row.amountPaise, session);
        return row;
      }
      if (row.status === 'ACKNOWLEDGMENT_PENDING' && row.employeeReportedAmountPaise === receivedPaise) return row;
      if (row.status !== 'AUTHORIZED' && row.status !== 'OUTCOME_UNCERTAIN') throw new ConflictException('Cash handover is not awaiting employee confirmation.');
      await this.lock(String(row.divisionId), session); await this.lockCompany(session); await this.lockCustomer(String(row.customerId), session);
      await this.lockEmployeeGate(String(profile._id), session);
      const reservation = await this.pickupReservations.findById(row.reservationId).session(session).exec();
      if (!reservation || reservation.status !== 'ACTIVE' || reservation.amountPaise !== row.amountPaise) throw new ConflictException('Cash reservation no longer matches this handover.');
      row.employeeActorId = actor.userId; row.handedOverAt = new Date(); row.employeeReportedAmountPaise = receivedPaise;
      if (receivedPaise !== row.amountPaise) {
        row.status = 'DISPUTED'; reservation.status = 'DISPUTED'; reservation.active = true; await reservation.save({ session }); await row.save({ session });
        await this.audit(actor, 'PICKUP_CASH_HANDOVER_DISPUTED', String(row._id), String(row.divisionId), row.amountPaise, session,
          { pickupId: String(pickup._id), claimedAmountPaise: receivedPaise }, 'CashHandover');
        await this.writeCashOutbox('physical-cash.handover-disputed', pickup, String(row._id), row.amountPaise, session);
        return row;
      }
      row.status = 'ACKNOWLEDGMENT_PENDING'; reservation.status = 'HANDOVER_PENDING'; reservation.active = true; await reservation.save({ session }); await row.save({ session });
      await this.audit(actor, 'PICKUP_CASH_EMPLOYEE_REPORTED_HANDOVER', String(row._id), String(row.divisionId), row.amountPaise, session,
        { pickupId: String(pickup._id), customerAcknowledgmentPending: true }, 'CashHandover');
      await this.writeCashOutbox('physical-cash.customer-acknowledgment-pending', pickup, String(row._id), row.amountPaise, session);
      return row;
    });
  }

  async getPickupCashHandover(actor: Actor, pickupId: string) {
    const pickup = await this.pickups.findById(pickupId).lean().exec();
    if (!pickup) throw new ConflictException('Pickup was not found.');
    const profile = await this.employee(actor.userId);
    if (String(pickup.assignment?.employeeProfileId || '') !== String(profile._id)) throw new ForbiddenException('Pickup is not assigned to this employee.');
    const row = await this.handovers.findOne({ pickupId: String(pickup._id), employeeProfileId: String(profile._id) }).lean().exec();
    const reservation = row ? await this.pickupReservations.findById(row.reservationId).select('status amountPaise policyRevision summaryVersion assignmentRevision').lean().exec() : null;
    return { pickupId: String(pickup._id), handover: row ? { id: String(row._id), status: row.status,
      amountPaise: row.amountPaise, instructionMayHaveBeenIssued: !!row.instructionIssuedAt,
      handedOverAt: row.handedOverAt || null, customerAcknowledgedAt: row.customerAcknowledgedAt || null } : null,
      reservation: reservation ? { status: reservation.status, amountPaise: reservation.amountPaise,
        policyRevision: reservation.policyRevision, summaryVersion: reservation.summaryVersion,
        assignmentRevision: reservation.assignmentRevision } : null };
  }

  async listPickupCashHandovers(actor: Actor, divisionId: string) {
    this.assertCashAdmin(actor);
    if (!/^[a-f\d]{24}$/i.test(divisionId)) throw new BadRequestException('Select a valid Service Location.');
    return this.transactions.runInTransaction(async (session) => {
      await this.assertAdminLocation(actor, divisionId, session);
      const rows = await this.handovers.find({ divisionId, status: { $in: ['AUTHORIZED', 'OUTCOME_UNCERTAIN', 'HANDED_OVER', 'ACKNOWLEDGMENT_PENDING', 'DISPUTED', 'RECONCILIATION_REQUIRED'] } })
        .sort({ createdAt: 1 }).limit(200).session(session).lean().exec();
      return rows.map((row) => ({ id: String(row._id), pickupId: String(row.pickupId), employeeProfileId: String(row.employeeProfileId),
        customerId: String(row.customerId), divisionId: String(row.divisionId), reservationId: String(row.reservationId),
        amountPaise: row.amountPaise, status: row.status, instructionIssuedAt: row.instructionIssuedAt || null,
        handedOverAt: row.handedOverAt || null, customerAcknowledgedAt: row.customerAcknowledgedAt || null,
        summaryVersion: row.summaryVersion, assignmentRevision: row.assignmentRevision }));
    });
  }

  /** P5 calls this before issuing/reusing CASH_RECEIPT_ACKNOWLEDGMENT. */
  async cashAuthorizationEvidence(pickup: PickupDocument, session: ClientSession) {
    if (this.isCustodyEnabled()) this.enabled();
    else this.requireAccountingMapping(); // existing handovers retain a fail-closed recovery path after the flag is turned off
    this.assertSecureCashAcknowledgmentReady();
    if (pickup.settlementPreference !== 'CASH') throw new ConflictException('Physical cash authorization is only for CASH pickups.');
    const snapshot = { ...(await this.pickupCashSnapshot(pickup, session)), pickupId: String(pickup._id) };
    const handover = await this.handovers.findOne({ pickupId: String(pickup._id) }).session(session).exec();
    const reservation = handover ? await this.pickupReservations.findById(handover.reservationId).session(session).exec() : null;
    if (!handover || !reservation || handover.status !== 'ACKNOWLEDGMENT_PENDING' || reservation.status !== 'HANDOVER_PENDING'
      || !handover.handedOverAt || handover.amountPaise !== snapshot.amountPaise || handover.summaryHash !== snapshot.summaryHash
      || handover.summaryVersion !== snapshot.summaryVersion || handover.assignmentRevision !== snapshot.assignmentRevision
      || reservation.amountPaise !== snapshot.amountPaise || reservation.summaryHash !== snapshot.summaryHash
      || reservation.policyRevision !== handover.policyRevision || String(handover.employeeProfileId) !== String(snapshot.employee._id)
      || String(handover.customerId) !== snapshot.customerId || String(handover.divisionId) !== snapshot.locationId) {
      throw new ConflictException('Employee handover report and active cash reservation do not match the final pickup.');
    }
    if (handover.employeeReportedAmountPaise !== handover.amountPaise) {
      throw new ConflictException('The employee-reported cash amount does not match the authorized handover.');
    }
    return { reservation, handover };
  }

  async confirmCashAcknowledgmentDelivery(handoverId: string, challengeId: string) {
    return this.transactions.runInTransaction(async (session) => {
      const row = await this.handovers.findById(handoverId).session(session).exec();
      if (!row || row.status !== 'ACKNOWLEDGMENT_PENDING') throw new ConflictException('The original cash handover is no longer awaiting customer acknowledgment.');
      if (row.deliveryConfirmedAt && row.otpChallengeId === challengeId) return row;
      row.deliveryConfirmedAt = new Date(); row.otpChallengeId = challengeId; await row.save({ session });
      const pickup = await this.pickups.findById(row.pickupId).session(session).exec();
      if (pickup) await this.audit({ userId: String(row.customerId), staffRole: 'CUSTOMER' }, 'PICKUP_CASH_ACKNOWLEDGMENT_DELIVERY_CONFIRMED', String(row._id), String(row.divisionId), row.amountPaise, session,
        { pickupId: String(row.pickupId), challengeId }, 'CashHandover');
      if (pickup) await this.writeCashOutbox('physical-cash.customer-acknowledgment-delivery-confirmed', pickup, String(row._id), row.amountPaise, session);
      return row;
    });
  }

  async assertCashAcknowledgmentReady(pickup: PickupDocument, reservationId: string | null | undefined, handoverId: string | null | undefined,
    session: ClientSession, challengeId?: string) {
    const evidence = await this.cashAuthorizationEvidence(pickup, session);
    if (!reservationId || !handoverId || String(evidence.reservation._id) !== reservationId || String(evidence.handover._id) !== handoverId
      || !evidence.handover.deliveryConfirmedAt || !challengeId || evidence.handover.otpChallengeId !== challengeId) {
      throw new ConflictException('Secure customer OTP delivery confirmation is required for the original handover and challenge.');
    }
    return evidence;
  }

  /** One-session completion effect called only after the P5 customer OTP is consumed. */
  async commitPickupCashSettlement(pickup: PickupDocument, settlement: SettlementDocument, authorization: {
    cashReservationId?: string | null; cashHandoverId?: string | null; amountPaise: number; summaryHash: string;
    employeeProfileId: string; customerId: string; divisionId: string; otpChallengeId?: string;
  }, actor: Actor, session: ClientSession) {
    if (this.isCustodyEnabled()) this.enabled();
    else this.requireAccountingMapping();
    if (settlement.type !== SettlementType.CASH || settlement.amount !== authorization.amountPaise
      || settlement.payoutStatus === PayoutStatus.CONFIRMED || String(settlement.pickupId) !== String(pickup._id)
      || String(pickup.customerId) !== authorization.customerId || String(pickup.assignment?.employeeProfileId || '') !== authorization.employeeProfileId
      || pickup.confirmation?.summaryHash !== authorization.summaryHash) throw new ConflictException('Cash settlement does not match the committed P5 pickup authorization.');
    const evidence = await this.assertCashAcknowledgmentReady(pickup, authorization.cashReservationId, authorization.cashHandoverId, session, authorization.otpChallengeId);
    const { handover, reservation } = evidence;
    await this.lock(String(handover.divisionId), session); await this.lockCompany(session); await this.lockCustomer(String(handover.customerId), session);
    await this.lockEmployeeGate(String(handover.employeeProfileId), session);
    const employeeCashCode = process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE;
    if (!employeeCashCode) throw new ServiceUnavailableException('Approved employee cash ledger mapping is unavailable.');
    const payable = await this.posting.accountId('PICKUP_PAYABLES', String(handover.divisionId), session);
    const employeeCash = await this.posting.accountId(employeeCashCode, String(handover.divisionId), session);
    const journal = await this.posting.post({ currency: 'INR', sourceType: 'CASH_HANDOVER', sourceId: String(handover._id),
      postingType: 'PICKUP_CUSTOMER_CASH_DISBURSEMENT', idempotencyKey: `pickup-cash-handover:${String(handover._id)}:settled`,
      divisionId: String(handover.divisionId), actorId: actor.userId, actorRole: actor.staffRole || 'EMPLOYEE',
      lines: [
        { accountId: payable, debitPaise: handover.amountPaise, creditPaise: 0, serviceLocationId: String(handover.divisionId), memo: `Clear customer pickup payable ${pickup.pickupCode}` },
        { accountId: employeeCash, debitPaise: 0, creditPaise: handover.amountPaise, serviceLocationId: String(handover.divisionId), memo: `Reduce employee cash custody for ${pickup.pickupCode}` },
      ] }, session);
    const movementKey = `pickup-cash-handover:${String(handover._id)}:customer-receipt`;
    const [movement] = await this.movements.create([{ idempotencyKey: movementKey, type: 'CUSTOMER_CASH_PAYMENT',
      employeeProfileId: String(handover.employeeProfileId), customerId: String(handover.customerId), divisionId: String(handover.divisionId),
      businessDate: businessDate(), amountPaise: handover.amountPaise, fromCustody: 'EMPLOYEE', toCustody: 'CUSTOMER',
      sourceType: 'CashHandover', sourceId: String(handover._id), pickupId: String(pickup._id), actorId: actor.userId,
      actorRole: actor.staffRole || 'EMPLOYEE', journalId: String(journal._id), occurredAt: new Date() }], { session, ordered: true });
    reservation.status = 'CONSUMED'; reservation.active = false; reservation.consumedAt = new Date(); await reservation.save({ session });
    await this.writeReservationOutbox('physical-cash.pickup-reservation-consumed', pickup, reservation, session,
      { settlementId: String(settlement._id), handoverId: String(handover._id) });
    handover.status = 'ACKNOWLEDGED'; handover.customerAcknowledgedAt = new Date(); handover.settlementId = String(settlement._id);
    handover.journalId = String(journal._id); await handover.save({ session });
    settlement.payoutStatus = PayoutStatus.CONFIRMED; settlement.payoutConfirmedAt = new Date(); settlement.payoutConfirmedById = String(handover.customerId);
    await settlement.save({ session });
    await this.audit(actor, 'PICKUP_CASH_SETTLEMENT_CONFIRMED', String(handover._id), String(handover.divisionId), handover.amountPaise, session,
      { pickupId: String(pickup._id), customerId: String(handover.customerId), settlementId: String(settlement._id),
        journalId: String(journal._id), movementId: String(movement!._id), reservationId: String(reservation._id),
        customerOtpAcknowledged: true }, 'CashHandover');
    await this.writeCashOutbox('physical-cash.pickup-settlement-confirmed', pickup, String(handover._id), handover.amountPaise, session);
    return { settlement, journalId: String(journal._id), movementId: String(movement!._id), reservationId: String(reservation._id) };
  }

  async releasePickupCashOnCancellation(pickup: PickupDocument, actor: Actor, session: ClientSession) {
    const reservation = await this.pickupReservations.findOne({ pickupId: String(pickup._id), status: { $in: ['ACTIVE', 'PENDING_ESTIMATE', 'HANDOVER_PENDING', 'DISPUTED'] } }).session(session).exec();
    if (!reservation) return;
    const handover = await this.handovers.findOne({ pickupId: String(pickup._id) }).session(session).exec();
    if (handover && (handover.instructionIssuedAt || ['AUTHORIZED', 'OUTCOME_UNCERTAIN', 'HANDED_OVER', 'ACKNOWLEDGMENT_PENDING', 'DISPUTED', 'RECONCILIATION_REQUIRED', 'ACKNOWLEDGED'].includes(handover.status))) {
      throw new ConflictException('An issued or uncertain physical cash handover must be reconciled before cancelling this pickup.');
    }
    if (reservation.status !== 'ACTIVE' && reservation.status !== 'PENDING_ESTIMATE') throw new ConflictException('A disputed or handed-over cash reservation requires reconciliation before pickup cancellation.');
    reservation.status = 'RELEASED'; reservation.releasedAt = new Date(); reservation.releaseReason = 'Pickup cancelled before physical handover.';
    reservation.active = false;
    await reservation.save({ session });
    await this.audit(actor, 'PICKUP_CASH_RESERVATION_RELEASED', String(reservation._id), String(reservation.divisionId), reservation.amountPaise, session,
      { pickupId: String(pickup._id), reason: reservation.releaseReason }, 'PickupCashReservation');
    await this.writeReservationOutbox('physical-cash.pickup-reservation-released', pickup, reservation, session,
      { reason: reservation.releaseReason });
  }

  async assertEmployeeNoUnresolvedPickupCash(employeeProfileId: string, session: ClientSession) {
    const unresolved = await this.handovers.findOne({ employeeProfileId,
      status: { $in: ['AUTHORIZED', 'OUTCOME_UNCERTAIN', 'HANDED_OVER', 'ACKNOWLEDGMENT_PENDING', 'DISPUTED', 'RECONCILIATION_REQUIRED'] } })
      .session(session).select('_id pickupId status amountPaise').lean().exec();
    if (unresolved) throw new ConflictException('A previous physical cash handover is unresolved. Do not begin another pickup journey until it is acknowledged or reviewed.');
    if (this.cashReconciliation) {
      const employee = await this.employees.findById(employeeProfileId).session(session).exec();
      if (employee?.divisionId) {
        const reasons = await this.cashReconciliation.employeeRestrictionReasons(employeeProfileId, String(employee.divisionId), session);
        if (reasons.journey.length) throw new ConflictException({ message: 'Cash reconciliation review is required before another pickup journey.',
          reasonCodes: reasons.journey });
      }
    }
  }
}
