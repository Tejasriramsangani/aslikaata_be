import { describe, expect, it, vi, afterEach } from 'vitest';
import { FundAuthorizationService, authorizationExposure, indiaDay, validPaise } from '../src/modules/fund-authorization/fund-authorization.service.js';
import { SettlementPreference } from '../src/modules/pickups/schemas/pickup-status.enum.js';

const pickupId = '640000000000000000000001';
const employeeId = '640000000000000000000002';
const divisionId = '640000000000000000000003';
const assignedAt = new Date('2026-11-26T08:00:00Z');
const session = { id: 'mock-session' };
const query = <T>(value: T) => ({ session: vi.fn().mockResolvedValue(value) });
const pickup = () => ({ _id: pickupId, divisionId, settlementPreference: SettlementPreference.UPI,
  assignment: { employeeProfileId: employeeId, assignedAt }, confirmation: { summaryHash: 'summary-1' }, totals: { totalAmount: 3000 } });

function serviceFixture() {
  const service = Object.create(FundAuthorizationService.prototype) as FundAuthorizationService;
  const events = { create: vi.fn().mockResolvedValue([]) };
  const reservations = { findOne: vi.fn(), create: vi.fn() };
  const approvals = { create: vi.fn(), findById: vi.fn(), updateMany: vi.fn().mockResolvedValue({ modifiedCount: 0 }) };
  const policies = { findOneAndUpdate: vi.fn(), findOne: vi.fn() };
  Object.assign(service, { events, reservations, approvals, policies,
    transactions: { runInTransaction: (fn: (value: typeof session) => Promise<unknown>) => fn(session) },
    divisions: { findById: vi.fn().mockImplementation(() => { const chain = { session: vi.fn(), select: vi.fn(), lean: vi.fn(), exec: vi.fn().mockResolvedValue({ _id: divisionId, isActive: true }) }; chain.session.mockReturnValue(chain); chain.select.mockReturnValue(chain); chain.lean.mockReturnValue(chain); return chain; }) },
    employees: { findById: vi.fn().mockImplementation(() => query({ _id: employeeId, status: 'APPROVED', userId: '640000000000000000000004' })) },
    users: { findById: vi.fn().mockImplementation(() => query({ status: 'ACTIVE' })) },
  });
  return { service, reservations, approvals, policies, events };
}

afterEach(() => { delete process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION; });

describe('P3 online spending authorization', () => {
  it('is disabled by default and leaves existing UPI assignments unchanged', async () => {
    const { service, reservations } = serviceFixture();
    expect(service.enabled()).toBe(false);
    expect(await service.reserveAssignment(pickup() as never, employeeId, 'admin', session as never)).toBeNull();
    expect(reservations.create).not.toHaveBeenCalled();
  });

  it('accepts only safe integer paise and uses the India business day', () => {
    expect(validPaise(0)).toBe(false);
    expect(validPaise(0, true)).toBe(true);
    expect(validPaise(-1)).toBe(false);
    expect(validPaise(1.1)).toBe(false);
    expect(validPaise(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
    expect(indiaDay(new Date('2026-11-25T19:00:00Z'))).toBe('2026-11-26');
  });

  it('counts reserved, carried commitments, and only today’s confirmed utilization once', () => {
    const now = new Date('2026-11-26T08:00:00Z');
    expect(authorizationExposure([
      { state: 'RESERVED', active: true, reservedPaise: 100, committedPaise: 0, utilizedPaise: 0 },
      { state: 'COMMITTED', active: true, reservedPaise: 200, committedPaise: 200, utilizedPaise: 0 },
      { state: 'UTILIZED', active: false, reservedPaise: 0, committedPaise: 0, utilizedPaise: 300, utilizedAt: new Date('2026-11-26T01:00:00Z') },
      { state: 'UTILIZED', active: false, reservedPaise: 0, committedPaise: 0, utilizedPaise: 400, utilizedAt: new Date('2026-11-25T01:00:00Z') },
    ], now)).toEqual({ reservedPaise: 100, committedPaise: 200, utilizedTodayPaise: 300, totalPaise: 600 });
  });

  it('rejects unauthorized policy changes before any write', async () => {
    const { service, policies } = serviceFixture();
    await expect(service.configurePolicy('COMPANY', null, { dailyLimitPaise: 10000, perPickupLimitPaise: 5000, effectiveAt: new Date().toISOString(), active: true, reason: 'Unit test policy' }, { userId: 'staff', staffRole: 'ACCOUNTANT' })).rejects.toThrow(/Super Admin/);
    expect(policies.findOne).not.toHaveBeenCalled();
  });

  it('saves a valid company policy and immutable audit event in one mocked transaction', async () => {
    const { service, policies, events } = serviceFixture();
    policies.findOne.mockReturnValue(query(null));
    policies.create = vi.fn().mockResolvedValue([{ key: 'COMPANY', revision: 1 }]);
    const effectiveAt = '2026-11-26T00:00:00.000Z';
    await service.configurePolicy('COMPANY', null, { dailyLimitPaise: 10000, perPickupLimitPaise: 5000,
      provisionalAmountPaise: 0, effectiveAt, active: true, reason: 'Initial policy for test' }, { userId: 'super', staffRole: 'SUPER_ADMIN' });
    expect(policies.create).toHaveBeenCalledWith([expect.objectContaining({ key: 'COMPANY', dailyLimitPaise: 10000, perPickupLimitPaise: 5000 })], { session, ordered: true });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'POLICY_CREATED', actorId: 'super', correlationKey: 'policy:COMPANY:1' })], { session, ordered: true });
  });

  it('treats an identical policy submission as a no-op with no second audit event', async () => {
    const { service, policies, events } = serviceFixture();
    const effectiveAt = '2026-11-26T00:00:00.000Z';
    const existing = { dailyLimitPaise: 10000, perPickupLimitPaise: 5000, provisionalAmountPaise: 0,
      active: true, effectiveAt: new Date(effectiveAt), divisionId: null, revision: 1 };
    policies.findOne.mockReturnValue(query(existing));
    await expect(service.configurePolicy('COMPANY', null, { dailyLimitPaise: 10000, perPickupLimitPaise: 5000,
      provisionalAmountPaise: 0, effectiveAt, active: true, reason: 'Identical policy test' }, { userId: 'super', staffRole: 'SUPER_ADMIN' })).resolves.toBe(existing);
    expect(events.create).not.toHaveBeenCalled();
  });

  it('fails closed when either employee or company policy is missing', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations, policies } = serviceFixture();
    reservations.findOne.mockReturnValue(query(null));
    policies.findOneAndUpdate.mockResolvedValue(null);
    await expect(service.reserveAssignment(pickup() as never, employeeId, 'admin', session as never)).rejects.toThrow(/Company online authorization policy/);
    expect(reservations.create).not.toHaveBeenCalled();
  });

  it('blocks a suspended or unconfigured employee policy', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations, policies } = serviceFixture();
    reservations.findOne.mockReturnValue(query(null));
    policies.findOneAndUpdate.mockResolvedValueOnce({ revision: 1, dailyLimitPaise: 10000, perPickupLimitPaise: 5000 }).mockResolvedValueOnce(null);
    await expect(service.reserveAssignment(pickup() as never, employeeId, 'admin', session as never)).rejects.toThrow(/Employee online authorization policy/);
  });

  it('reuses the assignment reservation without creating another one', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations } = serviceFixture();
    const prior = { assignmentKey: `${pickupId}:${assignedAt.getTime()}`, pickupId, employeeProfileId: employeeId, active: true, reservedPaise: 1000 };
    reservations.findOne.mockReturnValue(query(prior));
    expect(await service.reserveAssignment(pickup() as never, employeeId, 'admin', session as never)).toBe(prior);
    expect(reservations.create).not.toHaveBeenCalled();
  });

  it('creates an estimate-required reservation with no invented booking amount', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations, policies, events } = serviceFixture();
    reservations.findOne.mockReturnValue(query(null));
    policies.findOneAndUpdate.mockResolvedValueOnce({ revision: 1, perPickupLimitPaise: 10000, dailyLimitPaise: 20000 }).mockResolvedValueOnce({ revision: 1, provisionalAmountPaise: 0, perPickupLimitPaise: 10000, dailyLimitPaise: 20000 });
    reservations.find = vi.fn().mockReturnValue({ select: () => ({ session: () => ({ lean: async () => [] }) }) });
    reservations.create.mockResolvedValue([{ _id: 'reservation', state: 'ESTIMATE_REQUIRED', reservedPaise: 0 }]);
    await service.reserveAssignment(pickup() as never, employeeId, 'admin', session as never);
    expect(reservations.create).toHaveBeenCalledWith([expect.objectContaining({ estimatedAmountPaise: null, reservedPaise: 0, state: 'ESTIMATE_REQUIRED' })], { session, ordered: true });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'RESERVATION_CREATED' })], { session, ordered: true });
  });

  it('rejects a duplicate assignment key that belongs to another employee', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations } = serviceFixture();
    reservations.findOne.mockReturnValue(query({ pickupId, employeeProfileId: 'other', active: true }));
    await expect(service.reserveAssignment(pickup() as never, employeeId, 'admin', session as never)).rejects.toThrow(/identity conflicts/);
    expect(reservations.create).not.toHaveBeenCalled();
  });

  it('increases a final reservation only within both policies and records its audit event', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations, policies, events } = serviceFixture();
    const row = { _id: '640000000000000000000005', pickupId, employeeProfileId: employeeId, divisionId, active: true,
      reservedPaise: 1000, finalAmountPaise: null, summaryHash: null, state: 'RESERVED', save: vi.fn().mockResolvedValue(undefined) };
    reservations.findOne.mockReturnValue(query(row));
    policies.findOneAndUpdate.mockResolvedValueOnce({ revision: 1, perPickupLimitPaise: 5000, dailyLimitPaise: 6000 }).mockResolvedValueOnce({ revision: 1, perPickupLimitPaise: 5000, dailyLimitPaise: 6000 });
    reservations.find = vi.fn().mockReturnValue({ select: () => ({ session: () => ({ lean: async () => [{ state: 'RESERVED', active: true, reservedPaise: 1000, committedPaise: 0, utilizedPaise: 0 }] }) }) });
    await service.adjustForSummary(pickup() as never, 3000, 'summary-1', 'employee-user', session as never);
    expect(row.reservedPaise).toBe(3000);
    expect(row.state).toBe('RESERVED');
    expect(row.save).toHaveBeenCalledWith({ session });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'RESERVATION_INCREASED', previousAmountPaise: 1000, newAmountPaise: 3000 })], { session, ordered: true });
  });

  it('requests approval when a final amount exceeds the per-pickup limit', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations, policies, approvals } = serviceFixture();
    const row = { _id: '640000000000000000000005', pickupId, employeeProfileId: employeeId, divisionId, assignedAt,
      active: true, reservedPaise: 1000, finalAmountPaise: null, summaryHash: null, state: 'RESERVED', save: vi.fn().mockResolvedValue(undefined) };
    reservations.findOne.mockReturnValue(query(row));
    policies.findOneAndUpdate.mockResolvedValueOnce({ revision: 1, perPickupLimitPaise: 2000, dailyLimitPaise: 6000 }).mockResolvedValueOnce({ revision: 1, perPickupLimitPaise: 2000, dailyLimitPaise: 6000 });
    reservations.find = vi.fn().mockReturnValue({ select: () => ({ session: () => ({ lean: async () => [{ state: 'RESERVED', active: true, reservedPaise: 1000, committedPaise: 0, utilizedPaise: 0 }] }) }) });
    approvals.create.mockResolvedValue([{ _id: 'approval', reason: 'Backend final valuation exceeds configured authorization' }]);
    await service.adjustForSummary(pickup() as never, 3000, 'summary-1', 'employee-user', session as never);
    expect(row.state).toBe('APPROVAL_PENDING');
    expect(row.reservedPaise).toBe(1000);
    expect(approvals.create).toHaveBeenCalledWith([expect.objectContaining({ requestedAdditionalPaise: 2000, finalAmountPaise: 3000 })], { session, ordered: true });
  });

  it('releases unused authorization when the authoritative final amount falls', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations, policies, events } = serviceFixture();
    const row = { _id: '640000000000000000000005', pickupId, employeeProfileId: employeeId, divisionId, active: true,
      reservedPaise: 4000, finalAmountPaise: null, summaryHash: null, state: 'RESERVED', save: vi.fn().mockResolvedValue(undefined) };
    reservations.findOne.mockReturnValue(query(row));
    policies.findOneAndUpdate.mockResolvedValueOnce({ revision: 1, perPickupLimitPaise: 5000, dailyLimitPaise: 10000 }).mockResolvedValueOnce({ revision: 1, perPickupLimitPaise: 5000, dailyLimitPaise: 10000 });
    reservations.find = vi.fn().mockReturnValue({ select: () => ({ session: () => ({ lean: async () => [{ state: 'RESERVED', active: true, reservedPaise: 4000, committedPaise: 0, utilizedPaise: 0 }] }) }) });
    await service.adjustForSummary(pickup() as never, 3000, 'summary-1', 'employee-user', session as never);
    expect(row.reservedPaise).toBe(3000);
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'RESERVATION_DECREASED', previousAmountPaise: 4000, newAmountPaise: 3000 })], { session, ordered: true });
  });

  it('rejects stale assignments and prevents unsupported release of committed authorization', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations } = serviceFixture();
    await expect(service.reserveAssignment(pickup() as never, 'other', 'admin', session as never)).rejects.toThrow(/Stale assignment/);
    reservations.findOne.mockReturnValue(query({ state: 'COMMITTED', active: true }));
    await expect(service.releaseForPickup(pickup() as never, 'admin', 'Cancellation', session as never)).rejects.toThrow(/cannot be released/);
  });

  it('releases an unused reservation and invalidates its pending approval within the same session', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations, policies, approvals, events } = serviceFixture();
    const row = { _id: '640000000000000000000005', pickupId, employeeProfileId: employeeId, divisionId,
      state: 'APPROVAL_PENDING', active: true, reservedPaise: 1000, save: vi.fn().mockResolvedValue(undefined) };
    reservations.findOne.mockReturnValue(query(row));
    policies.findOneAndUpdate.mockResolvedValue({ lockVersion: 2 });
    await service.releaseForPickup(pickup() as never, 'admin', 'Customer cancelled request', session as never);
    expect(row.state).toBe('RELEASED');
    expect(row.active).toBe(false);
    expect(row.reservedPaise).toBe(0);
    expect(row.save).toHaveBeenCalledWith({ session });
    expect(approvals.updateMany).toHaveBeenCalledWith({ reservationId: row._id, state: 'PENDING' }, { $set: { state: 'STALE' } }, { session });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'RESERVATION_RELEASED' })], { session, ordered: true });
  });

  it('rejects an unapproved final UPI valuation at settlement', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const { service, reservations } = serviceFixture();
    reservations.findOne.mockReturnValue(query({ state: 'APPROVAL_PENDING', active: true, summaryHash: 'summary-1', reservedPaise: 1000 }));
    await expect(service.assertReadyForSettlement(pickup() as never, session as never)).rejects.toThrow(/pending or insufficient/);
  });

  it('requires an explicit Super Admin approval with a reason', async () => {
    const { service } = serviceFixture();
    await expect(service.decideApproval('approval', true, 'Reason for increase', { userId: 'staff', staffRole: 'ACCOUNTANT' } as never)).rejects.toThrow(/Super Admin/);
    await expect(service.decideApproval('approval', true, 'short', { userId: 'super', staffRole: 'SUPER_ADMIN' } as never)).rejects.toThrow(/reason/);
  });

  it('rejects a duplicate decision before writing an approval event', async () => {
    const { service, approvals, events } = serviceFixture();
    approvals.findById.mockReturnValue(query({ state: 'APPROVED' }));
    await expect(service.decideApproval('approval', true, 'Approved for testing', { userId: 'super', staffRole: 'SUPER_ADMIN' } as never)).rejects.toThrow(/already decided/);
    expect(events.create).not.toHaveBeenCalled();
  });

  it('denies an Accountant cross-location query even if the route allows read access', async () => {
    const { service } = serviceFixture();
    const other = '640000000000000000000099';
    Object.assign(service, { credentials: { findOne: vi.fn().mockReturnValue({ select: () => ({ lean: () => ({ exec: async () => ({ divisionId }) }) }) }) },
      divisions: { findById: vi.fn().mockImplementation((id: string) => { const chain = { select: vi.fn(), lean: vi.fn(), exec: vi.fn().mockResolvedValue({ _id: id, isActive: true }) }; chain.select.mockReturnValue(chain); chain.lean.mockReturnValue(chain); return chain; }) } });
    await expect(service.adminScope({ userId: 'accountant', staffRole: 'ACCOUNTANT' } as never, other)).rejects.toThrow(/Outside assigned Service Location/);
  });

  it('rejects a stale approval without mutating the reservation', async () => {
    const { service, approvals, reservations } = serviceFixture();
    const approval = { _id: 'approval', pickupId, reservationId: 'reservation', employeeProfileId: employeeId,
      assignedAt, summaryHash: 'old-summary', finalAmountPaise: 3000, expiresAt: new Date(Date.now() + 60000), state: 'PENDING' };
    approvals.findById.mockReturnValue(query(approval));
    reservations.findById = vi.fn().mockReturnValue(query({ active: true, state: 'APPROVAL_PENDING', approvalId: 'approval' }));
    Object.assign(service, { pickups: { findById: vi.fn().mockReturnValue(query(pickup())) } });
    await expect(service.decideApproval('approval', true, 'Approved for testing', { userId: 'super', staffRole: 'SUPER_ADMIN' } as never)).rejects.toThrow(/stale/);
    expect(approvals.create).not.toHaveBeenCalled();
  });

  it('rejects approval by the assigned employee even with a forged elevated role', async () => {
    const { service, approvals, reservations, events } = serviceFixture();
    const approval = { _id: 'approval', pickupId, reservationId: 'reservation', employeeProfileId: employeeId,
      assignedAt, summaryHash: 'summary-1', finalAmountPaise: 3000, expiresAt: new Date(Date.now() + 60000), state: 'PENDING' };
    approvals.findById.mockReturnValue(query(approval));
    reservations.findById = vi.fn().mockReturnValue(query({ active: true, state: 'APPROVAL_PENDING', approvalId: 'approval' }));
    Object.assign(service, { pickups: { findById: vi.fn().mockReturnValue(query(pickup())) } });
    await expect(service.decideApproval('approval', true, 'Approved for testing', { userId: '640000000000000000000004', staffRole: 'SUPER_ADMIN' } as never)).rejects.toThrow(/own authorization/);
    expect(events.create).not.toHaveBeenCalled();
  });
});
