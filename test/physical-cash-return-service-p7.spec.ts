import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhysicalCashService } from '../src/modules/operations/physical-cash.service.js';

const session = { id: 'mock-session' } as never;
const locationId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
type CashRow = {
  _id: string; idempotencyKey?: string; employeeProfileId: string; divisionId: string; amountPaise: number;
  requestedBy: string; status: string; reason: string; [key: string]: unknown;
  save: () => Promise<void>;
};
const query = <T>(value: T) => ({ session: () => query(value), sort: () => query(value), limit: () => query(value), lean: () => query(value), exec: async () => value });

function configure() {
  process.env.ENABLE_PHYSICAL_CASH_CUSTODY = 'true';
  process.env.P7_ACCOUNTING_MAPPING_APPROVED = 'true';
  process.env.P7_COMPANY_CASH_ACCOUNT_CODE = 'company-cash';
  process.env.P7_CASH_TRANSIT_ACCOUNT_CODE = 'transit';
  process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE = 'employee-cash';
  process.env.P7_CASH_FUNDING_ACCOUNT_CODE = 'funding';
}

function build(options: { custodyPaise?: number; seedReturn?: boolean } = {}) {
  const employee = { _id: 'employee-profile', userId: 'employee-user', divisionId: locationId, status: 'APPROVED' };
  const policy = { revision: 1, toObject: () => ({ revision: 1, companyExposureLimitPaise: 20000, locationExposureLimitPaise: 20000, employeeCustodyLimitPaise: 10000,
    employeeDailySpendLimitPaise: 10000, perPickupLimitPaise: 5000, customerDailyLimitPaise: 5000, approvalThresholdPaise: 2000, maxUnresolvedExposurePaise: 10000 }) };
  const makeRow = (input: Partial<CashRow> = {}): CashRow => ({
    _id: 'return-1', employeeProfileId: employee._id, divisionId: locationId, amountPaise: 2500, requestedBy: employee.userId,
    status: 'REQUESTED', reason: 'unused field cash', save: vi.fn(async () => undefined), ...input,
  });
  const returnRows: CashRow[] = options.seedReturn ? [makeRow({ status: 'REQUESTED' })] : [];
  const movements: Array<Record<string, unknown>> = options.custodyPaise ? [{ amountPaise: options.custodyPaise, fromCustody: 'COMPANY', toCustody: 'EMPLOYEE' }] : [];
  const journalCalls: Array<Record<string, unknown>> = [];
  const journalSessions: unknown[] = [];
  const auditCalls: Array<Record<string, unknown>> = [];
  const auditSessions: unknown[] = [];
  const movementSessions: unknown[] = [];
  const returnSessions: unknown[] = [];
  const stores: Array<unknown[]> = [returnRows, movements, journalCalls, auditCalls];
  const movementModel = {
    find: vi.fn(() => query(movements)),
    create: vi.fn(async (docs: Array<Record<string, unknown>>, options?: { session?: unknown }) => {
      movementSessions.push(options?.session);
      const inserted = docs.map((doc, index) => ({ _id: `movement-${movements.length + index + 1}`, ...doc }));
      movements.push(...inserted);
      return inserted;
    }),
  };
  const returnModel = {
    findOne: vi.fn((filter: Record<string, unknown>) => query(returnRows.find((row) => row.idempotencyKey === filter.idempotencyKey) ?? null)),
    findById: vi.fn((id: string) => query(returnRows.find((row) => row._id === id) ?? null)),
    create: vi.fn(async (docs: Array<Record<string, unknown>>, options?: { session?: unknown }) => {
      returnSessions.push(options?.session);
      const inserted = docs.map((doc, index) => makeRow({ ...doc, _id: `return-${returnRows.length + index + 1}` } as Partial<CashRow>));
      returnRows.push(...inserted);
      return inserted;
    }),
    find: vi.fn((filter: Record<string, unknown>) => ({
      session: () => ({ lean: () => ({ exec: async () => returnRows.filter((row) =>
        row.employeeProfileId === filter.employeeProfileId && row.divisionId === filter.divisionId
        && ((filter.status as { $in?: string[] } | undefined)?.$in?.includes(row.status) ?? true)) }) }),
      sort: () => ({ limit: () => ({ lean: () => ({ exec: async () => returnRows }) }) }),
    })),
  };
  const service = Object.create(PhysicalCashService.prototype) as PhysicalCashService;
  Object.assign(service, {
    employees: { findOne: vi.fn(() => query(employee)) },
    policies: { findOne: vi.fn(() => ({ sort: () => ({ session: () => ({ exec: async () => policy }) }) })) },
    movements: movementModel,
    requests: {},
    controls: { findOneAndUpdate: vi.fn(async () => ({ lockVersion: 1 })) },
    returns: returnModel,
    pickupReservations: { find: vi.fn(() => query([])) },
    admins: {}, divisions: {},
    transactions: { runInTransaction: async (fn: (s: typeof session) => Promise<unknown>) => {
      const snapshots = stores.map((store) => [...store]);
      const rowSnapshots = returnRows.map((row) => [row, { ...row }] as const);
      try { return await fn(session); }
      catch (error) {
        stores.forEach((store, index) => { store.splice(0, store.length, ...snapshots[index]!); });
        rowSnapshots.forEach(([row, snapshot]) => {
          Object.keys(row).forEach((key) => { delete row[key]; });
          Object.assign(row, snapshot);
        });
        throw error;
      }
    } },
    posting: { accountId: vi.fn(async (code: string) => `${code}-id`), post: vi.fn(async (input: Record<string, unknown>, postingSession?: unknown) => { journalCalls.push(input); journalSessions.push(postingSession); return { _id: `journal-${journalCalls.length}` }; }) },
    audits: { create: vi.fn(async (docs: Array<Record<string, unknown>>, options?: { session?: unknown }) => { auditCalls.push(...docs); auditSessions.push(options?.session); return docs; }) },
  });
  return { service, returnRows, movements, journalCalls, journalSessions, auditCalls, auditSessions, movementSessions, returnSessions, returnModel };
}

afterEach(() => { for (const key of ['ENABLE_PHYSICAL_CASH_CUSTODY', 'P7_ACCOUNTING_MAPPING_APPROVED', 'P7_COMPANY_CASH_ACCOUNT_CODE', 'P7_CASH_TRANSIT_ACCOUNT_CODE', 'P7_EMPLOYEE_CASH_ACCOUNT_CODE', 'P7_CASH_FUNDING_ACCOUNT_CODE']) delete process.env[key]; });

describe('P7.2 cash return service lifecycle', () => {
  it('persists request, handover to transit, then custodian receipt and balanced postings', async () => {
    configure();
    const h = build({ custodyPaise: 5000 });
    const requestResult = await h.service.requestReturn({ userId: 'employee-user', roles: ['EMPLOYEE'] }, { amountPaise: 2500, idempotencyKey: 'return-key', reason: 'unused field cash' });
    const row = requestResult as CashRow;
    expect(row).toMatchObject({ status: 'REQUESTED', amountPaise: 2500, policyRevision: 1 });
    row.status = 'APPROVED'; // represents an authorized decision already persisted on the test fixture
    await h.service.handoverReturn({ userId: 'employee-user', roles: ['EMPLOYEE'] }, row._id, 'handover-evidence');
    expect(row).toMatchObject({ status: 'HANDOVER_PENDING', evidenceReference: 'handover-evidence', handedOverAt: expect.any(Date) });
    expect(h.movements).toHaveLength(2);
    expect(h.movements[1]).toMatchObject({ fromCustody: 'EMPLOYEE', toCustody: 'IN_TRANSIT', amountPaise: 2500 });
    await h.service.handoverReturn({ userId: 'employee-user', roles: ['EMPLOYEE'] }, row._id, 'duplicate-handover');
    expect(h.movements).toHaveLength(2);
    expect(h.journalCalls).toHaveLength(1);
    await h.service.acknowledgeReturn({ userId: 'custodian-user', staffRole: 'SUPER_ADMIN' }, row._id, 2500);
    await h.service.acknowledgeReturn({ userId: 'custodian-user', staffRole: 'SUPER_ADMIN' }, row._id, 2500);
    expect(row).toMatchObject({ status: 'COMPLETED', receivingCustodianId: 'custodian-user', receivedAt: expect.any(Date) });
    expect(h.movements).toHaveLength(3);
    expect(h.movements[2]).toMatchObject({ fromCustody: 'IN_TRANSIT', toCustody: 'COMPANY', amountPaise: 2500 });
    expect(h.journalCalls).toHaveLength(2);
    for (const posting of h.journalCalls as Array<{ lines: Array<{ debitPaise: number; creditPaise: number }> }>) {
      expect(posting.lines.reduce((n, line) => n + line.debitPaise, 0)).toBe(2500);
      expect(posting.lines.reduce((n, line) => n + line.creditPaise, 0)).toBe(2500);
    }
    expect(h.journalSessions).toEqual([session, session]);
    expect(h.movementSessions).toEqual([session, session]);
    expect(h.returnSessions).toEqual([session]);
    expect(h.auditSessions).toEqual([session, session, session]);
    expect(h.auditCalls.map((entry) => entry.resource)).toEqual(['CashReturn', 'CashReturn', 'CashReturn']);
    expect(h.journalCalls.map((entry) => [entry.sourceType, entry.sourceId, entry.divisionId])).toEqual([
      ['PHYSICAL_CASH_RETURN', row._id, locationId], ['PHYSICAL_CASH_RETURN', row._id, locationId],
    ]);
    expect(h.returnModel.create).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ session, ordered: true }));
  });

  it('reserves return cash, replays the same idempotency key and rejects conflicting retries or overspending', async () => {
    configure();
    const h = build({ custodyPaise: 5000 });
    const actor = { userId: 'employee-user', roles: ['EMPLOYEE'] };
    const input = { amountPaise: 3000, idempotencyKey: 'return-key', reason: 'unused float' };
    const first = await h.service.requestReturn(actor, input);
    await expect(h.service.requestReturn(actor, { ...input, idempotencyKey: ' return-key ' })).resolves.toBe(first);
    await expect(h.service.requestReturn(actor, { ...input, amountPaise: 2500 })).rejects.toThrow('idempotency key conflicts');
    await expect(h.service.requestReturn(actor, { amountPaise: 2501, idempotencyKey: 'too-much', reason: 'another return' })).rejects.toThrow('exceeds unreserved');
    expect(h.returnRows).toHaveLength(1);
  });

  it('cancels only before physical handover and frees the return reservation', async () => {
    configure();
    const h = build({ custodyPaise: 5000 });
    const actor = { userId: 'employee-user', roles: ['EMPLOYEE'] };
    const row = await h.service.requestReturn(actor, { amountPaise: 3000, idempotencyKey: 'cancel-me', reason: 'cash unused' }) as CashRow;
    await h.service.cancelReturn(actor, row._id, 'request no longer needed');
    expect(row).toMatchObject({ status: 'CANCELLED', cancellationReason: 'request no longer needed', cancelledAt: expect.any(Date), reason: 'cash unused' });
    await expect(h.service.requestReturn(actor, { amountPaise: 4000, idempotencyKey: 'available-again', reason: 'unused cash' })).resolves.toMatchObject({ status: 'REQUESTED' });

    const handedOver = await h.service.requestReturn(actor, { amountPaise: 500, idempotencyKey: 'handed-over', reason: 'unused cash' }) as CashRow;
    handedOver.status = 'HANDOVER_PENDING';
    await expect(h.service.cancelReturn(actor, handedOver._id, 'cancel after handover')).rejects.toThrow('physically handed-over return cannot be cancelled');
  });

  it('records a mismatched physical receipt as a dispute without changing requested amount or posting receipt', async () => {
    configure();
    const h = build({ seedReturn: true });
    const row = h.returnRows[0]!;
    row.status = 'HANDOVER_PENDING';
    await h.service.acknowledgeReturn({ userId: 'custodian-user', staffRole: 'SUPER_ADMIN' }, row._id, 2400);
    expect(row).toMatchObject({ status: 'DISPUTED', amountPaise: 2500, disputedReceivedPaise: 2400, disputedAt: expect.any(Date) });
    expect(h.journalCalls).toHaveLength(0);
    expect(h.movements).toHaveLength(0);
  });

  it('rejects self receipt, wrong employee ownership, disabled new requests and missing mapping', async () => {
    configure();
    const h = build({ seedReturn: true, custodyPaise: 5000 });
    const row = h.returnRows[0]!;
    row.status = 'HANDOVER_PENDING';
    await expect(h.service.acknowledgeReturn({ userId: 'employee-user', staffRole: 'SUPER_ADMIN' }, row._id, 2500)).rejects.toThrow('cannot confirm receipt');
    row.employeeProfileId = 'different-profile';
    await expect(h.service.handoverReturn({ userId: 'employee-user', roles: ['EMPLOYEE'] }, row._id, 'proof')).rejects.toThrow('does not belong');
    row.employeeProfileId = 'employee-profile';
    row.divisionId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    await expect(h.service.handoverReturn({ userId: 'employee-user', roles: ['EMPLOYEE'] }, row._id, 'proof')).rejects.toThrow('does not belong');
    row.divisionId = locationId;
    process.env.ENABLE_PHYSICAL_CASH_CUSTODY = 'false';
    await expect(h.service.requestReturn({ userId: 'employee-user' }, { amountPaise: 100, idempotencyKey: 'disabled', reason: 'disabled test' })).rejects.toThrow('not enabled');
    process.env.ENABLE_PHYSICAL_CASH_CUSTODY = 'true';
    process.env.P7_ACCOUNTING_MAPPING_APPROVED = 'false';
    row.status = 'APPROVED';
    await expect(h.service.handoverReturn({ userId: 'employee-user', roles: ['EMPLOYEE'] }, row._id, 'proof')).rejects.toThrow('account mapping');
    expect(row.status).toBe('APPROVED');
    expect(h.journalCalls).toHaveLength(0);
  });

  it('rejects Accountant return listing and acknowledgment outside the assigned Service Location', async () => {
    configure();
    const h = build({ seedReturn: true });
    const otherLocation = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    const scopedQuery = (value: unknown) => ({ session: () => ({ lean: () => ({ exec: async () => value }) }) });
    Object.assign(h.service, {
      admins: { findOne: vi.fn(() => scopedQuery({ divisionId: otherLocation })) },
      divisions: { findById: vi.fn((id: string) => scopedQuery({ _id: id, isActive: true })) },
    });
    await expect(h.service.listReturns({ userId: 'accountant-user', staffRole: 'ACCOUNTANT' }, locationId)).rejects.toThrow('outside the assigned Service Location');
    await expect(h.service.acknowledgeReturn({ userId: 'accountant-user', staffRole: 'ACCOUNTANT' }, h.returnRows[0]!._id, 2500)).rejects.toThrow('outside the assigned Service Location');
    expect(h.journalCalls).toHaveLength(0);
  });

  it('allows safe completion of approved unresolved handover after new custody operations are disabled', async () => {
    configure();
    const h = build({ seedReturn: true });
    const row = h.returnRows[0]!;
    row.status = 'APPROVED';
    process.env.ENABLE_PHYSICAL_CASH_CUSTODY = 'false';
    await h.service.handoverReturn({ userId: 'employee-user', roles: ['EMPLOYEE'] }, row._id, 'recovery-handover');
    expect(row.status).toBe('HANDOVER_PENDING');
    await h.service.acknowledgeReturn({ userId: 'custodian-user', staffRole: 'SUPER_ADMIN' }, row._id, 2500);
    expect(row.status).toBe('COMPLETED');
    expect(h.journalCalls).toHaveLength(2);
  });

  it('rolls mocked transaction state back after a posting error and permits a clean retry', async () => {
    configure();
    const h = build({ seedReturn: true });
    const row = h.returnRows[0]!;
    row.status = 'HANDOVER_PENDING';
    const failPosting = h.journalCalls.push.bind(h.journalCalls);
    h.journalCalls.push = ((..._args: Array<Record<string, unknown>>) => { throw new Error('posting failure'); }) as typeof h.journalCalls.push;
    await expect(h.service.acknowledgeReturn({ userId: 'custodian-user', staffRole: 'SUPER_ADMIN' }, row._id, 2500)).rejects.toThrow('posting failure');
    expect(row.status).toBe('HANDOVER_PENDING');
    expect(h.movements).toHaveLength(0);
    expect(h.journalCalls).toHaveLength(0);
    h.journalCalls.push = failPosting;
    await expect(h.service.acknowledgeReturn({ userId: 'custodian-user', staffRole: 'SUPER_ADMIN' }, row._id, 2500)).resolves.toMatchObject({ status: 'COMPLETED' });
    expect(h.movements).toHaveLength(1);
  });
});
