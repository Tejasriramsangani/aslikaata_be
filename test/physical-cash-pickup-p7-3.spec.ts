import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhysicalCashService } from '../src/modules/operations/physical-cash.service.js';
import { PayoutStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';

const session = { id: 'p7.3-session' } as never;
const locationId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const employeeId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const customerId = 'cccccccccccccccccccccccc';
const pickupId = 'dddddddddddddddddddddddd';
const chain = <T>(value: T) => ({ session: () => chain(value), sort: () => chain(value), lean: () => chain(value), select: () => chain(value), limit: () => chain(value), exec: async () => value });
const limits = { companyExposureLimitPaise: 100_000, locationExposureLimitPaise: 80_000, employeeCustodyLimitPaise: 50_000,
  employeeDailySpendLimitPaise: 50_000, perPickupLimitPaise: 20_000, customerDailyLimitPaise: 30_000,
  approvalThresholdPaise: 10_000, maxUnresolvedExposurePaise: 50_000 };

function setP7(enabled = true) {
  process.env.ENABLE_PHYSICAL_CASH_CUSTODY = String(enabled);
  process.env.P7_ACCOUNTING_MAPPING_APPROVED = 'true';
  process.env.P7_COMPANY_CASH_ACCOUNT_CODE = 'company-cash';
  process.env.P7_CASH_TRANSIT_ACCOUNT_CODE = 'transit-cash';
  process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE = 'employee-cash';
  process.env.P7_CASH_FUNDING_ACCOUNT_CODE = 'funding-cash';
  process.env.P7_CASH_ACKNOWLEDGMENT_DELIVERY_APPROVED = 'true';
  process.env.ENABLE_TRANSACTION_AUTHORIZATION = 'true';
  process.env.SMS_PROVIDER = 'fast2sms';
  process.env.FAST2SMS_CHANNEL = 'sms';
  process.env.FAST2SMS_ROUTE = 'q';
  process.env.FAST2SMS_API_KEY = 'mocked-test-value';
}

function build(employeeCashPaise = 30_000) {
  const employee = { _id: employeeId, userId: 'employee-user', divisionId: locationId, status: 'APPROVED', onDuty: true };
  const pickup = { _id: pickupId, pickupCode: 'P7-TEST-1', customerId, divisionId: locationId,
    assignment: { employeeProfileId: employeeId, assignedAt: new Date('2026-11-26T10:00:00Z') },
    assignmentRevision: 4, summaryVersion: 2, settlementPreference: 'CASH', status: 'SUMMARY_READY',
    confirmation: { summaryHash: 'immutable-summary-hash' }, totals: { totalAmount: 15_000 },
    timestamps: { verifiedAt: new Date(), weighingStartedAt: new Date(), handoverAt: new Date() } } as never;
  const policy = { revision: 7, active: true, toObject: () => ({ revision: 7, ...limits }) };
  const movementRows: Array<Record<string, any>> = [{ _id: 'opening', amountPaise: employeeCashPaise, type: 'ISSUANCE',
    employeeProfileId: employeeId, divisionId: locationId, businessDate: '2026-11-26', fromCustody: 'IN_TRANSIT', toCustody: 'EMPLOYEE' }];
  const settledCashRows: Array<Record<string, any>> = [];
  const settledPickups: Array<Record<string, any>> = [];
  const reservations: Array<Record<string, any>> = [];
  const handovers: Array<Record<string, any>> = [];
  const journals: Array<Record<string, any>> = [];
  const audits: Array<Record<string, any>> = [];
  const outbox: Array<Record<string, any>> = [];
  const cashLimitSequence: string[] = [];
  const cashControl = { cashSuspended: false };
  const matches = (row: Record<string, any>, filter: Record<string, any>) => Object.entries(filter).every(([key, expected]) => {
    if (key === 'status' && expected && typeof expected === 'object' && '$in' in expected) return (expected as { $in: string[] }).$in.includes(row.status);
    return String(row[key] ?? '') === String(expected ?? '');
  });
  const makeDoc = (target: Array<Record<string, any>>, docs: Array<Record<string, any>>, prefix: string) => docs.map((doc) => {
    const row: Record<string, any> = { _id: `${prefix}-${target.length + 1}`, ...doc };
    row.save = vi.fn(async () => undefined);
    target.push(row);
    return row;
  });
  const movements = {
    find: vi.fn((filter: Record<string, any> = {}) => chain(movementRows.filter((row) => matches(row, filter)))),
    create: vi.fn(async (docs: Array<Record<string, any>>, options?: { session?: unknown }) => {
      expect(options?.session).toBe(session);
      return makeDoc(movementRows, docs, 'movement');
    }),
  };
  const reservationModel = {
    find: vi.fn((filter: Record<string, any> = {}) => chain(reservations.filter((row) => matches(row, filter)))),
    findOne: vi.fn((filter: Record<string, any>) => chain(reservations.find((row) => matches(row, filter)) || null)),
    findById: vi.fn((id: string) => chain(reservations.find((row) => String(row._id) === String(id)) || null)),
    create: vi.fn(async (docs: Array<Record<string, any>>, options?: { session?: unknown }) => { expect(options?.session).toBe(session); return makeDoc(reservations, docs, 'reservation'); }),
  };
  const handoverModel = {
    findOne: vi.fn((filter: Record<string, any>) => chain(handovers.find((row) => matches(row, filter)) || null)),
    findById: vi.fn((id: string) => chain(handovers.find((row) => String(row._id) === String(id)) || null)),
    find: vi.fn((filter: Record<string, any>) => chain(handovers.filter((row) => matches(row, filter)))),
    create: vi.fn(async (docs: Array<Record<string, any>>, options?: { session?: unknown }) => { expect(options?.session).toBe(session); return makeDoc(handovers, docs, 'handover'); }),
  };
  const service = Object.create(PhysicalCashService.prototype) as PhysicalCashService;
  const controlsModel = {
    findOne: vi.fn((filter: Record<string, string>) => chain(filter.scopeKey.startsWith('EMPLOYEE_CASH_SUSPENSION:') && cashControl.cashSuspended ? cashControl : null)),
    findOneAndUpdate: vi.fn(async (filter: Record<string, string>, _update: unknown, options?: { session?: unknown }) => {
      expect(options?.session).toBe(session); cashLimitSequence.push(`LOCK:${filter.scopeKey}`); return { lockVersion: 1 };
    }),
  };
  const settlementModel = { find: vi.fn(() => { cashLimitSequence.push('SETTLEMENT_QUERY'); return chain(settledCashRows); }) };
  Object.assign(service, {
    employees: { findOne: vi.fn(() => chain(employee)), findById: vi.fn(() => chain(employee)), updateOne: vi.fn(async () => ({ matchedCount: 1 })) },
    policies: { findOne: vi.fn(() => ({ sort: () => chain(policy) })) }, movements,
    requests: {}, controls: controlsModel,
    returns: { find: vi.fn((_filter: Record<string, any> = {}) => chain([])) }, pickupReservations: reservationModel,
    handovers: handoverModel, pickups: { findById: vi.fn(() => chain(pickup)), find: vi.fn(() => chain(settledPickups)) },
    settlements: settlementModel, admins: {},
    divisions: { findById: vi.fn(() => chain({ _id: locationId, isActive: true, operationalOwnerDivisionId: locationId })) },
    transactions: { runInTransaction: async (fn: (activeSession: typeof session) => Promise<unknown>) => fn(session) },
    posting: { accountId: vi.fn(async (code: string) => `${code}-id`), post: vi.fn(async (input: Record<string, any>, activeSession: unknown) => {
      expect(activeSession).toBe(session); journals.push(input); return { _id: `journal-${journals.length}` };
    }) },
    audits: { create: vi.fn(async (docs: Array<Record<string, any>>, options?: { session?: unknown }) => { expect(options?.session).toBe(session); audits.push(...docs); return docs; }) },
    outbox: { createEvent: vi.fn(async (type: string, payload: Record<string, unknown>, activeSession: unknown) => { expect(activeSession).toBe(session); outbox.push({ type, payload }); return {}; }) },
  });
  return { service, pickup, reservations, handovers, movementRows, settledCashRows, settledPickups, journals, audits, outbox, movementModel: movements, cashControl, cashLimitSequence };
}

afterEach(() => {
  for (const key of ['ENABLE_PHYSICAL_CASH_CUSTODY', 'P7_ACCOUNTING_MAPPING_APPROVED', 'P7_COMPANY_CASH_ACCOUNT_CODE', 'P7_CASH_TRANSIT_ACCOUNT_CODE',
    'P7_EMPLOYEE_CASH_ACCOUNT_CODE', 'P7_CASH_FUNDING_ACCOUNT_CODE', 'P7_CASH_ACKNOWLEDGMENT_DELIVERY_APPROVED', 'ENABLE_TRANSACTION_AUTHORIZATION',
    'SMS_PROVIDER', 'FAST2SMS_CHANNEL', 'FAST2SMS_ROUTE', 'FAST2SMS_API_KEY']) delete process.env[key];
});

describe('P7.3 pickup cash reservation and acknowledgment lifecycle', () => {
  it('reserves the server amount, authorizes one handover, and idempotently records physical confirmation without marking it paid', async () => {
    setP7(); const h = build();
    const reserved = await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    expect(reserved).toMatchObject({ eligible: true, status: 'ACTIVE', requiredAmountPaise: 15_000, shortfallPaise: 0 });
    expect(h.outbox[0]).toMatchObject({ type: 'physical-cash.pickup-reservation-active', payload: { pickupId, amountPaise: 15_000 } });
    const intent = await h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    expect(intent).toMatchObject({ instructionMayHaveBeenIssued: true, recovered: false });
    const repeatedIntent = await h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    expect(repeatedIntent).toMatchObject({ recovered: true, instructionMayHaveBeenIssued: true,
      handover: { status: 'OUTCOME_UNCERTAIN' } });
    expect(h.audits.at(-1)).toMatchObject({ action: 'PICKUP_CASH_HANDOVER_OUTCOME_UNCERTAIN' });
    expect(h.handovers).toHaveLength(1);
    const handoverId = String((intent.handover as { _id: string })._id);
    const handedOver = await h.service.confirmPickupCashHandover({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId, handoverId, 15_000);
    expect(handedOver).toMatchObject({ status: 'ACKNOWLEDGMENT_PENDING', employeeReportedAmountPaise: 15_000 });
    await expect(h.service.confirmPickupCashHandover({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId, handoverId, 15_000))
      .resolves.toMatchObject({ status: 'ACKNOWLEDGMENT_PENDING' });
    expect(h.reservations[0]).toMatchObject({ status: 'HANDOVER_PENDING', active: true, amountPaise: 15_000 });
  });

  it('returns exact available cash and shortfall while preserving the final summary as a pending estimate', async () => {
    setP7(); const h = build(4_000);
    const result = await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    expect(result).toMatchObject({ eligible: false, status: 'PENDING_ESTIMATE', requiredAmountPaise: 15_000,
      availableAmountPaise: 4_000, shortfallPaise: 11_000, reason: 'INSUFFICIENT_EMPLOYEE_CASH' });
    expect(h.reservations[0]).toMatchObject({ active: false, status: 'PENDING_ESTIMATE' });
    expect(h.journals).toHaveLength(0);
    await expect(h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'INSUFFICIENT_EMPLOYEE_CASH', shortfallPaise: 11_000 }) });
    expect(h.handovers).toHaveLength(0);
  });

  it('releases the old reservation and preserves a new snapshot-bound reservation after a summary revision', async () => {
    setP7(); const h = build();
    await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    (h.pickup as unknown as { summaryVersion: number; confirmation: { summaryHash: string }; totals: { totalAmount: number } }).summaryVersion = 3;
    (h.pickup as unknown as { confirmation: { summaryHash: string } }).confirmation.summaryHash = 'revised-summary-hash';
    (h.pickup as unknown as { totals: { totalAmount: number } }).totals.totalAmount = 20_000;

    const revised = await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    expect(revised).toMatchObject({ eligible: true, status: 'ACTIVE', requiredAmountPaise: 20_000 });
    expect(h.reservations).toHaveLength(2);
    expect(h.reservations[0]).toMatchObject({ status: 'RELEASED', active: false,
      releaseReason: 'Final pickup summary or assignment was revised before handover.' });
    expect(h.reservations[1]).toMatchObject({ status: 'ACTIVE', active: true, summaryVersion: 3,
      summaryHash: 'revised-summary-hash', amountPaise: 20_000 });
  });

  it('releases an uncommitted cash reservation on cancellation but blocks release after a handover instruction', async () => {
    setP7(); const h = build();
    await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    await h.service.releasePickupCashOnCancellation(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    expect(h.reservations[0]).toMatchObject({ status: 'RELEASED', active: false });
    expect(h.audits.at(-1)).toMatchObject({ action: 'PICKUP_CASH_RESERVATION_RELEASED' });

    const second = build();
    await second.service.reservePickupCash(second.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    await second.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    await expect(second.service.releasePickupCashOnCancellation(second.pickup as never,
      { userId: 'employee-user', roles: ['EMPLOYEE'] }, session)).rejects.toThrow(/must be reconciled/);
    expect(second.reservations[0]).toMatchObject({ status: 'ACTIVE', active: true });
  });

  it('includes same-day legacy confirmed customer cash across locations without double-counting a P7 movement', async () => {
    setP7(); const h = build();
    const policy = { revision: 7, active: true, toObject: () => ({ revision: 7, ...limits, customerDailyLimitPaise: 25_000 }) };
    Object.assign(h.service, { policies: { findOne: vi.fn(() => ({ sort: () => chain(policy) })) } });
    const priorPickupId = 'eeeeeeeeeeeeeeeeeeeeeeee';
    h.settledCashRows.push({ pickupId: priorPickupId, amount: 10_000, type: SettlementType.CASH,
      status: 'COMPLETED', payoutStatus: PayoutStatus.CONFIRMED, settledAt: new Date() });
    h.settledPickups.push({ _id: priorPickupId, customerId, assignment: { employeeProfileId: 'ffffffffffffffffffffffff' },
      divisionId: 'ffffffffffffffffffffffff' });
    // The already-settled P7 payment is represented by the movement, so the settlement
    // snapshot must not add it to the daily total a second time.
    h.movementRows.push({ pickupId: 'legacy-funding', divisionId: 'ffffffffffffffffffffffff', businessDate: '2026-11-26',
      type: 'CASH_RECEIPT', amountPaise: 10_000, fromCustody: 'CUSTOMER', toCustody: 'COMPANY' });
    h.movementRows.push({ pickupId: priorPickupId, customerId, employeeProfileId: 'ffffffffffffffffffffffff',
      divisionId: 'ffffffffffffffffffffffff', businessDate: '2026-11-26', type: 'CUSTOMER_CASH_PAYMENT',
      amountPaise: 10_000, fromCustody: 'EMPLOYEE', toCustody: 'CUSTOMER' });

    const result = await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    expect(result).toMatchObject({ eligible: true, status: 'ACTIVE', requiredAmountPaise: 15_000 });
    expect(h.cashLimitSequence.indexOf(`LOCK:CUSTOMER:${customerId}`)).toBeLessThan(h.cashLimitSequence.indexOf('SETTLEMENT_QUERY'));
    expect(h.service['settlements'].find).toHaveBeenCalledWith(expect.objectContaining({
      type: SettlementType.CASH, status: 'COMPLETED', settledAt: expect.objectContaining({ $gte: expect.any(Date), $lt: expect.any(Date) }),
    }));
  });

  it('counts unrepresented legacy employee cash payouts toward that employee daily limit', async () => {
    setP7(); const h = build();
    const policy = { revision: 7, active: true, toObject: () => ({ ...limits, employeeDailySpendLimitPaise: 45_000 }) };
    Object.assign(h.service, { policies: { findOne: vi.fn(() => ({ sort: () => chain(policy) })) } });
    const priorPickupId = 'eeeeeeeeeeeeeeeeeeeeeeee';
    h.settledCashRows.push({ pickupId: priorPickupId, amount: 36_000, type: SettlementType.CASH,
      status: 'COMPLETED', payoutStatus: null, settledAt: new Date() });
    h.settledPickups.push({ _id: priorPickupId, customerId: 'ffffffffffffffffffffffff',
      assignment: { employeeProfileId: employeeId }, divisionId: locationId });

    const result = await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    expect(result).toMatchObject({ eligible: false, status: 'PENDING_ESTIMATE', reason: 'PHYSICAL_CASH_LIMIT_EXCEEDED' });
    expect(h.reservations[0]).toMatchObject({ active: false, status: 'PENDING_ESTIMATE' });
  });

  it('counts an unresolved cash settlement through its live reservation exactly once', async () => {
    setP7(); const h = build();
    const policy = { revision: 7, active: true, toObject: () => ({ ...limits, customerDailyLimitPaise: 25_000 }) };
    Object.assign(h.service, { policies: { findOne: vi.fn(() => ({ sort: () => chain(policy) })) } });
    const priorPickupId = 'eeeeeeeeeeeeeeeeeeeeeeee';
    h.settledCashRows.push({ pickupId: priorPickupId, amount: 10_000, type: SettlementType.CASH,
      status: 'COMPLETED', payoutStatus: PayoutStatus.PENDING_CONFIRMATION, settledAt: new Date() });
    h.settledPickups.push({ _id: priorPickupId, customerId, assignment: { employeeProfileId: 'ffffffffffffffffffffffff' },
      divisionId: 'ffffffffffffffffffffffff' });
    h.reservations.push({ _id: 'reservation-legacy', pickupId: priorPickupId, customerId,
      employeeProfileId: 'ffffffffffffffffffffffff', divisionId: 'ffffffffffffffffffffffff',
      businessDate: '2026-11-26', amountPaise: 10_000, status: 'ACTIVE', active: true });

    const result = await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    expect(result).toMatchObject({ eligible: true, status: 'ACTIVE', requiredAmountPaise: 15_000 });
  });

  it('does not authorize new cash reservations for a suspended employee and audits the suspension control', async () => {
    setP7(); const h = build(); h.cashControl.cashSuspended = true;
    const result = await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    expect(result).toMatchObject({ eligible: false, status: 'PENDING_ESTIMATE', reason: 'EMPLOYEE_CASH_SUSPENDED' });
    expect(h.reservations).toHaveLength(1);
    expect(h.reservations[0]).toMatchObject({ active: false, status: 'PENDING_ESTIMATE' });
    expect(h.journals).toHaveLength(0);

    const suspension = await h.service.setEmployeeCashSuspension({ userId: 'accountant-user', staffRole: 'SUPER_ADMIN' }, employeeId, true, 'Cash count review');
    expect(suspension).toMatchObject({ employeeProfileId: employeeId, suspended: true, reason: 'Cash count review' });
    expect(h.audits.at(-1)).toMatchObject({ action: 'EMPLOYEE_CASH_CUSTODY_SUSPENDED', resource: 'EmployeeCashCustody' });
    expect(h.outbox.at(-1)).toMatchObject({ type: 'employee.cash-custody-restriction-changed',
      payload: { employeeProfileId: employeeId, suspended: true, divisionId: locationId } });
  });

  it('limits employee cash suspension controls to authorized finance staff and their Service Location', async () => {
    setP7(); const h = build();
    await expect(h.service.setEmployeeCashSuspension({ userId: 'yard-user', staffRole: 'YARD_MANAGER' }, employeeId, true, 'Cash review'))
      .rejects.toThrow(/Cash administration permission/);
    Object.assign(h.service, { admins: { findOne: vi.fn(() => chain({ divisionId: locationId })) } });
    await expect(h.service.setEmployeeCashSuspension({ userId: 'accountant-user', staffRole: 'ACCOUNTANT' }, employeeId, true, 'Cash review'))
      .resolves.toMatchObject({ employeeProfileId: employeeId, divisionId: locationId, suspended: true });
    expect(h.audits.at(-1)).toMatchObject({ actorId: 'accountant-user', actorRole: 'ACCOUNTANT', action: 'EMPLOYEE_CASH_CUSTODY_SUSPENDED' });
  });

  it('fails closed before issuing a handover when approved customer acknowledgment delivery is unavailable', async () => {
    setP7(); const h = build(); delete process.env.P7_CASH_ACKNOWLEDGMENT_DELIVERY_APPROVED;
    await expect(h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId))
      .rejects.toThrow(/secure customer cash acknowledgment delivery/);
    expect(h.handovers).toHaveLength(0);
    expect(h.reservations).toHaveLength(0);
  });

  it('fails closed when the generic OTP route cannot deliver the cash-specific acknowledgment text', async () => {
    setP7(); process.env.FAST2SMS_ROUTE = 'otp'; const h = build();
    await expect(h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId))
      .rejects.toThrow(/secure customer cash acknowledgment delivery/);
    expect(h.handovers).toHaveLength(0);
    expect(h.reservations).toHaveLength(0);
  });

  it('disputes a mismatched employee-reported amount and keeps cash reserved', async () => {
    setP7(); const h = build();
    await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    const intent = await h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    const handoverId = String((intent.handover as { _id: string })._id);
    const result = await h.service.confirmPickupCashHandover({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId, handoverId, 14_999);
    expect(result).toMatchObject({ status: 'DISPUTED', employeeReportedAmountPaise: 14_999 });
    expect(h.reservations[0]).toMatchObject({ status: 'DISPUTED', active: true });
    expect(h.journals).toHaveLength(0);
  });

  it('refuses to report handover against a changed pickup snapshot and persists reconciliation state', async () => {
    setP7(); const h = build();
    await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    const intent = await h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    const handoverId = String((intent.handover as { _id: string })._id);
    (h.pickup as unknown as { totals: { totalAmount: number } }).totals.totalAmount = 15_001;
    const result = await h.service.confirmPickupCashHandover({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId, handoverId, 15_000);
    expect(result).toMatchObject({ status: 'RECONCILIATION_REQUIRED' });
    expect(h.reservations[0]).toMatchObject({ status: 'ACTIVE', active: true });
    expect(h.audits.at(-1)).toMatchObject({ action: 'PICKUP_CASH_HANDOVER_RECONCILIATION_REQUIRED' });
    expect(h.journals).toHaveLength(0);
  });

  it('rejects handover confirmation from a user who is no longer the assigned employee', async () => {
    setP7(); const h = build();
    await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    const intent = await h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    const handoverId = String((intent.handover as { _id: string })._id);
    (h.pickup as unknown as { assignment: { employeeProfileId: string } }).assignment.employeeProfileId = 'eeeeeeeeeeeeeeeeeeeeeeee';
    await expect(h.service.confirmPickupCashHandover({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId, handoverId, 15_000))
      .rejects.toThrow(/currently assigned employee/);
    expect(h.handovers[0]).toMatchObject({ status: 'AUTHORIZED' });
    expect(h.reservations[0]).toMatchObject({ status: 'ACTIVE', active: true });
    expect(h.journals).toHaveLength(0);
  });

  it('rejects a pickup whose operational Service Location differs from the assigned employee', async () => {
    setP7(); const h = build();
    (h.pickup as unknown as { divisionId: string }).divisionId = 'ffffffffffffffffffffffff';
    Object.assign(h.service, { divisions: { findById: vi.fn((id: string) => chain({ _id: id,
      isActive: true, operationalOwnerDivisionId: id })) } });
    await expect(h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session))
      .rejects.toThrow(/another Service Location/);
    expect(h.reservations).toHaveLength(0);
    expect(h.handovers).toHaveLength(0);
  });

  it('posts balanced pickup payable clearance and employee custody reduction only after the delivered customer challenge is acknowledged', async () => {
    setP7(); const h = build();
    await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    const intent = await h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    const handoverId = String((intent.handover as { _id: string })._id);
    await h.service.confirmPickupCashHandover({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId, handoverId, 15_000);
    const challengeId = 'eeeeeeeeeeeeeeeeeeeeeeee';
    await h.service.confirmCashAcknowledgmentDelivery(handoverId, challengeId);
    const authorization = { cashReservationId: String(h.reservations[0]!._id), cashHandoverId: handoverId,
      amountPaise: 15_000, summaryHash: 'immutable-summary-hash', employeeProfileId: employeeId, customerId, divisionId: locationId, otpChallengeId: challengeId };
    const settlement = { _id: 'settlement-1', pickupId, type: SettlementType.CASH, amount: 15_000,
      payoutStatus: PayoutStatus.PENDING_CONFIRMATION, save: vi.fn(async () => undefined) } as never;
    await expect(h.service.commitPickupCashSettlement(h.pickup as never, settlement,
      { ...authorization, amountPaise: 15_000 }, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session))
      .resolves.toMatchObject({ journalId: 'journal-1' });
    expect((settlement as { payoutStatus: string }).payoutStatus).toBe(PayoutStatus.CONFIRMED);
    expect(h.journals[0]).toMatchObject({ postingType: 'PICKUP_CUSTOMER_CASH_DISBURSEMENT', divisionId: locationId });
    const lines = h.journals[0]!.lines as Array<{ debitPaise: number; creditPaise: number }>;
    expect(lines.reduce((sum, line) => sum + line.debitPaise, 0)).toBe(15_000);
    expect(lines.reduce((sum, line) => sum + line.creditPaise, 0)).toBe(15_000);
    expect(h.movementRows.at(-1)).toMatchObject({ type: 'CUSTOMER_CASH_PAYMENT', fromCustody: 'EMPLOYEE', toCustody: 'CUSTOMER', amountPaise: 15_000, customerId });
    expect(h.reservations[0]).toMatchObject({ status: 'CONSUMED', active: false });
    expect(h.handovers[0]).toMatchObject({ status: 'ACKNOWLEDGED', customerAcknowledgedAt: expect.any(Date) });
    await expect(h.service.commitPickupCashSettlement(h.pickup as never, settlement,
      { ...authorization, amountPaise: 15_000 }, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session))
      .rejects.toThrow('Cash settlement does not match');
    expect(h.journals).toHaveLength(1);
  });

  it('binds acknowledgment to the delivered OTP challenge and refuses a different or undelivered code', async () => {
    setP7(); const h = build();
    await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    const intent = await h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    const handoverId = String((intent.handover as { _id: string })._id);
    await h.service.confirmPickupCashHandover({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId, handoverId, 15_000);
    const auth = { cashReservationId: String(h.reservations[0]!._id), cashHandoverId: handoverId };
    await expect(h.service.assertCashAcknowledgmentReady(h.pickup as never, auth.cashReservationId, handoverId, session, 'not-delivered'))
      .rejects.toThrow(/delivery confirmation/);
    await h.service.confirmCashAcknowledgmentDelivery(handoverId, 'challenge-one');
    await expect(h.service.assertCashAcknowledgmentReady(h.pickup as never, auth.cashReservationId, handoverId, session, 'challenge-two'))
      .rejects.toThrow(/delivery confirmation/);
    await expect(h.service.assertCashAcknowledgmentReady(h.pickup as never, auth.cashReservationId, handoverId, session, 'challenge-one'))
      .resolves.toBeDefined();
  });

  it('keeps an issued handover on the protected recovery path after the new-custody rollout flag is disabled', async () => {
    setP7(); const h = build();
    await h.service.reservePickupCash(h.pickup as never, { userId: 'employee-user', roles: ['EMPLOYEE'] }, session);
    const intent = await h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    const handoverId = String((intent.handover as { _id: string })._id);
    await h.service.confirmPickupCashHandover({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId, handoverId, 15_000);
    setP7(false);

    const eligibility = await h.service.getPickupCashEligibility({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    expect(eligibility).toMatchObject({ enabled: false, status: 'RECOVERY_REQUIRED', eligible: true,
      requiredAmountPaise: 15_000, paymentMethod: 'CASH' });
    const recovered = await h.service.createPickupCashHandoverIntent({ userId: 'employee-user', roles: ['EMPLOYEE'] }, pickupId);
    expect(recovered).toMatchObject({ recovered: true, instructionMayHaveBeenIssued: true,
      handover: { status: 'ACKNOWLEDGMENT_PENDING' } });
    expect(h.journals).toHaveLength(0);
    expect(h.reservations[0]).toMatchObject({ status: 'HANDOVER_PENDING', active: true });
    expect(h.handovers).toHaveLength(1);
  });
});
