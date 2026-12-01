import { BadRequestException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import { Model, type ClientSession } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { AuditLog, type AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { EmployeeProfile, EmployeeStatus, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { Division, type DivisionDocument } from '../routing/schemas/division.schema.js';
import { PhysicalCashMovement, type PhysicalCashMovementDocument, PickupCashReservation, type PickupCashReservationDocument,
  CashIssuanceRequest, type CashIssuanceRequestDocument, CashReturn, type CashReturnDocument,
  CashHandover, type CashHandoverDocument, PhysicalCashControl, type PhysicalCashControlDocument } from './schemas/physical-cash.schema.js';
import { PhysicalCashPolicy, type PhysicalCashPolicyDocument } from './schemas/physical-cash.schema.js';
import { CashReconciliation, type CashReconciliationDocument, type CashReconciliationStatus } from './schemas/cash-reconciliation.schema.js';
import { CashCorrection, type CashCorrectionDocument, CashDiscrepancyPolicy, type CashDiscrepancyPolicyDocument,
  type CashDiscrepancyTreatment, type DiscrepancyKind, DISCREPANCY_KINDS } from './schemas/cash-discrepancy-policy.schema.js';
import { FinancialPostingService } from './financial-posting.service.js';

type Actor = { userId: string; staffRole?: string };
type Scope = { custody: 'EMPLOYEE' | 'COMPANY'; divisionId: string; employeeProfileId?: string | null; businessDate: string };
const id = (value: unknown) => String(value ?? '');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00+05:30`))
  && new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
    .format(new Date(`${value}T00:00:00+05:30`)) === value;
const validPaise = (value: number) => Number.isSafeInteger(value) && value >= 0;

@Injectable()
export class CashReconciliationService {
  constructor(
    @InjectModel(CashReconciliation.name) private readonly counts: Model<CashReconciliationDocument>,
    @InjectModel(CashDiscrepancyPolicy.name) private readonly discrepancyPolicies: Model<CashDiscrepancyPolicyDocument>,
    @InjectModel(CashCorrection.name) private readonly corrections: Model<CashCorrectionDocument>,
    @InjectModel(PhysicalCashMovement.name) private readonly movements: Model<PhysicalCashMovementDocument>,
    @InjectModel(PickupCashReservation.name) private readonly reservations: Model<PickupCashReservationDocument>,
    @InjectModel(CashIssuanceRequest.name) private readonly issuances: Model<CashIssuanceRequestDocument>,
    @InjectModel(CashReturn.name) private readonly returns: Model<CashReturnDocument>,
    @InjectModel(CashHandover.name) private readonly handovers: Model<CashHandoverDocument>,
    @InjectModel(PhysicalCashPolicy.name) private readonly policies: Model<PhysicalCashPolicyDocument>,
    @InjectModel(PhysicalCashControl.name) private readonly controls: Model<PhysicalCashControlDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employees: Model<EmployeeProfileDocument>,
    @InjectModel(AdminCredential.name) private readonly admins: Model<AdminCredentialDocument>,
    @InjectModel(Division.name) private readonly divisions: Model<DivisionDocument>,
    @InjectModel(AuditLog.name) private readonly audits: Model<AuditLogDocument>,
    private readonly transactions: TransactionRunner,
    private readonly posting: FinancialPostingService,
    private readonly outbox: OutboxService,
  ) {}

  private scopeKey(scope: Scope) { return `${scope.custody}:${scope.divisionId}:${scope.employeeProfileId || 'COMPANY'}:${scope.businessDate}`; }
  private requireNewCountsEnabled() {
    if (process.env.ENABLE_PHYSICAL_CASH_CUSTODY !== 'true' || process.env.ENABLE_CASH_RECONCILIATION !== 'true') {
      throw new ServiceUnavailableException('New cash reconciliation counts are not enabled. Existing statements and review remain available.');
    }
  }
  private async assertLocation(actor: Actor, divisionId: string, session: ClientSession) {
    if (!['ACCOUNTANT', 'SUPER_ADMIN'].includes(actor.staffRole || '')) throw new ForbiddenException('Finance review permission is required.');
    const location = await this.divisions.findById(divisionId).session(session).lean().exec();
    if (!location?.isActive) throw new ForbiddenException('Service Location is not operational.');
    if (actor.staffRole === 'SUPER_ADMIN') return;
    const credential = await this.admins.findOne({ userId: actor.userId }).session(session).lean().exec();
    if (!credential?.divisionId) throw new ForbiddenException('Accountant Service Location is not assigned.');
    const assigned = await this.divisions.findById(credential.divisionId).session(session).lean().exec();
    if (id(assigned?.operationalOwnerDivisionId || assigned?._id) !== id(location.operationalOwnerDivisionId || location._id)) {
      throw new ForbiddenException('Cash reconciliation is outside the assigned Service Location.');
    }
  }
  private async ownScope(actor: Actor, date: string, session: ClientSession): Promise<Scope> {
    const employee = await this.employees.findOne({ userId: actor.userId, status: EmployeeStatus.APPROVED }).session(session).exec();
    if (!employee?.divisionId) throw new ForbiddenException('Approved employee Service Location is required.');
    const division = await this.divisions.findById(employee.divisionId).session(session).lean().exec();
    const divisionId = id(division?.operationalOwnerDivisionId || division?._id);
    if (!divisionId) throw new ForbiddenException('Employee Service Location is unavailable.');
    return { custody: 'EMPLOYEE', divisionId, employeeProfileId: id(employee._id), businessDate: date };
  }
  private async lock(scope: Scope, session: ClientSession) {
    const location = await this.controls.findOneAndUpdate({ scopeKey: `LOCATION:${scope.divisionId}` },
      { $inc: { lockVersion: 1 } }, { session, new: true, upsert: true, setDefaultsOnInsert: true });
    if (!location) throw new ConflictException('Location cash write fence is unavailable.');
    if (scope.custody === 'COMPANY') {
      const company = await this.controls.findOneAndUpdate({ scopeKey: 'COMPANY' }, { $inc: { lockVersion: 1 } },
        { session, new: true, upsert: true, setDefaultsOnInsert: true });
      if (!company) throw new ConflictException('Company cash write fence is unavailable.');
    } else {
      const employee = await this.employees.updateOne({ _id: scope.employeeProfileId },
        { $inc: { operationalGateVersion: 1 } }, { session });
      if (employee.matchedCount !== 1) throw new ConflictException('Employee cash write fence is unavailable.');
    }
  }
  private async audit(actor: Actor, action: string, row: CashReconciliationDocument, session: ClientSession) {
    await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'EMPLOYEE', action,
      resource: 'CashReconciliation', resourceId: id(row._id), metadata: { scopeKey: row.scopeKey, divisionId: row.divisionId,
        businessDate: row.businessDate, revision: row.revision, statementHash: row.statementHash,
        expectedPaise: row.expectedPaise, countedPaise: row.countedPaise, differencePaise: row.differencePaise,
        status: row.status, reviewedBy: row.reviewedBy || null, reviewedAt: row.reviewedAt || null,
        reviewReason: row.reviewReason || null, closedAt: row.closedAt || null } }], { session, ordered: true });
    await this.outbox.createEvent('physical-cash.reconciliation-changed', { reconciliationId: id(row._id),
      divisionId: id(row.divisionId), employeeProfileId: row.employeeProfileId ? id(row.employeeProfileId) : null,
      businessDate: row.businessDate, status: row.status, revision: row.revision }, session);
  }
  private async restrictionSnapshot(scope: Scope, session: ClientSession) {
    return scope.employeeProfileId
      ? this.employeeRestrictionReasons(scope.employeeProfileId, scope.divisionId, session) : null;
  }
  private async auditRestrictionDelta(actor: Actor, scope: Scope, sourceId: string,
    before: { cashSpending: string[]; journey: string[] } | null,
    after: { cashSpending: string[]; journey: string[] } | null, session: ClientSession) {
    if (!before || !after) return;
    const removed = [...before.cashSpending, ...before.journey].filter(reason =>
      ![...after.cashSpending, ...after.journey].includes(reason));
    const added = [...after.cashSpending, ...after.journey].filter(reason =>
      ![...before.cashSpending, ...before.journey].includes(reason));
    if (!removed.length && !added.length) return;
    const policy = await this.policies.findOne({ divisionId: scope.divisionId, active: true,
      effectiveAt: { $lte: new Date() } }).sort({ revision: -1 }).session(session).lean().exec();
    for (const [action, reasons] of [
      ['CASH_RESTRICTION_APPLIED', added], ['CASH_RESTRICTION_RESOLVED', removed],
    ] as const) {
      if (!reasons.length) continue;
      await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'EMPLOYEE',
        action, resource: 'EmployeeProfile', resourceId: scope.employeeProfileId,
        metadata: { divisionId: scope.divisionId, businessDate: scope.businessDate,
          sourceReconciliationId: sourceId, policyRevision: policy?.revision || null, reasons,
          before, after, recordedAt: new Date() } }], { session, ordered: true });
      await this.outbox.createEvent('physical-cash.restriction-changed', { employeeProfileId: scope.employeeProfileId,
        divisionId: scope.divisionId, sourceReconciliationId: sourceId, action, reasons }, session);
    }
  }

  /** Recomputes a day from immutable movements. Opening is the sum before midnight, including skipped dates. */
  private async statement(scope: Scope, session: ClientSession) {
    if (!validDate(scope.businessDate) || scope.businessDate > today()) throw new BadRequestException('Select a valid current or past business date.');
    const start = new Date(`${scope.businessDate}T00:00:00+05:30`);
    const end = new Date(start.getTime() + 86_400_000);
    const movementFilter = { divisionId: scope.divisionId, ...(scope.employeeProfileId ? { employeeProfileId: scope.employeeProfileId } : {}) };
    const rows = await this.movements.find(movementFilter).session(session).lean().exec();
    const currentRows = rows.filter(row => new Date(row.occurredAt).getTime() < end.getTime()
      && (row.fromCustody === scope.custody || row.toCustody === scope.custody));
    const signed = (row: PhysicalCashMovementDocument | typeof rows[number]) =>
      (row.toCustody === scope.custody ? row.amountPaise : 0) - (row.fromCustody === scope.custody ? row.amountPaise : 0);
    const openingPaise = currentRows.filter(row => new Date(row.occurredAt).getTime() < start.getTime()).reduce((sum, row) => sum + signed(row), 0);
    const dayRows = currentRows.filter(row => new Date(row.occurredAt).getTime() >= start.getTime());
    const changePaise = dayRows.reduce((sum, row) => sum + signed(row), 0);
    const expectedPaise = openingPaise + changePaise;
    if (!Number.isSafeInteger(expectedPaise) || expectedPaise < 0 || !Number.isSafeInteger(openingPaise)) {
      throw new ConflictException('Physical cash movement totals cannot be reconciled.');
    }
    const reservationRows = scope.employeeProfileId ? await this.reservations.find({ divisionId: scope.divisionId,
      employeeProfileId: scope.employeeProfileId, status: { $in: ['ACTIVE', 'HANDOVER_PENDING', 'DISPUTED'] } }).session(session).lean().exec() : [];
    const issuanceRows = await this.issuances.find({ divisionId: scope.divisionId,
      ...(scope.employeeProfileId ? { employeeProfileId: scope.employeeProfileId } : {}), status: { $in: ['APPROVED', 'ISSUED_PENDING_ACK', 'DISPUTED'] } }).session(session).lean().exec();
    const returnRows = await this.returns.find({ divisionId: scope.divisionId,
      ...(scope.employeeProfileId ? { employeeProfileId: scope.employeeProfileId } : {}), status: { $in: ['REQUESTED', 'APPROVED', 'HANDOVER_PENDING', 'DISPUTED'] } }).session(session).lean().exec();
    const handoverRows = scope.employeeProfileId ? await this.handovers.find({ divisionId: scope.divisionId,
      employeeProfileId: scope.employeeProfileId, status: { $in: ['AUTHORIZED', 'OUTCOME_UNCERTAIN', 'HANDED_OVER', 'ACKNOWLEDGMENT_PENDING', 'DISPUTED', 'RECONCILIATION_REQUIRED'] } }).session(session).lean().exec() : [];
    const blockers: string[] = [];
    if (currentRows.length === 0) blockers.push('CUSTODY_PROVENANCE_UNAVAILABLE');
    if (issuanceRows.length) blockers.push('UNRESOLVED_ISSUANCE');
    if (returnRows.length) blockers.push('UNRESOLVED_RETURN');
    if (handoverRows.length) blockers.push('UNRESOLVED_CUSTOMER_HANDOVER');
    const reservedPaise = reservationRows.reduce((sum, row) => sum + row.amountPaise, 0);
    const pendingIssuancePaise = scope.custody === 'COMPANY'
      ? issuanceRows.filter(row => row.status === 'APPROVED').reduce((sum, row) => sum + (row.approvedPaise || 0), 0) : 0;
    const heldReturnPaise = scope.custody === 'EMPLOYEE'
      ? returnRows.filter(row => ['REQUESTED', 'APPROVED'].includes(row.status)).reduce((sum, row) => sum + row.amountPaise, 0) : 0;
    const availablePaise = Math.max(0, expectedPaise - reservedPaise - heldReturnPaise - pendingIssuancePaise);
    const fingerprint = createHash('sha256').update(JSON.stringify({ scope,
      movements: currentRows.map(row => [id(row._id), row.amountPaise, row.fromCustody, row.toCustody, row.occurredAt]).sort(),
      reservations: reservationRows.map(row => [id(row._id), row.status, row.amountPaise]).sort(),
      issuances: issuanceRows.map(row => [id(row._id), row.status]).sort(),
      returns: returnRows.map(row => [id(row._id), row.status]).sort(),
      handovers: handoverRows.map(row => [id(row._id), row.status]).sort(),
    })).digest('hex');
    return { ...scope, scopeKey: this.scopeKey(scope), openingPaise, changePaise, expectedPaise,
      expectedPhysicalPaise: handoverRows.length ? null : expectedPaise,
      availablePaise, reservedPaise, pendingIssuancePaise, pendingReturnPaise: heldReturnPaise,
      pendingIssuanceCount: issuanceRows.length, pendingReturnCount: returnRows.length,
      unresolvedHandoverCount: handoverRows.length, blockerCodes: blockers, statementHash: fingerprint,
      movementIds: currentRows.map(row => id(row._id)),
      journalIds: [...new Set(currentRows.flatMap(row => row.journalId ? [id(row.journalId)] : []))],
      totals: { issuancePaise: dayRows.filter(row => ['ISSUANCE', 'TOP_UP'].includes(row.type) && row.toCustody === scope.custody).reduce((sum, row) => sum + row.amountPaise, 0),
        issuedPaise: dayRows.filter(row => ['ISSUANCE', 'TOP_UP'].includes(row.type) && row.fromCustody === scope.custody).reduce((sum, row) => sum + row.amountPaise, 0),
        customerPaymentPaise: dayRows.filter(row => row.type === 'CUSTOMER_CASH_PAYMENT' && row.fromCustody === scope.custody).reduce((sum, row) => sum + row.amountPaise, 0),
        returnedPaise: dayRows.filter(row => row.type === 'CASH_RETURN' && row.fromCustody === scope.custody).reduce((sum, row) => sum + row.amountPaise, 0),
        returnReceivedPaise: dayRows.filter(row => row.type === 'CASH_RETURN' && row.toCustody === scope.custody).reduce((sum, row) => sum + row.amountPaise, 0),
        cashReceiptPaise: dayRows.filter(row => row.type === 'CASH_RECEIPT' && row.toCustody === scope.custody).reduce((sum, row) => sum + row.amountPaise, 0),
        adjustmentPaise: dayRows.filter(row => row.type === 'APPROVED_ADJUSTMENT').reduce((sum, row) => sum + signed(row), 0) } };
  }

  async ownStatement(actor: Actor, date = today()) {
    return this.transactions.runInTransaction(async session => this.statement(await this.ownScope(actor, date, session), session));
  }
  /** Reasons are computed from source records. Only an explicitly configured policy can restrict work. */
  async employeeRestrictionReasons(employeeProfileId: string, divisionId: string, session: ClientSession) {
    const policy = await this.policies.findOne({ divisionId, active: true, effectiveAt: { $lte: new Date() } })
      .sort({ revision: -1 }).session(session).lean().exec();
    if (!policy?.reconciliationRequired) return { cashSpending: [] as string[], journey: [] as string[] };
    const cashSpending: string[] = [];
    const journey: string[] = [];
    if (policy.restrictCashOnDiscrepancy) {
      const rows = await this.counts.find({ custody: 'EMPLOYEE', employeeProfileId, divisionId })
        .sort({ businessDate: -1, revision: -1 }).session(session).lean().exec();
      const newestByDay = new Map<string, typeof rows[number]>();
      for (const row of [...rows].sort((a, b) => b.businessDate.localeCompare(a.businessDate) || b.revision - a.revision)) {
        if (!newestByDay.has(row.businessDate)) newestByDay.set(row.businessDate, row);
      }
      if ([...newestByDay.values()].some(row => ['SHORTAGE', 'EXCESS', 'STALE', 'INVESTIGATING', 'RECONCILIATION_REQUIRED',
        'RECOUNT_REQUESTED', 'FINANCIALLY_CORRECTED', 'APPROVED'].includes(row.status)
        && (policy.maxUnresolvedDiscrepancyPaise === null || policy.maxUnresolvedDiscrepancyPaise === undefined
          || Math.abs(row.differencePaise) > policy.maxUnresolvedDiscrepancyPaise))) {
        cashSpending.push('UNRESOLVED_CASH_DISCREPANCY');
      }
    }
    if (policy.restrictJourneyOnOvernight && (policy.overnightCustodyAllowed === false
      || policy.maxOvernightCustodyPaise !== null && policy.maxOvernightCustodyPaise !== undefined)) {
      const current = await this.statement({ custody: 'EMPLOYEE', divisionId,
        employeeProfileId, businessDate: today() }, session);
      if ((policy.overnightCustodyAllowed === false && current.openingPaise > 0)
        || (policy.maxOvernightCustodyPaise !== null && policy.maxOvernightCustodyPaise !== undefined
          && current.openingPaise > policy.maxOvernightCustodyPaise)) {
        journey.push('EXCESSIVE_OVERNIGHT_CUSTODY');
      }
    }
    if (policy.restrictJourneyOnOverdue && policy.countDeadlineHours !== null && policy.countDeadlineHours !== undefined) {
      const priorDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
        .format(new Date(Date.now() - 86_400_000));
      const due = new Date(`${priorDate}T00:00:00+05:30`).getTime() + (24 + policy.countDeadlineHours) * 3_600_000;
      if (Date.now() > due) {
        const latest = await this.counts.findOne({ custody: 'EMPLOYEE', employeeProfileId, divisionId, businessDate: priorDate })
          .sort({ revision: -1 }).session(session).lean().exec();
        if (!latest || latest.status !== 'CLOSED') journey.push('OVERDUE_CASH_RECONCILIATION');
      }
    }
    return { cashSpending, journey };
  }
  async ownRestrictions(actor: Actor) {
    return this.transactions.runInTransaction(async session => {
      const scope = await this.ownScope(actor, today(), session);
      return this.employeeRestrictionReasons(id(scope.employeeProfileId), scope.divisionId, session);
    });
  }
  async locationStatement(actor: Actor, divisionId: string, date = today(), employeeProfileId?: string) {
    return this.transactions.runInTransaction(async session => {
      await this.assertLocation(actor, divisionId, session);
      if (employeeProfileId) {
        const employee = await this.employees.findById(employeeProfileId).session(session).exec();
        const assigned = employee?.divisionId ? await this.divisions.findById(employee.divisionId).session(session).lean().exec() : null;
        if (!assigned || id(assigned.operationalOwnerDivisionId || assigned._id) !== divisionId) {
          throw new ForbiddenException('Employee belongs to another Service Location.');
        }
      }
      return this.statement({ custody: employeeProfileId ? 'EMPLOYEE' : 'COMPANY', divisionId, employeeProfileId, businessDate: date }, session);
    });
  }
  private async submit(actor: Actor, scope: Scope, countedPaise: number, idempotencyKey: string, explanation: string,
    observedStatementHash: string | undefined, session: ClientSession) {
    if (!validPaise(countedPaise) || !idempotencyKey?.trim() || idempotencyKey.length > 120 || explanation?.length > 500
      || (observedStatementHash && !/^[a-f\d]{64}$/.test(observedStatementHash))) {
      throw new BadRequestException('A valid integer paise count and idempotency key are required.');
    }
    await this.lock(scope, session);
    const existing = await this.counts.findOne({ idempotencyKey }).session(session).exec();
    if (existing) {
      if (existing.scopeKey !== this.scopeKey(scope) || existing.countedPaise !== countedPaise) throw new ConflictException('Count idempotency key was used for another count.');
      return existing;
    }
    const statement = await this.statement(scope, session);
    if (observedStatementHash && observedStatementHash !== statement.statementHash) {
      throw new ConflictException('Cash statement changed after it was viewed. Refresh and recount.');
    }
    const previous = await this.counts.findOne({ scopeKey: statement.scopeKey }).sort({ revision: -1 }).session(session).exec();
    if (previous && !['RECOUNT_REQUESTED', 'RECONCILIATION_REQUIRED'].includes(previous.status)) throw new ConflictException('A count already exists. A reviewer must request a recount.');
    const restrictionsBefore = await this.restrictionSnapshot(scope, session);
    const difference = countedPaise - statement.expectedPaise;
    if (!Number.isSafeInteger(difference)) throw new BadRequestException('Cash difference exceeds the safe monetary range.');
    if (difference !== 0 && !explanation?.trim()) throw new BadRequestException('Explain a cash shortage or excess.');
    const status = statement.blockerCodes.length ? 'RECONCILIATION_REQUIRED' : difference < 0 ? 'SHORTAGE' : difference > 0 ? 'EXCESS' : 'MATCHED';
    const [row] = await this.counts.create([{ idempotencyKey, scopeKey: statement.scopeKey, custody: scope.custody,
      divisionId: scope.divisionId, employeeProfileId: scope.employeeProfileId || null, businessDate: scope.businessDate,
      revision: (previous?.revision || 0) + 1, statementHash: statement.statementHash, countedAt: new Date(),
      expectedPaise: statement.expectedPaise, countedPaise, differencePaise: difference,
      employeeExplanation: explanation?.trim() || '', submittedBy: actor.userId, status, blockerCodes: statement.blockerCodes }],
    { session, ordered: true });
    await this.audit(actor, difference < 0 ? 'CASH_SHORTAGE_DETECTED' : difference > 0 ? 'CASH_EXCESS_DETECTED' : 'CASH_COUNT_SUBMITTED', row!, session);
    if (!previous) {
      const earlier = await this.counts.find({ custody: scope.custody, divisionId: scope.divisionId,
        ...(scope.employeeProfileId ? { employeeProfileId: scope.employeeProfileId } : {}),
        businessDate: { $lt: scope.businessDate } }).sort({ businessDate: -1, revision: -1 })
        .session(session).lean().exec();
      const latestByDay = new Map<string, typeof earlier[number]>();
      for (const prior of [...earlier].sort((a, b) => b.businessDate.localeCompare(a.businessDate) || b.revision - a.revision)) {
        if (prior.businessDate < scope.businessDate && !latestByDay.has(prior.businessDate)) latestByDay.set(prior.businessDate, prior);
      }
      const unresolvedPriorCountIds = [...latestByDay.values()]
        .filter(prior => prior.status !== 'CLOSED').map(prior => id(prior._id));
      await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'EMPLOYEE',
        action: 'CASH_CUSTODY_CARRIED_FORWARD', resource: 'CashReconciliation', resourceId: id(row!._id),
        metadata: { divisionId: scope.divisionId, employeeProfileId: scope.employeeProfileId || null,
          businessDate: scope.businessDate, openingPaise: statement.openingPaise,
          reservedPaise: statement.reservedPaise, pendingIssuanceCount: statement.pendingIssuanceCount,
          pendingReturnCount: statement.pendingReturnCount, unresolvedHandoverCount: statement.unresolvedHandoverCount,
          blockerCodes: statement.blockerCodes, statementHash: statement.statementHash,
          unresolvedPriorCountIds,
          movementIds: statement.movementIds, journalIds: statement.journalIds } }], { session, ordered: true });
      await this.outbox.createEvent('physical-cash.custody-carried-forward', { reconciliationId: id(row!._id),
        divisionId: scope.divisionId, businessDate: scope.businessDate }, session);
    }
    await this.auditRestrictionDelta(actor, scope, id(row!._id), restrictionsBefore,
      await this.restrictionSnapshot(scope, session), session);
    return row!;
  }
  async submitOwnCount(actor: Actor, body: { businessDate: string; countedPaise: number; idempotencyKey: string;
    explanation?: string; statementHash?: string }) {
    this.requireNewCountsEnabled();
    return this.transactions.runInTransaction(async session => this.submit(actor,
      await this.ownScope(actor, body.businessDate, session), body.countedPaise, body.idempotencyKey,
      body.explanation || '', body.statementHash, session));
  }
  async submitCompanyCount(actor: Actor, body: { divisionId: string; businessDate: string; countedPaise: number;
    idempotencyKey: string; explanation?: string; statementHash?: string }) {
    this.requireNewCountsEnabled();
    return this.transactions.runInTransaction(async session => {
      await this.assertLocation(actor, body.divisionId, session);
      return this.submit(actor, { custody: 'COMPANY', divisionId: body.divisionId, businessDate: body.businessDate },
        body.countedPaise, body.idempotencyKey, body.explanation || '', body.statementHash, session);
    });
  }
  async ownHistory(actor: Actor, date = today()) {
    return this.transactions.runInTransaction(async session => {
      const scope = await this.ownScope(actor, date, session);
      return this.countHistory(scope, session);
    });
  }
  private async countHistory(scope: Scope, session: ClientSession) {
    const rows = await this.counts.find({ scopeKey: this.scopeKey(scope) }).sort({ revision: -1 }).session(session).lean().exec();
    const statement = await this.statement(scope, session);
    return rows.map(row => ({ ...row, effectiveStatus: row.statementHash === statement.statementHash ? row.status : 'STALE',
      currentStatementHash: statement.statementHash }));
  }
  async locationHistory(actor: Actor, divisionId: string, date = today(), employeeProfileId?: string) {
    return this.transactions.runInTransaction(async session => {
      await this.assertLocation(actor, divisionId, session);
      if (employeeProfileId) {
        const employee = await this.employees.findById(employeeProfileId).session(session).exec();
        const assigned = employee?.divisionId ? await this.divisions.findById(employee.divisionId).session(session).lean().exec() : null;
        if (!assigned || id(assigned.operationalOwnerDivisionId || assigned._id) !== divisionId) {
          throw new ForbiddenException('Employee belongs to another Service Location.');
        }
      }
      const scope: Scope = { custody: employeeProfileId ? 'EMPLOYEE' : 'COMPANY', divisionId, employeeProfileId, businessDate: date };
      return this.countHistory(scope, session);
    });
  }
  private async countAccess(actor: Actor, countId: string, session: ClientSession) {
    const row = await this.counts.findById(countId).session(session).exec();
    if (!row) throw new ConflictException('Cash count was not found.');
    if (actor.staffRole) {
      await this.assertLocation(actor, id(row.divisionId), session);
    } else {
      const own = await this.ownScope(actor, row.businessDate, session);
      if (row.custody !== 'EMPLOYEE' || row.scopeKey !== this.scopeKey(own)) {
        throw new ForbiddenException('Only your own cash count is available.');
      }
    }
    return row;
  }
  async notes(actor: Actor, countId: string) {
    return this.transactions.runInTransaction(async session => {
      await this.countAccess(actor, countId, session);
      return this.audits.find({ resource: 'CashReconciliation', resourceId: countId,
        action: { $in: ['CASH_EMPLOYEE_EXPLANATION', 'CASH_REVIEWER_INVESTIGATION'] } })
        .sort({ createdAt: 1 }).session(session).lean().exec();
    });
  }
  async auditHistory(actor: Actor, countId: string) {
    return this.transactions.runInTransaction(async session => {
      await this.countAccess(actor, countId, session);
      return this.audits.find({ resource: 'CashReconciliation', resourceId: countId,
        action: { $regex: '^CASH_' } }).sort({ createdAt: 1 }).session(session).lean().exec();
    });
  }
  async locationCases(actor: Actor, divisionId: string, filters: {
    businessDate?: string; status?: CashReconciliationStatus; employeeProfileId?: string; page?: number; limit?: number;
  }) {
    const page = filters.page === undefined ? 1 : Number(filters.page);
    const limit = filters.limit === undefined ? 20 : Number(filters.limit);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100
      || (filters.businessDate && !validDate(filters.businessDate))
      || (filters.employeeProfileId && !/^[a-f\d]{24}$/i.test(filters.employeeProfileId))
      || (filters.status && !['SUBMITTED', 'MATCHED', 'SHORTAGE', 'EXCESS', 'STALE', 'INVESTIGATING', 'RECONCILIATION_REQUIRED',
        'RECOUNT_REQUESTED', 'FINANCIALLY_CORRECTED', 'APPROVED', 'CLOSED'].includes(filters.status))) {
      throw new BadRequestException('Invalid cash reconciliation filters.');
    }
    return this.transactions.runInTransaction(async session => {
      await this.assertLocation(actor, divisionId, session);
      const where = { divisionId, ...(filters.businessDate ? { businessDate: filters.businessDate } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.employeeProfileId ? { employeeProfileId: filters.employeeProfileId } : {}) };
      const rows = await this.counts.find(where).sort({ businessDate: -1, revision: -1 })
        .skip((page - 1) * limit).limit(limit).session(session).lean().exec();
      const total = await this.counts.countDocuments(where).session(session).exec();
      const policy = await this.policies.findOne({ divisionId, active: true, effectiveAt: { $lte: new Date() } })
        .sort({ revision: -1 }).session(session).lean().exec();
      return { rows: rows.map(row => ({ ...row, reviewOverdue: policy?.reconciliationRequired === true
        && policy.reviewDeadlineHours !== null && policy.reviewDeadlineHours !== undefined
        && row.status !== 'CLOSED' && Date.now() > new Date(row.countedAt).getTime() + policy.reviewDeadlineHours * 3_600_000 })),
      total, page, limit };
    });
  }
  async approveDiscrepancyPolicy(actor: Actor, input: { divisionId: string; effectiveAt: string;
    approvalReason: string; treatments: Array<Pick<CashDiscrepancyTreatment,
      'kind' | 'debitAccountCode' | 'creditAccountCode' | 'correctionRole'>> }) {
    if (actor.staffRole !== 'SUPER_ADMIN') throw new ForbiddenException('Only Super Admin may approve discrepancy accounting policy.');
    if (!/^[a-f\d]{24}$/i.test(input.divisionId) || !input.approvalReason?.trim()
      || input.approvalReason.trim().length < 3 || input.approvalReason.length > 500
      || Number.isNaN(Date.parse(input.effectiveAt)) || !Array.isArray(input.treatments)
      || input.treatments.length !== DISCREPANCY_KINDS.length) {
      throw new BadRequestException('Complete approved discrepancy accounting policy is required.');
    }
    const kinds = new Set(input.treatments.map(t => t.kind));
    if (kinds.size !== DISCREPANCY_KINDS.length || DISCREPANCY_KINDS.some(kind => !kinds.has(kind))) {
      throw new BadRequestException('A distinct treatment is required for every custody discrepancy type.');
    }
    if (process.env.P7_ACCOUNTING_MAPPING_APPROVED !== 'true'
      || !process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE || !process.env.P7_COMPANY_CASH_ACCOUNT_CODE) {
      throw new ServiceUnavailableException('Approved physical cash account mappings are required.');
    }
    return this.transactions.runInTransaction(async session => {
      await this.assertLocation(actor, input.divisionId, session);
      await this.lock({ custody: 'COMPANY', divisionId: input.divisionId, businessDate: today() }, session);
      for (const treatment of input.treatments) {
        if (!['ACCOUNTANT', 'SUPER_ADMIN'].includes(treatment.correctionRole)
          || !/^[A-Z0-9_:-]{2,64}$/.test(treatment.debitAccountCode)
          || !/^[A-Z0-9_:-]{2,64}$/.test(treatment.creditAccountCode)
          || treatment.debitAccountCode === treatment.creditAccountCode) {
          throw new BadRequestException('Discrepancy account mappings and correction roles must be explicit.');
        }
        const custodyCode = treatment.kind.startsWith('EMPLOYEE')
          ? process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE : process.env.P7_COMPANY_CASH_ACCOUNT_CODE;
        if ((treatment.kind.endsWith('SHORTAGE') && treatment.creditAccountCode !== custodyCode)
          || (treatment.kind.endsWith('EXCESS') && treatment.debitAccountCode !== custodyCode)) {
          throw new BadRequestException('Discrepancy mapping must use the approved custody account in the correct direction.');
        }
        await this.posting.accountId(treatment.debitAccountCode, input.divisionId, session);
        await this.posting.accountId(treatment.creditAccountCode, input.divisionId, session);
      }
      const prior = await this.discrepancyPolicies.findOne({ divisionId: input.divisionId })
        .sort({ version: -1 }).session(session).exec();
      const [policy] = await this.discrepancyPolicies.create([{ divisionId: input.divisionId,
        version: (prior?.version || 0) + 1, effectiveAt: new Date(input.effectiveAt),
        treatments: input.treatments.map(t => ({ ...t, evidenceRequired: true })),
        approvedBy: actor.userId, approvedAt: new Date(), approvalReason: input.approvalReason.trim() }],
      { session, ordered: true });
      await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole,
        action: 'CASH_DISCREPANCY_POLICY_APPROVED', resource: 'CashDiscrepancyPolicy', resourceId: id(policy!._id),
        metadata: { divisionId: input.divisionId, version: policy!.version,
          treatmentKinds: input.treatments.map(t => t.kind), effectiveAt: policy!.effectiveAt } }], { session, ordered: true });
      return policy!;
    });
  }
  async currentDiscrepancyPolicy(actor: Actor, divisionId: string) {
    return this.transactions.runInTransaction(async session => {
      await this.assertLocation(actor, divisionId, session);
      return this.discrepancyPolicies.findOne({ divisionId, effectiveAt: { $lte: new Date() } })
        .sort({ version: -1 }).session(session).lean().exec();
    });
  }
  async correctDiscrepancy(actor: Actor, countId: string, input: {
    idempotencyKey: string; reason: string; evidenceReference: string }) {
    if (!['ACCOUNTANT', 'SUPER_ADMIN'].includes(actor.staffRole || '')) {
      throw new ForbiddenException('Finance correction permission is required.');
    }
    if (!input.idempotencyKey?.trim() || input.idempotencyKey.length > 120
      || !input.reason?.trim() || input.reason.trim().length < 3 || input.reason.length > 500
      || !input.evidenceReference?.trim() || input.evidenceReference.length > 200) {
      throw new BadRequestException('Correction reason, evidence and idempotency key are required.');
    }
    return this.transactions.runInTransaction(async session => {
      const row = await this.counts.findById(countId).session(session).exec();
      if (!row) throw new ConflictException('Cash count was not found.');
      await this.assertLocation(actor, id(row.divisionId), session);
      if ((row.custody === 'EMPLOYEE' && !row.employeeProfileId)
        || (row.custody === 'COMPANY' && row.employeeProfileId)) {
        throw new ConflictException('Cash count custody identity is inconsistent.');
      }
      if (id(row.submittedBy) === actor.userId) throw new ForbiddenException('Own cash count cannot be corrected.');
      const scope: Scope = { custody: row.custody, divisionId: id(row.divisionId),
        ...(row.employeeProfileId ? { employeeProfileId: id(row.employeeProfileId) } : {}), businessDate: row.businessDate };
      await this.lock(scope, session);
      const prior = await this.corrections.findOne({ $or: [{ reconciliationId: countId },
        { idempotencyKey: input.idempotencyKey }] }).session(session).exec();
      if (prior) {
        if (id(prior.reconciliationId) !== countId || prior.idempotencyKey !== input.idempotencyKey
          || id(prior.correctedBy) !== actor.userId || prior.reason !== input.reason.trim()
          || prior.evidenceReference !== input.evidenceReference.trim()) {
          throw new ConflictException('Discrepancy correction already exists with different details.');
        }
        return prior;
      }
      const newest = await this.counts.findOne({ scopeKey: row.scopeKey }).sort({ revision: -1 }).session(session).exec();
      if (id(newest?._id) !== countId || !['INVESTIGATING', 'RECONCILIATION_REQUIRED'].includes(row.status)
        || !row.reviewedBy || id(row.reviewedBy) === actor.userId
        || !Number.isSafeInteger(row.differencePaise) || row.differencePaise === 0) {
        throw new ConflictException('A current, separately reviewed cash discrepancy is required.');
      }
      const current = await this.statement(scope, session);
      if (current.statementHash !== row.statementHash || current.blockerCodes.length || row.blockerCodes.length) {
        throw new ConflictException({ message: 'Cash discrepancy snapshot or transfer exposure changed.',
          blockerCodes: current.blockerCodes });
      }
      const policy = await this.discrepancyPolicies.findOne({ divisionId: scope.divisionId,
        effectiveAt: { $lte: new Date() } }).sort({ version: -1 }).session(session).exec();
      const kind: DiscrepancyKind = `${scope.custody}_${row.differencePaise < 0 ? 'SHORTAGE' : 'EXCESS'}`;
      const treatment = policy?.treatments.find(value => value.kind === kind);
      if (!policy || !policy.approvedBy || !policy.approvedAt || id(policy.approvedBy) === actor.userId
        || !treatment || treatment.correctionRole !== actor.staffRole || !treatment.evidenceRequired) {
        throw new ServiceUnavailableException('An approved, separately authorized discrepancy accounting policy is required.');
      }
      const custodyCode = scope.custody === 'EMPLOYEE'
        ? process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE : process.env.P7_COMPANY_CASH_ACCOUNT_CODE;
      if (process.env.P7_ACCOUNTING_MAPPING_APPROVED !== 'true' || !custodyCode
        || (row.differencePaise < 0 && treatment.creditAccountCode !== custodyCode)
        || (row.differencePaise > 0 && treatment.debitAccountCode !== custodyCode)
        || treatment.debitAccountCode === treatment.creditAccountCode) {
        throw new ServiceUnavailableException('Approved custody account mapping is unavailable.');
      }
      const amountPaise = Math.abs(row.differencePaise);
      const debit = await this.posting.accountId(treatment.debitAccountCode, scope.divisionId, session);
      const credit = await this.posting.accountId(treatment.creditAccountCode, scope.divisionId, session);
      const journal = await this.posting.post({ currency: 'INR', sourceType: 'CashReconciliation', sourceId: countId,
        postingType: 'DISCREPANCY_CORRECTION', idempotencyKey: `cash-reconciliation:${countId}:journal`,
        divisionId: scope.divisionId, actorId: actor.userId, actorRole: actor.staffRole!, lines: [
          { accountId: debit, debitPaise: amountPaise, creditPaise: 0, serviceLocationId: scope.divisionId },
          { accountId: credit, debitPaise: 0, creditPaise: amountPaise, serviceLocationId: scope.divisionId },
        ] }, session);
      const correctionBusinessDate = today();
      const [movement] = await this.movements.create([{ idempotencyKey: `cash-reconciliation:${countId}:movement`,
        type: 'APPROVED_ADJUSTMENT', employeeProfileId: scope.employeeProfileId || null,
        divisionId: scope.divisionId, businessDate: correctionBusinessDate, amountPaise,
        fromCustody: row.differencePaise < 0 ? scope.custody : 'RECONCILIATION_VARIANCE',
        toCustody: row.differencePaise < 0 ? 'RECONCILIATION_VARIANCE' : scope.custody,
        sourceType: 'CashReconciliation', sourceId: countId, actorId: actor.userId,
        actorRole: actor.staffRole, reason: input.reason.trim(), journalId: id(journal._id), occurredAt: new Date() }],
      { session, ordered: true });
      const postCorrectionStatement = await this.statement({ ...scope, businessDate: correctionBusinessDate }, session);
      const [correction] = await this.corrections.create([{ idempotencyKey: input.idempotencyKey,
        reconciliationId: countId, divisionId: scope.divisionId, employeeProfileId: scope.employeeProfileId || null,
        kind, amountPaise, statementHash: row.statementHash, postCorrectionStatementHash: postCorrectionStatement.statementHash,
        correctionBusinessDate, policyId: id(policy._id), policyVersion: policy.version,
        debitAccountCode: treatment.debitAccountCode, creditAccountCode: treatment.creditAccountCode,
        movementId: id(movement!._id), journalId: id(journal._id), correctedBy: actor.userId,
        reason: input.reason.trim(), evidenceReference: input.evidenceReference.trim() }], { session, ordered: true });
      row.status = 'FINANCIALLY_CORRECTED'; await row.save({ session });
      await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole,
        action: 'CASH_DISCREPANCY_CORRECTED', resource: 'CashReconciliation', resourceId: countId,
        metadata: { divisionId: scope.divisionId, kind, amountPaise, policyVersion: policy.version,
          correctionId: id(correction!._id), movementId: id(movement!._id), journalId: id(journal._id),
          correctionBusinessDate, postCorrectionStatementHash: postCorrectionStatement.statementHash,
          evidenceReference: input.evidenceReference.trim(), reason: input.reason.trim() } }], { session, ordered: true });
      await this.outbox.createEvent('physical-cash.discrepancy-corrected', { reconciliationId: countId,
        correctionId: id(correction!._id), divisionId: scope.divisionId, kind }, session);
      return correction!;
    });
  }
  /** Explanations and investigation evidence are append-only audit entries, never edits to the original count. */
  async addNote(actor: Actor, countId: string, kind: 'EMPLOYEE_EXPLANATION' | 'REVIEWER_INVESTIGATION',
    input: { text: string; evidenceReference?: string; idempotencyKey: string }) {
    const text = input.text?.trim();
    const reference = input.evidenceReference?.trim() || null;
    if (!text || text.length < 3 || text.length > 500 || !input.idempotencyKey?.trim()
      || input.idempotencyKey.length > 120 || (reference && reference.length > 200)) {
      throw new BadRequestException('A valid note and idempotency key are required.');
    }
    if ((kind === 'REVIEWER_INVESTIGATION') !== Boolean(actor.staffRole)) {
      throw new ForbiddenException('Cash note permission is required.');
    }
    return this.transactions.runInTransaction(async session => {
      const row = await this.countAccess(actor, countId, session);
      if (row.status === 'CLOSED') throw new ConflictException('Closed cash counts cannot receive new notes.');
      const scope: Scope = { custody: row.custody, divisionId: id(row.divisionId),
        ...(row.employeeProfileId ? { employeeProfileId: id(row.employeeProfileId) } : {}), businessDate: row.businessDate };
      await this.lock(scope, session);
      const existing = await this.audits.findOne({ resource: 'CashReconciliation', resourceId: countId,
        'metadata.idempotencyKey': input.idempotencyKey }).session(session).exec();
      if (existing) {
        if (existing.action !== `CASH_${kind}` || id(existing.actorId) !== actor.userId
          || existing.metadata?.text !== text || existing.metadata?.evidenceReference !== reference) {
          throw new ConflictException('Cash note idempotency key was already used.');
        }
        return existing;
      }
      const [note] = await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'EMPLOYEE',
        action: `CASH_${kind}`, resource: 'CashReconciliation', resourceId: countId,
        metadata: { divisionId: id(row.divisionId), businessDate: row.businessDate, revision: row.revision,
          text, evidenceReference: reference, idempotencyKey: input.idempotencyKey } }], { session, ordered: true });
      await this.outbox.createEvent('physical-cash.reconciliation-note-added', { reconciliationId: countId,
        divisionId: id(row.divisionId), kind }, session);
      return note;
    });
  }
  async review(actor: Actor, countId: string, action: 'RECOUNT' | 'INVESTIGATE' | 'APPROVE' | 'CLOSE' | 'ESCALATE', reason: string) {
    if (!reason?.trim() || reason.trim().length < 3 || reason.length > 500) throw new BadRequestException('A review reason is required.');
    if (!['RECOUNT', 'INVESTIGATE', 'APPROVE', 'CLOSE', 'ESCALATE'].includes(action)) throw new BadRequestException('Unsupported reconciliation action.');
    const outcome = await this.transactions.runInTransaction(async session => {
      const row = await this.counts.findById(countId).session(session).exec();
      if (!row) throw new ConflictException('Cash count was not found.');
      await this.assertLocation(actor, id(row.divisionId), session);
      if (row.submittedBy && id(row.submittedBy) === actor.userId) throw new ForbiddenException('A count cannot be self-approved.');
      const scope: Scope = { custody: row.custody, divisionId: id(row.divisionId),
        ...(row.employeeProfileId ? { employeeProfileId: id(row.employeeProfileId) } : {}), businessDate: row.businessDate };
      await this.lock(scope, session);
      if (row.status === 'CLOSED' && action === 'CLOSE') return { row, stale: false };
      if (row.status === 'STALE' && action !== 'RECOUNT') {
        throw new ConflictException('Stale cash counts require an authorized recount.');
      }
      if (row.status === 'FINANCIALLY_CORRECTED' && action !== 'APPROVE') {
        throw new ConflictException('Financially corrected counts require separate approval before closure.');
      }
      if (row.status === 'APPROVED' && ['RECOUNT', 'INVESTIGATE', 'ESCALATE'].includes(action)) {
        throw new ConflictException('Approved cash counts cannot be reopened through an investigation action.');
      }
      const newest = await this.counts.findOne({ scopeKey: row.scopeKey }).sort({ revision: -1 }).session(session).exec();
      if (id(newest?._id) !== id(row._id)) throw new ConflictException('A newer cash count revision exists.');
      const restrictionsBefore = await this.restrictionSnapshot(scope, session);
      const current = await this.statement(scope, session);
      if (action === 'RECOUNT') {
        if (row.status === 'CLOSED') throw new ConflictException('Closed counts cannot be recounted.');
        row.status = 'RECOUNT_REQUESTED';
      } else if (action === 'INVESTIGATE') {
        if (!['SHORTAGE', 'EXCESS', 'RECONCILIATION_REQUIRED'].includes(row.status)) {
          throw new ConflictException('Only an unresolved count can enter investigation.');
        }
        row.status = 'INVESTIGATING';
      } else if (action === 'ESCALATE') {
        if (row.status === 'CLOSED') throw new ConflictException('Closed counts cannot be escalated.');
        row.status = 'RECONCILIATION_REQUIRED';
      } else {
        const correction = await this.corrections.findOne({ reconciliationId: countId }).session(session).exec();
        if (correction && id(correction.correctedBy) === actor.userId) {
          throw new ForbiddenException('Financial correction must be approved by a separate reviewer.');
        }
        if (!correction && current.statementHash !== row.statementHash) {
          row.status = 'STALE'; row.reviewedBy = actor.userId; row.reviewedAt = new Date();
          row.reviewReason = 'Authoritative cash statement changed after counting.';
          await row.save({ session });
          await this.audit(actor, 'CASH_RECONCILIATION_MARKED_STALE', row, session);
          await this.auditRestrictionDelta(actor, scope, countId, restrictionsBefore,
            await this.restrictionSnapshot(scope, session), session);
          return { row, stale: true };
        }
        const closingStatement = correction
          ? await this.statement({ ...scope, businessDate: correction.correctionBusinessDate }, session) : current;
        if (correction && closingStatement.statementHash !== correction.postCorrectionStatementHash) {
          throw new ConflictException('Custody changed after discrepancy correction. A new count is required.');
        }
        if (closingStatement.blockerCodes.length || row.blockerCodes.length) throw new ConflictException({ message: 'Unresolved cash exposure prevents approval.', blockerCodes: closingStatement.blockerCodes });
        if (row.differencePaise !== 0 && !correction) throw new ServiceUnavailableException('Discrepancy correction requires an approved accounting policy and source-linked adjustment.');
        if (action === 'APPROVE') {
          if (row.status !== 'MATCHED' && !(row.status === 'FINANCIALLY_CORRECTED' && correction)) {
            throw new ConflictException('Only a matched or financially corrected count can be approved.');
          }
          row.status = 'APPROVED';
        } else {
          if (row.status !== 'APPROVED') throw new ConflictException('Approve the current count before closing it.');
          row.status = 'CLOSED'; row.closedAt = new Date();
        }
      }
      row.reviewedBy = actor.userId; row.reviewedAt = new Date(); row.reviewReason = reason.trim();
      await row.save({ session });
      await this.audit(actor, `CASH_RECONCILIATION_${action}`, row, session);
      await this.auditRestrictionDelta(actor, scope, countId, restrictionsBefore,
        await this.restrictionSnapshot(scope, session), session);
      return { row, stale: false };
    });
    if (outcome.stale) throw new ConflictException('Cash statement changed after counting. Request a new count.');
    return outcome.row;
  }
}
