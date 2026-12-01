import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type ClientSession } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { EmployeeProfile, EmployeeStatus, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { User, UserStatus, type UserDocument } from '../identity/schemas/user.schema.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { Division, type DivisionDocument } from '../routing/schemas/division.schema.js';
import { Pickup, type PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { SettlementPreference } from '../pickups/schemas/pickup-status.enum.js';
import { FundApproval, type FundApprovalDocument, FundEvent, type FundEventDocument, FundPolicy, type FundPolicyDocument, FundReservation, type FundReservationDocument } from './schemas/fund-authorization.schema.js';

type PolicyInput = { dailyLimitPaise: number; perPickupLimitPaise: number; provisionalAmountPaise?: number; effectiveAt: string; active: boolean; reason: string };
type Actor = { userId: string; staffRole?: string };
type Exposure = { reservedPaise: number; committedPaise: number; utilizedTodayPaise: number; totalPaise: number };

export function validPaise(value: unknown, allowZero = false): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= (allowZero ? 0 : 1);
}

export function indiaDay(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const part = (name: string) => parts.find((item) => item.type === name)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function authorizationExposure(rows: Array<{ state: string; active: boolean; reservedPaise: number; committedPaise: number; utilizedPaise: number; utilizedAt?: Date | null }>, now = new Date()): Exposure {
  let reservedPaise = 0, committedPaise = 0, utilizedTodayPaise = 0;
  for (const row of rows) {
    if (row.state === 'UTILIZED') {
      if (row.utilizedAt && indiaDay(new Date(row.utilizedAt)) === indiaDay(now)) utilizedTodayPaise += row.utilizedPaise;
    } else if (row.active && ['COMMITTED', 'RECONCILIATION_REQUIRED'].includes(row.state)) committedPaise += row.committedPaise;
    else if (row.active && ['RESERVED', 'APPROVAL_PENDING'].includes(row.state)) reservedPaise += row.reservedPaise;
  }
  const totalPaise = reservedPaise + committedPaise + utilizedTodayPaise;
  if (![reservedPaise, committedPaise, utilizedTodayPaise, totalPaise].every((value) => validPaise(value, true))) throw new ConflictException('Authorization exposure exceeds safe integer limits.');
  return { reservedPaise, committedPaise, utilizedTodayPaise, totalPaise };
}

@Injectable()
export class FundAuthorizationService {
  constructor(
    @InjectModel(FundPolicy.name) private readonly policies: Model<FundPolicyDocument>,
    @InjectModel(FundReservation.name) private readonly reservations: Model<FundReservationDocument>,
    @InjectModel(FundApproval.name) private readonly approvals: Model<FundApprovalDocument>,
    @InjectModel(FundEvent.name) private readonly events: Model<FundEventDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employees: Model<EmployeeProfileDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(AdminCredential.name) private readonly credentials: Model<AdminCredentialDocument>,
    @InjectModel(Division.name) private readonly divisions: Model<DivisionDocument>,
    @InjectModel(Pickup.name) private readonly pickups: Model<PickupDocument>,
    private readonly transactions: TransactionRunner,
  ) {}

  enabled(): boolean { return process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true'; }

  private async canonicalId(divisionId: string, session?: ClientSession): Promise<string> {
    if (!/^[a-f\d]{24}$/i.test(divisionId)) throw new BadRequestException('A valid Service Location is required.');
    const query = this.divisions.findById(divisionId).select('isActive operationalOwnerDivisionId');
    if (session) query.session(session);
    const division = await query.lean().exec();
    if (!division) throw new NotFoundException('Service Location not found.');
    const id = String(division.operationalOwnerDivisionId || division._id);
    const ownerQuery = this.divisions.findById(id).select('isActive');
    if (session) ownerQuery.session(session);
    const owner = await ownerQuery.lean().exec();
    if (!owner?.isActive) throw new ForbiddenException('Operational Service Location is inactive.');
    return id;
  }

  async adminScope(actor: CurrentUserPayload, requestedDivisionId?: string): Promise<string | null> {
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return requestedDivisionId && requestedDivisionId !== 'all' ? this.canonicalId(requestedDivisionId) : null;
    const credential = await this.credentials.findOne({ userId: actor.userId }).select('divisionId').lean().exec();
    if (!credential?.divisionId) throw new ForbiddenException('Staff Service Location is not configured.');
    const assigned = await this.canonicalId(String(credential.divisionId));
    if (requestedDivisionId && requestedDivisionId !== 'all' && await this.canonicalId(requestedDivisionId) !== assigned) throw new ForbiddenException('Outside assigned Service Location.');
    return assigned;
  }

  private requireSuper(actor: Actor) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) throw new ForbiddenException('Only Super Admin can change online spending authorization.');
  }

  private validatePolicy(input: PolicyInput) {
    if (!validPaise(input.dailyLimitPaise) || !validPaise(input.perPickupLimitPaise) || !validPaise(input.provisionalAmountPaise ?? 0, true)) throw new BadRequestException('Authorization limits must be safe integer paise amounts.');
    if (input.perPickupLimitPaise > input.dailyLimitPaise || (input.provisionalAmountPaise ?? 0) > input.perPickupLimitPaise) throw new BadRequestException('Per-pickup and provisional limits cannot exceed the daily limit.');
    if (typeof input.active !== 'boolean' || typeof input.reason !== 'string' || input.reason.trim().length < 10 || input.reason.length > 500) throw new BadRequestException('Active status and a reason of 10 to 500 characters are required.');
    if (!Number.isFinite(new Date(input.effectiveAt).getTime())) throw new BadRequestException('A valid effective date is required.');
  }

  private async event(action: string, actorId: string, actorRole: string, data: { employeeProfileId?: string | null; pickupId?: string | null; divisionId?: string | null; previousState?: string | null; newState?: string | null; previousAmountPaise?: number | null; newAmountPaise?: number | null; reason: string; correlationKey: string; metadata?: Record<string, unknown> }, session: ClientSession) {
    await this.events.create([{ action, actorId, actorRole, ...data }], { session, ordered: true });
  }

  async configurePolicy(scope: 'COMPANY' | 'EMPLOYEE', employeeProfileId: string | null, input: PolicyInput, actor: Actor) {
    this.requireSuper(actor);
    this.validatePolicy(input);
    return this.transactions.runInTransaction(async (session) => {
      let locationId: string | null = null;
      if (scope === 'EMPLOYEE') {
        if (!employeeProfileId) throw new BadRequestException('Employee is required.');
        const employee = await this.employees.findById(employeeProfileId).session(session);
        if (!employee || employee.status !== EmployeeStatus.APPROVED || !employee.divisionId) throw new BadRequestException('An approved, location-assigned employee is required.');
        locationId = await this.canonicalId(String(employee.divisionId), session);
      }
      const key = scope === 'COMPANY' ? 'COMPANY' : `EMPLOYEE:${employeeProfileId}`;
      const existing = await this.policies.findOne({ key }).session(session);
      const effectiveAt = new Date(input.effectiveAt);
      const same = existing && existing.dailyLimitPaise === input.dailyLimitPaise && existing.perPickupLimitPaise === input.perPickupLimitPaise
        && existing.provisionalAmountPaise === (input.provisionalAmountPaise ?? 0) && existing.active === input.active
        && new Date(existing.effectiveAt).getTime() === effectiveAt.getTime() && String(existing.divisionId || '') === String(locationId || '');
      if (same) return existing;
      const priorDailyLimit = existing?.dailyLimitPaise ?? null;
      const revision = existing ? existing.revision + 1 : 1;
      const data = { key, scope, employeeProfileId, divisionId: locationId, dailyLimitPaise: input.dailyLimitPaise,
        perPickupLimitPaise: input.perPickupLimitPaise, provisionalAmountPaise: input.provisionalAmountPaise ?? 0,
        effectiveAt, active: input.active, suspended: existing?.suspended ?? false, revision, updatedBy: actor.userId, reason: input.reason.trim() };
      const policy = existing ? Object.assign(existing, data) : (await this.policies.create([{ ...data, lockVersion: 0 }], { session, ordered: true }))[0];
      if (existing) await policy.save({ session });
      await this.event(existing ? 'POLICY_REVISED' : 'POLICY_CREATED', actor.userId, actor.staffRole!, {
        employeeProfileId, divisionId: locationId, previousAmountPaise: priorDailyLimit,
        newAmountPaise: input.dailyLimitPaise, reason: input.reason.trim(), correlationKey: `policy:${key}:${revision}`,
        metadata: { revision, perPickupLimitPaise: input.perPickupLimitPaise, provisionalAmountPaise: input.provisionalAmountPaise ?? 0 },
      }, session);
      return policy;
    });
  }

  async suspendEmployee(employeeProfileId: string, suspended: boolean, reason: string, actor: Actor) {
    this.requireSuper(actor);
    if (typeof suspended !== 'boolean' || typeof reason !== 'string' || reason.trim().length < 10) throw new BadRequestException('Suspension status and reason are required.');
    return this.transactions.runInTransaction(async (session) => {
      const policy = await this.policies.findOne({ key: `EMPLOYEE:${employeeProfileId}` }).session(session);
      if (!policy) throw new NotFoundException('Employee authorization policy not found.');
      if (policy.suspended === suspended) return policy;
      policy.suspended = suspended;
      policy.revision += 1;
      policy.updatedBy = actor.userId;
      await policy.save({ session });
      await this.event(suspended ? 'AUTHORIZATION_SUSPENDED' : 'AUTHORIZATION_RESTORED', actor.userId, actor.staffRole!, {
        employeeProfileId, divisionId: String(policy.divisionId), reason: reason.trim(), correlationKey: `suspension:${employeeProfileId}:${policy.revision}`,
      }, session);
      return policy;
    });
  }

  private async lockedPolicies(employeeProfileId: string, divisionId: string, session: ClientSession) {
    const now = new Date();
    const company = await this.policies.findOneAndUpdate({ key: 'COMPANY', active: true, suspended: false, effectiveAt: { $lte: now } }, { $inc: { lockVersion: 1 } }, { session, new: true });
    if (!company) throw new ServiceUnavailableException('Company online authorization policy is missing, inactive, suspended, or not effective.');
    const employee = await this.policies.findOneAndUpdate({ key: `EMPLOYEE:${employeeProfileId}`, divisionId, active: true, suspended: false, effectiveAt: { $lte: now } }, { $inc: { lockVersion: 1 } }, { session, new: true });
    if (!employee) throw new ServiceUnavailableException('Employee online authorization policy is missing, suspended, or outside the Service Location.');
    const profile = await this.employees.findById(employeeProfileId).session(session);
    const account = profile ? await this.users.findById(profile.userId).session(session) : null;
    if (!profile || profile.status !== EmployeeStatus.APPROVED || !account || account.status !== UserStatus.ACTIVE) throw new ForbiddenException('Employee authorization is suspended or account is inactive.');
    return { company, employee };
  }

  private async lockForRelease(employeeProfileId: string, session: ClientSession) {
    const company = await this.policies.findOneAndUpdate({ key: 'COMPANY' }, { $inc: { lockVersion: 1 } }, { session, new: true });
    const employee = await this.policies.findOneAndUpdate({ key: `EMPLOYEE:${employeeProfileId}` }, { $inc: { lockVersion: 1 } }, { session, new: true });
    if (!company || !employee) throw new ServiceUnavailableException('Authorization policy is missing; reservation release requires review.');
  }

  private async exposure(employeeProfileId: string | null, session: ClientSession, now = new Date()) {
    const filter = employeeProfileId ? { employeeProfileId } : {};
    const rows = await this.reservations.find(filter).select('state active reservedPaise committedPaise utilizedPaise utilizedAt').session(session).lean();
    return authorizationExposure(rows, now);
  }

  private assignmentKey(pickup: PickupDocument) {
    if (!pickup.assignment?.employeeProfileId || !pickup.assignment.assignedAt) throw new ConflictException('Pickup has no current employee assignment.');
    return `${pickup._id}:${new Date(pickup.assignment.assignedAt).getTime()}`;
  }

  async reserveAssignment(pickup: PickupDocument, employeeProfileId: string, actorId: string, session: ClientSession) {
    if (!this.enabled() || pickup.settlementPreference !== SettlementPreference.UPI) return null;
    if (!session) throw new ServiceUnavailableException('Online authorization requires a transaction.');
    const divisionId = await this.canonicalId(String(pickup.divisionId), session);
    const key = this.assignmentKey(pickup);
    if (String(pickup.assignment!.employeeProfileId) !== employeeProfileId) throw new ForbiddenException('Stale assignment.');
    const existing = await this.reservations.findOne({ assignmentKey: key }).session(session);
    if (existing) {
      if (!existing.active || String(existing.employeeProfileId) !== employeeProfileId || String(existing.pickupId) !== String(pickup._id)) {
        throw new ConflictException('Assignment authorization identity conflicts with an existing reservation.');
      }
      return existing;
    }
    if (await this.reservations.findOne({ pickupId: String(pickup._id), active: true }).session(session)) throw new ConflictException('Pickup already has an active online authorization.');
    const { company, employee } = await this.lockedPolicies(employeeProfileId, divisionId, session);
    const provisional = employee.provisionalAmountPaise;
    const employeeExposure = await this.exposure(employeeProfileId, session);
    const companyExposure = await this.exposure(null, session);
    if (provisional && (provisional > employee.perPickupLimitPaise || provisional > company.perPickupLimitPaise
      || employeeExposure.totalPaise + provisional > employee.dailyLimitPaise || companyExposure.totalPaise + provisional > company.dailyLimitPaise)) {
      throw new ConflictException('Provisional reservation exceeds configured online authorization.');
    }
    const state = provisional ? 'RESERVED' : 'ESTIMATE_REQUIRED';
    const [reservation] = await this.reservations.create([{ assignmentKey: key, pickupId: String(pickup._id), employeeProfileId, divisionId,
      assignedAt: pickup.assignment!.assignedAt, employeePolicyRevision: employee.revision, companyPolicyRevision: company.revision,
      estimatedAmountPaise: null, reservedPaise: provisional, committedPaise: 0, utilizedPaise: 0, state, active: true }], { session, ordered: true });
    await this.event('RESERVATION_CREATED', actorId, 'ADMIN', { employeeProfileId, pickupId: String(pickup._id), divisionId,
      newState: state, newAmountPaise: provisional, reason: provisional ? 'Configured provisional authorization' : 'Trustworthy booking value unavailable; estimate required',
      correlationKey: `reservation:${key}` }, session);
    return reservation;
  }

  async adjustForSummary(pickup: PickupDocument, finalPaise: number, summaryHash: string, employeeUserId: string, session: ClientSession) {
    if (!this.enabled() || pickup.settlementPreference !== SettlementPreference.UPI) return null;
    if (!validPaise(finalPaise, true) || !summaryHash) throw new BadRequestException('Final server valuation is invalid.');
    const key = this.assignmentKey(pickup);
    const reservation = await this.reservations.findOne({ assignmentKey: key, active: true }).session(session);
    if (!reservation || String(reservation.employeeProfileId) !== String(pickup.assignment!.employeeProfileId)) throw new ConflictException('Current pickup authorization reservation is missing.');
    if (['COMMITTED', 'UTILIZED', 'RECONCILIATION_REQUIRED'].includes(reservation.state)) throw new ConflictException('Committed authorization cannot be changed by a summary revision.');
    const { company, employee } = await this.lockedPolicies(String(reservation.employeeProfileId), String(reservation.divisionId), session);
    const oldAmount = reservation.reservedPaise;
    let renewalKey: string | null = null;
    if (reservation.summaryHash === summaryHash && reservation.finalAmountPaise === finalPaise) {
      if (reservation.state !== 'APPROVAL_PENDING') return reservation;
      const priorApproval = reservation.approvalId ? await this.approvals.findById(reservation.approvalId).session(session) : null;
      if (priorApproval?.state === 'PENDING' && new Date(priorApproval.expiresAt).getTime() > Date.now()) return reservation;
      if (priorApproval?.state !== 'PENDING') throw new ConflictException('Authorization was rejected or invalidated. Revise the summary before requesting again.');
      priorApproval.state = 'STALE';
      await priorApproval.save({ session });
      renewalKey = String(priorApproval._id);
    }
    if (reservation.summaryHash && reservation.summaryHash !== summaryHash) {
      await this.approvals.updateMany({ reservationId: String(reservation._id), state: 'PENDING' }, { $set: { state: 'STALE' } }, { session });
    }
    reservation.summaryHash = summaryHash;
    reservation.finalAmountPaise = finalPaise;
    reservation.employeePolicyRevision = employee.revision;
    reservation.companyPolicyRevision = company.revision;
    const employeeExposure = await this.exposure(String(reservation.employeeProfileId), session);
    const companyExposure = await this.exposure(null, session);
    const delta = finalPaise - oldAmount;
    const withinLimits = finalPaise <= employee.perPickupLimitPaise && finalPaise <= company.perPickupLimitPaise
      && employeeExposure.totalPaise + delta <= employee.dailyLimitPaise && companyExposure.totalPaise + delta <= company.dailyLimitPaise;
    if (delta <= 0 || withinLimits) {
      reservation.reservedPaise = finalPaise;
      reservation.state = 'RESERVED';
      reservation.approvalId = null;
      await reservation.save({ session });
      await this.event(delta > 0 ? 'RESERVATION_INCREASED' : 'RESERVATION_DECREASED', employeeUserId, 'EMPLOYEE', {
        employeeProfileId: String(reservation.employeeProfileId), pickupId: String(pickup._id), divisionId: String(reservation.divisionId),
        previousState: delta > 0 ? 'RESERVED' : 'ESTIMATE_REQUIRED', newState: 'RESERVED', previousAmountPaise: oldAmount, newAmountPaise: finalPaise,
        reason: 'Backend final scrap valuation', correlationKey: `adjust:${key}:${summaryHash}` }, session);
      return reservation;
    }
    reservation.state = 'APPROVAL_PENDING';
    const requestKey = `${key}:${summaryHash}${renewalKey ? `:renew:${renewalKey}` : ''}`;
    const [approval] = await this.approvals.create([{ requestKey, reservationId: String(reservation._id), pickupId: String(pickup._id),
      employeeProfileId: reservation.employeeProfileId, divisionId: reservation.divisionId, summaryHash,
      assignedAt: reservation.assignedAt, employeePolicyRevision: employee.revision, companyPolicyRevision: company.revision,
      finalAmountPaise: finalPaise, reservedBeforePaise: oldAmount,
      requestedAdditionalPaise: delta, state: 'PENDING', reason: 'Backend final valuation exceeds configured authorization',
      requestedBy: employeeUserId, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) }], { session, ordered: true });
    reservation.approvalId = String(approval._id);
    await reservation.save({ session });
    await this.event('ADDITIONAL_AUTHORIZATION_REQUESTED', employeeUserId, 'EMPLOYEE', {
      employeeProfileId: String(reservation.employeeProfileId), pickupId: String(pickup._id), divisionId: String(reservation.divisionId),
      previousState: 'RESERVED', newState: 'APPROVAL_PENDING', previousAmountPaise: oldAmount, newAmountPaise: finalPaise,
      reason: approval.reason, correlationKey: `approval-request:${requestKey}` }, session);
    return reservation;
  }

  async decideApproval(id: string, approved: boolean, reason: string, actor: CurrentUserPayload) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) throw new ForbiddenException('Only Super Admin can approve an additional online authorization.');
    if (typeof approved !== 'boolean' || typeof reason !== 'string' || reason.trim().length < 10) throw new BadRequestException('Decision and a reason of at least 10 characters are required.');
    return this.transactions.runInTransaction(async (session) => {
      const approval = await this.approvals.findById(id).session(session);
      if (!approval) throw new NotFoundException('Authorization request not found.');
      if (approval.state !== 'PENDING') throw new ConflictException('Authorization request was already decided or invalidated.');
      if (new Date(approval.expiresAt).getTime() <= Date.now()) throw new ConflictException('Authorization request expired. Recalculate the summary.');
      const pickup = await this.pickups.findById(approval.pickupId).session(session);
      const reservation = await this.reservations.findById(approval.reservationId).session(session);
      if (!pickup || !reservation || !reservation.active || reservation.state !== 'APPROVAL_PENDING'
        || String(reservation.approvalId) !== String(approval._id) || String(pickup.assignment?.employeeProfileId) !== String(approval.employeeProfileId)
        || new Date(pickup.assignment?.assignedAt || 0).getTime() !== new Date(approval.assignedAt).getTime()
        || pickup.confirmation?.summaryHash !== approval.summaryHash || pickup.totals.totalAmount !== approval.finalAmountPaise) {
        throw new ConflictException('Assignment or final summary changed. Authorization request is stale.');
      }
      const employee = await this.employees.findById(approval.employeeProfileId).session(session);
      if (String(employee?.userId) === actor.userId) throw new ForbiddenException('Employees cannot approve their own authorization.');
      const { company, employee: policy } = await this.lockedPolicies(String(approval.employeeProfileId), String(approval.divisionId), session);
      if (company.revision !== approval.companyPolicyRevision || policy.revision !== approval.employeePolicyRevision) {
        throw new ConflictException('Authorization policy changed. Recalculate the summary and request fresh approval.');
      }
      approval.state = approved ? 'APPROVED' : 'REJECTED';
      approval.decidedBy = actor.userId;
      approval.decidedAt = new Date();
      approval.decisionReason = reason.trim();
      await approval.save({ session });
      if (approved) {
        reservation.reservedPaise = approval.finalAmountPaise;
        reservation.state = 'RESERVED';
        reservation.employeePolicyRevision = policy.revision;
        reservation.companyPolicyRevision = company.revision;
      }
      await reservation.save({ session });
      await this.event(approved ? 'ADDITIONAL_AUTHORIZATION_APPROVED' : 'ADDITIONAL_AUTHORIZATION_REJECTED', actor.userId, actor.staffRole!, {
        employeeProfileId: String(reservation.employeeProfileId), pickupId: String(reservation.pickupId), divisionId: String(reservation.divisionId),
        previousState: 'APPROVAL_PENDING', newState: reservation.state, previousAmountPaise: approval.reservedBeforePaise,
        newAmountPaise: reservation.reservedPaise, reason: reason.trim(), correlationKey: `approval-decision:${approval.requestKey}` }, session);
      return { requestId: String(approval._id), state: approval.state, reservationState: reservation.state };
    });
  }

  async releaseForPickup(pickup: PickupDocument, actorId: string, reason: string, session: ClientSession, actorRole = 'ADMIN') {
    if (!this.enabled() || pickup.settlementPreference !== SettlementPreference.UPI) return null;
    const reservation = await this.reservations.findOne({ pickupId: String(pickup._id), active: true }).session(session);
    if (!reservation) return null;
    if (['COMMITTED', 'UTILIZED', 'RECONCILIATION_REQUIRED'].includes(reservation.state)) throw new ConflictException('Unresolved payment authorization cannot be released. Reconcile the payment first.');
    await this.lockForRelease(String(reservation.employeeProfileId), session);
    const prior = reservation.reservedPaise;
    reservation.reservedPaise = 0;
    reservation.active = false;
    reservation.state = 'RELEASED';
    reservation.releasedAt = new Date();
    reservation.releaseReason = reason;
    await reservation.save({ session });
    await this.approvals.updateMany({ reservationId: String(reservation._id), state: 'PENDING' }, { $set: { state: 'STALE' } }, { session });
    await this.event('RESERVATION_RELEASED', actorId, actorRole, { employeeProfileId: String(reservation.employeeProfileId),
      pickupId: String(pickup._id), divisionId: String(reservation.divisionId), previousState: 'RESERVED', newState: 'RELEASED',
      previousAmountPaise: prior, newAmountPaise: 0, reason, correlationKey: `release:${reservation.assignmentKey}` }, session);
    return reservation;
  }

  async assertReadyForSettlement(pickup: PickupDocument, session: ClientSession) {
    if (!this.enabled()) return;
    if (!session) throw new ServiceUnavailableException('Online authorization requires a transaction.');
    const reservation = await this.reservations.findOne({ assignmentKey: this.assignmentKey(pickup), active: true }).session(session);
    if (!reservation || String(reservation.employeeProfileId) !== String(pickup.assignment?.employeeProfileId)
      || String(reservation.pickupId) !== String(pickup._id) || reservation.state !== 'RESERVED' || reservation.summaryHash !== pickup.confirmation?.summaryHash
      || reservation.reservedPaise < pickup.totals.totalAmount) throw new ConflictException('Online authorization is pending or insufficient. Complete the authorized approval before recording settlement.');
    const locationId = await this.canonicalId(String(pickup.divisionId), session);
    if (String(reservation.divisionId) !== locationId) throw new ForbiddenException('Authorization belongs to a different Service Location.');
    await this.lockedPolicies(String(reservation.employeeProfileId), locationId, session);
  }

  /** P5 commitment is exposure, never evidence of a successful disbursement. */
  async commitForPickup(pickup: PickupDocument, actorId: string, session: ClientSession) {
    if (!this.enabled() || !session) throw new ServiceUnavailableException('Online fund authorization is not enabled.');
    const key = this.assignmentKey(pickup);
    const reservation = await this.reservations.findOne({ assignmentKey: key, active: true }).session(session);
    if (!reservation || reservation.state !== 'RESERVED' || String(reservation.pickupId) !== String(pickup._id)
      || reservation.summaryHash !== pickup.confirmation?.summaryHash
      || reservation.finalAmountPaise !== pickup.totals.totalAmount
      || reservation.reservedPaise < pickup.totals.totalAmount) {
      throw new ConflictException('The final amount does not have a current employee fund reservation.');
    }
    const locationId = await this.canonicalId(String(pickup.divisionId), session);
    if (String(reservation.divisionId) !== locationId) throw new ForbiddenException('Fund reservation belongs to another Service Location.');
    const { company, employee } = await this.lockedPolicies(String(reservation.employeeProfileId), locationId, session);
    if (reservation.companyPolicyRevision !== company.revision || reservation.employeePolicyRevision !== employee.revision) {
      throw new ConflictException('Online authorization policy changed. Renew the reservation and customer authorization.');
    }
    if (reservation.approvalId) {
      const approval = await this.approvals.findById(reservation.approvalId).session(session);
      if (!approval || approval.state !== 'APPROVED' || approval.finalAmountPaise !== pickup.totals.totalAmount
        || approval.summaryHash !== reservation.summaryHash) throw new ConflictException('Additional authorization is no longer valid.');
    }
    const previous = reservation.reservedPaise;
    reservation.committedPaise = pickup.totals.totalAmount;
    reservation.reservedPaise = 0;
    reservation.state = 'COMMITTED';
    reservation.committedAt = new Date();
    await reservation.save({ session });
    await this.event('RESERVATION_COMMITTED', actorId, 'EMPLOYEE', {
      employeeProfileId: String(reservation.employeeProfileId), pickupId: String(pickup._id), divisionId: locationId,
      previousState: 'RESERVED', newState: 'COMMITTED', previousAmountPaise: previous,
      newAmountPaise: reservation.committedPaise, reason: 'Customer authorized the exact pickup transaction',
      correlationKey: `commit:${key}:${reservation.summaryHash}`,
    }, session);
    return reservation;
  }

  async employeeView(userId: string) {
    if (!this.enabled()) return { enabled: false, label: 'Online authorization is not enabled', isBankBalance: false };
    const profile = await this.employees.findOne({ userId }).select('_id divisionId').lean().exec();
    if (!profile) throw new NotFoundException('Employee profile not found.');
    const employeePolicy = await this.policies.findOne({ key: `EMPLOYEE:${profile._id}` }).lean().exec();
    const companyPolicy = await this.policies.findOne({ key: 'COMPANY' }).lean().exec();
    const [reservations, exposureRows, companyRows, decisions] = await Promise.all([
      this.reservations.find({ employeeProfileId: String(profile._id) }).sort({ updatedAt: -1 }).limit(50).lean().exec(),
      this.reservations.find({ employeeProfileId: String(profile._id) }).select('state active reservedPaise committedPaise utilizedPaise utilizedAt').lean().exec(),
      this.reservations.find({}).select('state active reservedPaise committedPaise utilizedPaise utilizedAt').lean().exec(),
      this.approvals.find({ employeeProfileId: String(profile._id) }).sort({ createdAt: -1 }).limit(20).select('pickupId state finalAmountPaise requestedAdditionalPaise decidedAt expiresAt').lean().exec(),
    ]);
    const exposure = authorizationExposure(exposureRows);
    const companyExposure = authorizationExposure(companyRows);
    const limit = employeePolicy?.dailyLimitPaise ?? 0;
    const locationId = profile.divisionId ? await this.canonicalId(String(profile.divisionId)) : null;
    const policyActive = Boolean(employeePolicy?.active && !employeePolicy.suspended && companyPolicy?.active && !companyPolicy.suspended
      && locationId && String(employeePolicy.divisionId) === locationId && new Date(employeePolicy.effectiveAt).getTime() <= Date.now()
      && new Date(companyPolicy.effectiveAt).getTime() <= Date.now());
    return { enabled: true, isBankBalance: false, timezone: 'Asia/Kolkata', policyActive,
      dailyLimitPaise: limit, perPickupLimitPaise: employeePolicy?.perPickupLimitPaise ?? 0,
      ...exposure, availableUnreservedPaise: policyActive ? Math.max(0, Math.min(limit - exposure.totalPaise, (companyPolicy?.dailyLimitPaise ?? 0) - companyExposure.totalPaise)) : 0,
      approvals: decisions.map((row) => ({ pickupId: String(row.pickupId), state: row.state, finalAmountPaise: row.finalAmountPaise,
        requestedAdditionalPaise: row.requestedAdditionalPaise, decidedAt: row.decidedAt ?? null, expiresAt: row.expiresAt })),
      reservations: reservations.map((row) => ({ pickupId: String(row.pickupId), state: row.state, reservedPaise: row.reservedPaise,
        finalAmountPaise: row.finalAmountPaise ?? null, approvalPending: row.state === 'APPROVAL_PENDING', summaryHash: row.summaryHash })) };
  }

  async adminView(actor: CurrentUserPayload, divisionId?: string, employeeProfileId?: string) {
    if (employeeProfileId && !/^[a-f\d]{24}$/i.test(employeeProfileId)) throw new BadRequestException('Invalid employee profile ID.');
    const scope = await this.adminScope(actor, divisionId);
    const filter = scope ? { divisionId: scope } : {};
    const selectedEmployee = employeeProfileId ? { employeeProfileId } : {};
    const [policies, reservations, approvals, events, company, exposureRows, companyRows] = await Promise.all([
      this.policies.find({ scope: 'EMPLOYEE', ...filter, ...selectedEmployee }).sort({ updatedAt: -1 }).limit(100).lean(),
      this.reservations.find({ ...filter, ...selectedEmployee }).sort({ updatedAt: -1 }).limit(100).lean(),
      this.approvals.find({ ...filter, ...selectedEmployee, state: 'PENDING' }).sort({ createdAt: -1 }).limit(100).lean(),
      this.events.find({ ...filter, ...selectedEmployee }).sort({ createdAt: -1 }).limit(100).lean(),
      this.policies.findOne({ key: 'COMPANY' }).lean(),
      this.reservations.find({ ...filter, ...selectedEmployee }).select('state active reservedPaise committedPaise utilizedPaise utilizedAt').lean(),
      actor.staffRole === StaffRole.SUPER_ADMIN ? this.reservations.find({}).select('state active reservedPaise committedPaise utilizedPaise utilizedAt').lean() : Promise.resolve([]),
    ]);
    const exposure = authorizationExposure(exposureRows);
    const companyExposure = actor.staffRole === StaffRole.SUPER_ADMIN ? authorizationExposure(companyRows) : null;
    return { enabled: this.enabled(), isBankBalance: false, timezone: 'Asia/Kolkata', message: this.enabled() ? undefined : 'Online authorization is disabled. Policies can be configured before rollout.', companyPolicy: actor.staffRole === StaffRole.SUPER_ADMIN ? company : null,
      exposure, companyExposure, companyAvailablePaise: companyExposure ? Math.max(0, (company?.dailyLimitPaise ?? 0) - companyExposure.totalPaise) : null,
      employeePolicies: policies, reservations, pendingApprovals: approvals, history: events };
  }
}
