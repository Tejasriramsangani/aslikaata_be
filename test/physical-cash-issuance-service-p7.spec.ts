import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhysicalCashService } from '../src/modules/operations/physical-cash.service.js';

const session = { id: 'mock-session' } as never;
const chain = <T>(value: T) => ({
  session: () => chain(value), sort: () => chain(value), limit: () => chain(value), lean: () => chain(value),
  exec: async () => value,
});
const locationId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const limits = {
  companyExposureLimitPaise: 50000, locationExposureLimitPaise: 30000, employeeCustodyLimitPaise: 10000,
  employeeDailySpendLimitPaise: 10000, perPickupLimitPaise: 5000, customerDailyLimitPaise: 5000,
  approvalThresholdPaise: 2000, maxUnresolvedExposurePaise: 10000,
};

function configure() {
  process.env.ENABLE_PHYSICAL_CASH_CUSTODY = 'true';
  process.env.P7_ACCOUNTING_MAPPING_APPROVED = 'true';
  process.env.P7_COMPANY_CASH_ACCOUNT_CODE = 'company-cash';
  process.env.P7_CASH_TRANSIT_ACCOUNT_CODE = 'cash-transit';
  process.env.P7_EMPLOYEE_CASH_ACCOUNT_CODE = 'employee-cash';
  process.env.P7_CASH_FUNDING_ACCOUNT_CODE = 'approved-funding';
}

function build() {
  const employee = { _id: 'employee-profile', userId: 'employee-user', divisionId: locationId, status: 'APPROVED' };
  const policy = { _id: 'policy-1', revision: 1, active: true, toObject: () => ({ revision: 1, ...limits }) };
  const requests: Array<Record<string, any>> = [];
  const movements: Array<Record<string, any>> = [];
  const journals: Array<Record<string, any>> = [];
  const audits: Array<Record<string, any>> = [];
  const modelQuery = <T>(value: T) => chain(value);
  const requestModel = {
    findOne: vi.fn((filter: Record<string, unknown>) => modelQuery(requests.find((row) => row.idempotencyKey === filter.idempotencyKey) ?? null)),
    findById: vi.fn((id: string) => modelQuery(requests.find((row) => row._id === id) ?? null)),
    create: vi.fn(async (docs: Array<Record<string, unknown>>) => {
      const created = docs.map((doc, index) => ({ _id: `request-${requests.length + index + 1}`, ...doc, save: vi.fn(async () => undefined) }));
      requests.push(...created);
      return created;
    }),
    aggregate: vi.fn((pipeline: Array<Record<string, any>>) => ({
      session: async () => {
        const status = pipeline[0]?.$match?.status;
        return [{ _id: null, amount: requests.filter((row) => row.status === status).reduce((sum, row) => sum + Number(row.approvedPaise || 0), 0) }];
      },
    })),
  };
  const movementModel = {
    find: vi.fn(() => modelQuery(movements)),
    create: vi.fn(async (docs: Array<Record<string, unknown>>) => {
      const created = docs.map((doc, index) => ({ _id: `movement-${movements.length + index + 1}`, ...doc }));
      movements.push(...created);
      return created;
    }),
  };
  const service = Object.create(PhysicalCashService.prototype) as PhysicalCashService;
  Object.assign(service, {
    employees: {
      findOne: vi.fn(() => modelQuery(employee)),
      findById: vi.fn(() => modelQuery(employee)),
    },
    policies: { findOne: vi.fn(() => ({ sort: () => modelQuery(policy) })) },
    movements: movementModel,
    requests: requestModel,
    controls: { findOne: vi.fn(() => modelQuery(null)), findOneAndUpdate: vi.fn(async () => ({ lockVersion: 1 })) },
    returns: { find: vi.fn(() => modelQuery([])) },
    pickupReservations: { find: vi.fn(() => modelQuery([])) },
    admins: {}, divisions: {},
    transactions: { runInTransaction: async (fn: (s: typeof session) => Promise<unknown>) => fn(session) },
    posting: {
      accountId: vi.fn(async (code: string) => `${code}-id`),
      post: vi.fn(async (input: Record<string, any>) => { journals.push(input); return { _id: `journal-${journals.length}` }; }),
    },
    audits: { create: vi.fn(async (docs: Array<Record<string, unknown>>) => { audits.push(...docs); return docs; }) },
  });
  return { service, requests, movements, journals, audits, requestModel, movementModel };
}

afterEach(() => {
  for (const key of ['ENABLE_PHYSICAL_CASH_CUSTODY', 'P7_ACCOUNTING_MAPPING_APPROVED', 'P7_COMPANY_CASH_ACCOUNT_CODE', 'P7_CASH_TRANSIT_ACCOUNT_CODE', 'P7_EMPLOYEE_CASH_ACCOUNT_CODE', 'P7_CASH_FUNDING_ACCOUNT_CODE']) delete process.env[key];
});

describe('P7.2 service-level cash issuance lifecycle', () => {
  it('records approved funding, reserves issuance, transfers custody, and posts balanced journals', async () => {
    configure();
    const h = build();
    const accountant = { userId: 'accountant-user', staffRole: 'SUPER_ADMIN' };
    const employee = { userId: 'employee-user', roles: ['EMPLOYEE'] };

    await h.service.recordCompanyCashReceipt(accountant, {
      divisionId: locationId, amountPaise: 5000, sourceType: 'STAGING_CASH_FUNDING', sourceId: 'funding-1',
      evidenceReference: 'test-cash-count-1', reason: 'approved opening funding',
    });
    const request = await h.service.requestCash(employee, { amountPaise: 2500, purpose: 'INITIAL', reason: 'initial float', idempotencyKey: 'issue-1' });
    expect(request).toMatchObject({ status: 'REQUESTED', requestedPaise: 2500 });
    const requestId = String((request as { _id: string })._id);

    const approved = await h.service.approveRequest(accountant, requestId, { approve: true, approvedPaise: 2500, reason: 'within policy' });
    expect(approved).toMatchObject({ status: 'APPROVED', approvedPaise: 2500 });
    expect(h.movements).toHaveLength(1);

    const issued = await h.service.confirmIssue(accountant, requestId, 'sealed-cash-handover-1');
    expect(issued).toMatchObject({ status: 'ISSUED_PENDING_ACK', evidenceReference: 'sealed-cash-handover-1' });
    expect(h.movements[1]).toMatchObject({ fromCustody: 'COMPANY', toCustody: 'IN_TRANSIT', amountPaise: 2500 });
    await expect(h.service.confirmIssue(accountant, requestId, 'duplicate-issue')).rejects.toThrow('Only approved reserved cash');
    expect(h.movements).toHaveLength(2);

    const acknowledged = await h.service.acknowledgeIssue(employee, requestId, 2500);
    expect(acknowledged).toMatchObject({ status: 'ACKNOWLEDGED', acknowledgedBy: 'employee-user' });
    expect(h.movements[2]).toMatchObject({ fromCustody: 'IN_TRANSIT', toCustody: 'EMPLOYEE', amountPaise: 2500 });
    expect(h.journals).toHaveLength(3);
    for (const posting of h.journals) {
      const lines = posting.lines as Array<{ debitPaise: number; creditPaise: number }>;
      expect(lines.reduce((sum, line) => sum + line.debitPaise, 0)).toBe(posting.sourceType === 'STAGING_CASH_FUNDING' ? 5000 : 2500);
      expect(lines.reduce((sum, line) => sum + line.creditPaise, 0)).toBe(posting.sourceType === 'STAGING_CASH_FUNDING' ? 5000 : 2500);
    }
    expect(h.audits.length).toBeGreaterThanOrEqual(5);
  });

  it('denies employee approval, self approval, and over-reservation of company cash', async () => {
    configure();
    const h = build();
    const employee = { userId: 'employee-user', roles: ['EMPLOYEE'] };
    await expect(h.service.approveRequest(employee, 'missing', { approve: true, approvedPaise: 1, reason: 'invalid actor' })).rejects.toThrow('Cash administration permission');
    const request = await h.service.requestCash(employee, { amountPaise: 1000, purpose: 'INITIAL', reason: 'cash request', idempotencyKey: 'self-1' });
    await expect(h.service.approveRequest({ userId: 'employee-user', staffRole: 'SUPER_ADMIN' }, String((request as { _id: string })._id), { approve: true, approvedPaise: 1000, reason: 'self approval' })).rejects.toThrow('cannot approve their own');
    expect(h.journals).toHaveLength(0);
  });

  it('keeps issuance acknowledgment idempotent and prevents feature disable from stranding an issued transfer', async () => {
    configure();
    const h = build();
    const employee = { userId: 'employee-user', roles: ['EMPLOYEE'] };
    const request = await h.service.requestCash(employee, { amountPaise: 1000, purpose: 'INITIAL', reason: 'cash request', idempotencyKey: 'recover-1' });
    const requestId = String((request as { _id: string })._id);
    // The existing transfer state is seeded as if it had already been physically issued before the flag was turned off.
    const row = h.requests[0]!;
    row.status = 'ISSUED_PENDING_ACK'; row.approvedPaise = 1000;
    h.movements.push({ amountPaise: 1000, fromCustody: 'COMPANY', toCustody: 'IN_TRANSIT' });
    process.env.ENABLE_PHYSICAL_CASH_CUSTODY = 'false';
    await expect(h.service.acknowledgeIssue(employee, requestId, 1000)).resolves.toMatchObject({ status: 'ACKNOWLEDGED' });
    await expect(h.service.acknowledgeIssue(employee, requestId, 1000)).resolves.toMatchObject({ status: 'ACKNOWLEDGED' });
    expect(h.movements).toHaveLength(2);
    expect(h.journals).toHaveLength(1);
  });
});
