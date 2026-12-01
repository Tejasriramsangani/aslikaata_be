import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CashReconciliationService } from '../src/modules/operations/cash-reconciliation.service.js';
import { validateJournal } from '../src/modules/finance/financial-journal.js';

const location = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const employeeId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const date = '2026-11-26';
const session = { id: 'p7.4-test' } as never;
const employee = { _id: employeeId, userId: 'employee-user', divisionId: location, status: 'APPROVED' };
const actor = { userId: 'employee-user' };
const reviewer = { userId: 'accountant-user', staffRole: 'ACCOUNTANT' };
beforeEach(() => { vi.stubEnv('ENABLE_PHYSICAL_CASH_CUSTODY', 'true'); vi.stubEnv('ENABLE_CASH_RECONCILIATION', 'true'); });
afterEach(() => vi.unstubAllEnvs());
const query = <T>(value: T) => ({ session: () => query(value), lean: () => query(value), sort: () => query(value),
  select: () => query(value), limit: () => query(value), skip: () => query(value), exec: async () => value });
const movement = (key: string, when: string, amount: number, from: string, to: string, type: string) =>
  ({ _id: key, divisionId: location, employeeProfileId: employeeId, occurredAt: new Date(when),
    amountPaise: amount, fromCustody: from, toCustody: to, type });

function fixture() {
  const movements = [
    movement('overnight', '2026-11-24T12:00:00Z', 20_000, 'IN_TRANSIT', 'EMPLOYEE', 'ISSUANCE'),
    movement('top-up', '2026-11-26T08:00:00Z', 5_000, 'IN_TRANSIT', 'EMPLOYEE', 'TOP_UP'),
    movement('customer', '2026-11-26T09:00:00Z', 3_000, 'EMPLOYEE', 'CUSTOMER', 'CUSTOMER_CASH_PAYMENT'),
    movement('return', '2026-11-26T10:00:00Z', 2_000, 'EMPLOYEE', 'IN_TRANSIT', 'CASH_RETURN'),
  ];
  const reservations: Array<Record<string, unknown>> = [];
  const issuances: Array<Record<string, unknown>> = [];
  const returns: Array<Record<string, unknown>> = [];
  const handovers: Array<Record<string, unknown>> = [];
  const counts: Array<Record<string, any>> = [];
  const corrections: Array<Record<string, any>> = [];
  const approvedPolicies: Array<Record<string, any>> = [];
  const journals: Array<Record<string, any>> = [];
  const audits: Array<Record<string, unknown>> = [];
  const outbox: Array<Record<string, unknown>> = [];
  const countModel = {
    findOne: vi.fn((filter: Record<string, string>) => query(counts.filter(row => row.scopeKey === filter.scopeKey || row.idempotencyKey === filter.idempotencyKey).at(-1) || null)),
    findById: vi.fn((id: string) => query(counts.find(row => row._id === id) || null)),
    find: vi.fn((filter: Record<string, string>) => query(counts.filter(row => filter.scopeKey
      ? row.scopeKey === filter.scopeKey : row.employeeProfileId === filter.employeeProfileId && row.divisionId === filter.divisionId))),
    countDocuments: vi.fn((filter: Record<string, string>) => query(counts.filter(row => row.divisionId === filter.divisionId).length)),
    create: vi.fn(async (docs: Array<Record<string, any>>, options: { session: unknown; ordered: boolean }) => {
      expect(options).toEqual({ session, ordered: true });
      return docs.map(doc => { const row = { ...doc, _id: `count-${counts.length + 1}`, save: vi.fn(async () => undefined) }; counts.push(row); return row; });
    }),
  };
  const service = Object.create(CashReconciliationService.prototype) as CashReconciliationService;
  Object.assign(service, {
    counts: countModel,
    movements: { find: vi.fn((filter: Record<string, string>) => query(movements.filter(row => row.divisionId === filter.divisionId &&
      (!filter.employeeProfileId || row.employeeProfileId === filter.employeeProfileId)))),
    create: vi.fn(async (docs: Array<Record<string, unknown>>, options: { session: unknown; ordered: boolean }) => {
      expect(options).toEqual({ session, ordered: true });
      const rows = docs.map(doc => ({ ...doc, _id: `correction-movement-${movements.length + 1}` }));
      movements.push(...rows as typeof movements); return rows;
    }) },
    reservations: { find: vi.fn(() => query(reservations)) },
    issuances: { find: vi.fn(() => query(issuances)) },
    returns: { find: vi.fn(() => query(returns)) },
    handovers: { find: vi.fn(() => query(handovers)) },
    policies: { findOne: vi.fn(() => query({ reconciliationRequired: false })) },
    discrepancyPolicies: { findOne: vi.fn(() => query(approvedPolicies.at(-1) || null)),
      create: vi.fn(async (docs: Array<Record<string, unknown>>, options: { session: unknown; ordered: boolean }) => {
        expect(options).toEqual({ session, ordered: true });
        const rows = docs.map(doc => ({ ...doc, _id: `policy-${approvedPolicies.length + 1}` }));
        approvedPolicies.push(...rows); return rows;
      }) },
    corrections: { findOne: vi.fn((filter: { $or?: Array<Record<string, string>>; reconciliationId?: string }) =>
      query(corrections.find(row => row.reconciliationId === filter.reconciliationId
        || filter.$or?.some(term => term.reconciliationId === row.reconciliationId || term.idempotencyKey === row.idempotencyKey)) || null)),
    create: vi.fn(async (docs: Array<Record<string, unknown>>, options: { session: unknown; ordered: boolean }) => {
      expect(options).toEqual({ session, ordered: true });
      const rows = docs.map(doc => ({ ...doc, _id: `correction-${corrections.length + 1}` }));
      corrections.push(...rows); return rows;
    }) },
    posting: { accountId: vi.fn(async (code: string, divisionId: string, active: unknown) => {
      expect(divisionId).toBe(location); expect(active).toBe(session); return `account:${code}`;
    }), post: vi.fn(async (input: Record<string, any>, active: unknown) => {
      expect(active).toBe(session); validateJournal(input as Parameters<typeof validateJournal>[0]);
      const row = { ...input, _id: `journal-${journals.length + 1}` }; journals.push(row); return row;
    }) },
    controls: { findOneAndUpdate: vi.fn(async (_filter: unknown, _change: unknown, options: { session: unknown }) => {
      expect(options.session).toBe(session); return { lockVersion: 1 };
    }) },
    employees: { findOne: vi.fn((filter: Record<string, string>) => query(filter.userId === employee.userId ? employee : null)), findById: vi.fn(() => query(employee)),
      updateOne: vi.fn(async () => ({ matchedCount: 1 })) },
    admins: { findOne: vi.fn(() => query({ divisionId: location })) },
    divisions: { findById: vi.fn((value: string) => query({ _id: value, isActive: true, operationalOwnerDivisionId: value })) },
    audits: { create: vi.fn(async (docs: Array<Record<string, unknown>>, options: { session: unknown }) => {
      expect(options.session).toBe(session); audits.push(...docs); return docs;
    }), findOne: vi.fn((filter: Record<string, unknown>) => query(audits.find(row => row.resourceId === filter.resourceId
      && (row.metadata as Record<string, unknown>)?.idempotencyKey === filter['metadata.idempotencyKey']) || null)),
    find: vi.fn((filter: Record<string, unknown>) => query(audits.filter(row => row.resourceId === filter.resourceId
      && ['CASH_EMPLOYEE_EXPLANATION', 'CASH_REVIEWER_INVESTIGATION'].includes(String(row.action))))) },
    transactions: { runInTransaction: async (operation: (active: typeof session) => Promise<unknown>) => operation(session) },
    outbox: { createEvent: vi.fn(async (type: string, payload: Record<string, unknown>, active: unknown) => {
      expect(active).toBe(session); outbox.push({ type, payload });
    }) },
  });
  return { service, counts, corrections, approvedPolicies, journals, movements, reservations, issuances, returns, handovers, audits, outbox };
}
function approveTestMapping(f: ReturnType<typeof fixture>) {
  vi.stubEnv('P7_ACCOUNTING_MAPPING_APPROVED', 'true');
  vi.stubEnv('P7_EMPLOYEE_CASH_ACCOUNT_CODE', 'EMPLOYEE_CASH');
  vi.stubEnv('P7_COMPANY_CASH_ACCOUNT_CODE', 'COMPANY_CASH');
  f.approvedPolicies.push({ _id: 'approved-policy-1', divisionId: location, version: 1,
    approvedBy: 'policy-approver', approvedAt: new Date(), effectiveAt: new Date('2026-11-25T00:00:00Z'),
    treatments: [
      { kind: 'EMPLOYEE_SHORTAGE', debitAccountCode: 'APPROVED_SHORTAGE_OFFSET', creditAccountCode: 'EMPLOYEE_CASH', correctionRole: 'ACCOUNTANT', evidenceRequired: true },
      { kind: 'EMPLOYEE_EXCESS', debitAccountCode: 'EMPLOYEE_CASH', creditAccountCode: 'APPROVED_EXCESS_OFFSET', correctionRole: 'ACCOUNTANT', evidenceRequired: true },
      { kind: 'COMPANY_SHORTAGE', debitAccountCode: 'APPROVED_SHORTAGE_OFFSET', creditAccountCode: 'COMPANY_CASH', correctionRole: 'ACCOUNTANT', evidenceRequired: true },
      { kind: 'COMPANY_EXCESS', debitAccountCode: 'COMPANY_CASH', creditAccountCode: 'APPROVED_EXCESS_OFFSET', correctionRole: 'ACCOUNTANT', evidenceRequired: true },
    ] });
}

describe('P7.4 daily cash reconciliation service', () => {
  it('carries overnight employee cash across skipped dates and separates reservations from physical possession', async () => {
    const f = fixture();
    f.reservations.push({ _id: 'reserved', amountPaise: 4_000, status: 'ACTIVE' });
    const statement = await f.service.ownStatement(actor, date);
    expect(statement).toMatchObject({ openingPaise: 20_000, changePaise: 0, expectedPaise: 20_000,
      expectedPhysicalPaise: 20_000, reservedPaise: 4_000, availablePaise: 16_000,
      totals: { issuancePaise: 5_000, customerPaymentPaise: 3_000, returnedPaise: 2_000 } });
    expect(statement.statementHash).toMatch(/^[a-f\d]{64}$/);
  });
  it('keeps company cash separate from employee custody and reports issued and returned cash', async () => {
    const f = fixture();
    f.movements.push(movement('company-opening', '2026-11-24T12:00:00Z', 10_000,
      'IN_TRANSIT', 'COMPANY', 'OPENING_CUSTODY'));
    f.movements.push(movement('company-issued', '2026-11-26T08:30:00Z', 2_000,
      'COMPANY', 'IN_TRANSIT', 'ISSUANCE'));
    f.movements.push(movement('company-returned', '2026-11-26T11:00:00Z', 500,
      'IN_TRANSIT', 'COMPANY', 'CASH_RETURN'));
    const statement = await f.service.locationStatement(reviewer, location, date);
    expect(statement).toMatchObject({ custody: 'COMPANY', openingPaise: 10_000, changePaise: -1_500,
      expectedPaise: 8_500, expectedPhysicalPaise: 8_500,
      totals: { issuedPaise: 2_000, returnReceivedPaise: 500 } });
    expect(statement.blockerCodes).toEqual([]);
  });
  it('reserves approved but unissued company cash without reducing physical custody', async () => {
    const f = fixture();
    f.movements.push(movement('company-opening', '2026-11-24T12:00:00Z', 10_000,
      'IN_TRANSIT', 'COMPANY', 'OPENING_CUSTODY'));
    f.issuances.push({ _id: 'approved-request', status: 'APPROVED', approvedPaise: 2_000 });
    const statement = await f.service.locationStatement(reviewer, location, date);
    expect(statement).toMatchObject({ expectedPaise: 10_000, expectedPhysicalPaise: 10_000,
      pendingIssuancePaise: 2_000, availablePaise: 8_000,
      blockerCodes: ['UNRESOLVED_ISSUANCE'] });
  });
  it('submits a matched count and approves then closes it without creating journals or movements', async () => {
    const f = fixture();
    const count = await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'count-1' });
    expect(count).toMatchObject({ revision: 1, status: 'MATCHED', differencePaise: 0, countedPaise: 20_000 });
    expect(await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'count-1' })).toBe(count);
    await expect(f.service.review(actor, 'count-1', 'APPROVE', 'Count verified')).rejects.toThrow(/Finance review/);
    expect((await f.service.review(reviewer, 'count-1', 'APPROVE', 'Count verified')).status).toBe('APPROVED');
    expect((await f.service.review(reviewer, 'count-1', 'CLOSE', 'Daily close approved')).status).toBe('CLOSED');
    expect((await f.service.review(reviewer, 'count-1', 'CLOSE', 'Daily close approved')).status).toBe('CLOSED');
    expect(f.movements).toHaveLength(4);
    expect(f.audits).toHaveLength(4);
    expect(f.outbox).toHaveLength(4);
    expect(f.audits.filter(row => row.action === 'CASH_CUSTODY_CARRIED_FORWARD')).toHaveLength(1);
  });
  it('records shortage, preserves the submitted count, and requires a reviewer to request recount', async () => {
    const f = fixture();
    const count = await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 19_000, idempotencyKey: 'shortage', explanation: 'Please review count' });
    expect(count).toMatchObject({ status: 'SHORTAGE', differencePaise: -1000 });
    await expect(f.service.review(reviewer, 'count-1', 'APPROVE', 'Approve shortage')).rejects.toThrow(/approved accounting policy/);
    await f.service.review(reviewer, 'count-1', 'RECOUNT', 'Recount needed');
    const revised = await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'recount' });
    expect(revised).toMatchObject({ revision: 2, status: 'MATCHED' });
    expect(f.counts[0]).toMatchObject({ countedPaise: 19_000, differencePaise: -1000 });
  });
  it('blocks approval after a movement changes the statement or a customer handover is unresolved', async () => {
    const f = fixture();
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'count' });
    f.movements.push(movement('late', '2026-11-26T11:00:00Z', 100, 'IN_TRANSIT', 'EMPLOYEE', 'TOP_UP'));
    await expect(f.service.review(reviewer, 'count-1', 'APPROVE', 'Review after transfer')).rejects.toThrow(/changed after counting/);
    expect(f.counts[0].status).toBe('STALE');
    expect(f.audits.at(-1)).toMatchObject({ action: 'CASH_RECONCILIATION_MARKED_STALE' });
    const other = fixture();
    other.handovers.push({ _id: 'pending', amountPaise: 500, status: 'ACKNOWLEDGMENT_PENDING' });
    const statement = await other.service.ownStatement(actor, date);
    expect(statement).toMatchObject({ expectedPhysicalPaise: null, blockerCodes: ['UNRESOLVED_CUSTOMER_HANDOVER'] });
    const count = await other.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'pending' });
    expect(count.status).toBe('RECONCILIATION_REQUIRED');
    await expect(other.service.review(reviewer, 'count-1', 'APPROVE', 'Attempt review')).rejects.toThrow(/Unresolved cash exposure/);
  });
  it('enforces Accountant location access for company counts and rejects invalid count amounts', async () => {
    const f = fixture();
    await expect(f.service.submitOwnCount(actor, { businessDate: date, countedPaise: -1, idempotencyKey: 'bad' })).rejects.toThrow(/valid integer paise/);
    await expect(f.service.submitCompanyCount(actor, { divisionId: location, businessDate: date, countedPaise: 0, idempotencyKey: 'company' }))
      .rejects.toThrow(/Finance review/);
    const company = await f.service.submitCompanyCount(reviewer, { divisionId: location, businessDate: date, countedPaise: 0, idempotencyKey: 'company' });
    expect(company).toMatchObject({ custody: 'COMPANY', status: 'RECONCILIATION_REQUIRED', countedPaise: 0 });
    Object.assign(f.service, { admins: { findOne: vi.fn(() => query({ divisionId: 'ffffffffffffffffffffffff' })) } });
    await expect(f.service.locationStatement(reviewer, location, date)).rejects.toThrow(/outside the assigned Service Location/);
  });
  it('blocks new counts while the reconciliation rollout flag is disabled but leaves statement reads available', async () => {
    const f = fixture();
    vi.stubEnv('ENABLE_CASH_RECONCILIATION', 'false');
    await expect(f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'disabled' }))
      .rejects.toThrow(/not enabled/);
    expect((await f.service.ownStatement(actor, date)).expectedPaise).toBe(20_000);
    expect(f.counts).toHaveLength(0);
  });
  it('treats an issued but unacknowledged cash transfer as a closure blocker', async () => {
    const f = fixture();
    f.issuances.push({ _id: 'issued-1', status: 'ISSUED_PENDING_ACK', approvedPaise: 1000 });
    const statement = await f.service.ownStatement(actor, date);
    expect(statement.blockerCodes).toContain('UNRESOLVED_ISSUANCE');
    const count = await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'pending-issue' });
    expect(count.status).toBe('RECONCILIATION_REQUIRED');
    await expect(f.service.review(reviewer, 'count-1', 'APPROVE', 'Attempt to close'))
      .rejects.toThrow(/Unresolved cash exposure/);
  });
  it('applies cash-specific discrepancy restrictions only under an explicit active policy', async () => {
    const f = fixture();
    f.counts.push({ _id: 'prior-count', custody: 'EMPLOYEE', employeeProfileId: employeeId, divisionId: location,
      businessDate: date, revision: 1, status: 'SHORTAGE' });
    expect(await f.service.employeeRestrictionReasons(employeeId, location, session)).toEqual({ cashSpending: [], journey: [] });
    Object.assign(f.service, { policies: { findOne: vi.fn(() => query({ reconciliationRequired: true,
      restrictCashOnDiscrepancy: true, restrictJourneyOnOverdue: false })) } });
    expect(await f.service.employeeRestrictionReasons(employeeId, location, session))
      .toEqual({ cashSpending: ['UNRESOLVED_CASH_DISCREPANCY'], journey: [] });
  });
  it('audits rollover and restriction application and resolution once per state change', async () => {
    const f = fixture();
    Object.assign(f.service, { policies: { findOne: vi.fn(() => query({ reconciliationRequired: true,
      restrictCashOnDiscrepancy: true, revision: 2 })) } });
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 19_000,
      idempotencyKey: 'restriction-short', explanation: 'Cash count short' });
    expect(f.audits.filter(row => row.action === 'CASH_CUSTODY_CARRIED_FORWARD')).toHaveLength(1);
    expect(f.audits.filter(row => row.action === 'CASH_RESTRICTION_APPLIED')).toHaveLength(1);
    await f.service.review(reviewer, 'count-1', 'RECOUNT', 'Employee recount requested');
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000,
      idempotencyKey: 'restriction-recount' });
    expect(f.audits.filter(row => row.action === 'CASH_CUSTODY_CARRIED_FORWARD')).toHaveLength(1);
    expect(f.audits.filter(row => row.action === 'CASH_RESTRICTION_RESOLVED')).toHaveLength(1);
    expect(await f.service.ownRestrictions(actor)).toEqual({ cashSpending: [], journey: [] });
  });
  it('enforces only explicitly configured overnight and discrepancy exposure limits', async () => {
    const f = fixture();
    f.counts.push({ _id: 'prior-count', custody: 'EMPLOYEE', employeeProfileId: employeeId,
      divisionId: location, businessDate: date, revision: 1, status: 'SHORTAGE', differencePaise: -100 });
    Object.assign(f.service, { policies: { findOne: vi.fn(() => query({ reconciliationRequired: true,
      restrictCashOnDiscrepancy: true, maxUnresolvedDiscrepancyPaise: 200,
      restrictJourneyOnOvernight: true, overnightCustodyAllowed: false })) } });
    expect(await f.service.employeeRestrictionReasons(employeeId, location, session))
      .toEqual({ cashSpending: [], journey: ['EXCESSIVE_OVERNIGHT_CUSTODY'] });
    expect((await f.service.ownRestrictions(actor)).journey).toContain('EXCESSIVE_OVERNIGHT_CUSTODY');
  });
  it('preserves the original count while appending employee explanations and reviewer evidence', async () => {
    const f = fixture();
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 19_000,
      idempotencyKey: 'shortage-notes', explanation: 'Initial discrepancy' });
    const input = { text: 'Recounted notes for review', evidenceReference: 'case-123', idempotencyKey: 'note-1' };
    const note = await f.service.addNote(actor, 'count-1', 'EMPLOYEE_EXPLANATION', input);
    expect(note).toMatchObject({ action: 'CASH_EMPLOYEE_EXPLANATION', metadata: { text: input.text,
      evidenceReference: input.evidenceReference, revision: 1 } });
    expect(await f.service.addNote(actor, 'count-1', 'EMPLOYEE_EXPLANATION', input)).toBe(note);
    await expect(f.service.addNote(actor, 'count-1', 'EMPLOYEE_EXPLANATION', { ...input, text: 'Changed' }))
      .rejects.toThrow(/idempotency key/);
    await f.service.addNote(reviewer, 'count-1', 'REVIEWER_INVESTIGATION', {
      text: 'Investigating source movement', idempotencyKey: 'review-note' });
    expect(await f.service.notes(actor, 'count-1')).toHaveLength(2);
    expect(f.counts[0]).toMatchObject({ countedPaise: 19_000, employeeExplanation: 'Initial discrepancy' });
    await expect(f.service.addNote({ userId: 'other-employee' }, 'count-1', 'EMPLOYEE_EXPLANATION', input))
      .rejects.toThrow(/Approved employee Service Location is required/);
  });
  it('reports an old count as stale without rewriting its submitted snapshot', async () => {
    const f = fixture();
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'before-change' });
    expect((await f.service.ownHistory(actor, date))[0].effectiveStatus).toBe('MATCHED');
    f.movements.push(movement('later-transfer', '2026-11-26T11:00:00Z', 100,
      'IN_TRANSIT', 'EMPLOYEE', 'TOP_UP'));
    expect((await f.service.ownHistory(actor, date))[0].effectiveStatus).toBe('STALE');
    expect(f.counts[0]).toMatchObject({ status: 'MATCHED', expectedPaise: 20_000, countedPaise: 20_000 });
  });
  it('rejects a count submitted against a statement that changed after the employee viewed it', async () => {
    const f = fixture();
    const viewed = await f.service.ownStatement(actor, date);
    f.movements.push(movement('new-issue', '2026-11-26T11:00:00Z', 500,
      'IN_TRANSIT', 'EMPLOYEE', 'TOP_UP'));
    await expect(f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000,
      idempotencyKey: 'stale-view', statementHash: viewed.statementHash }))
      .rejects.toThrow(/changed after it was viewed/);
    expect(f.counts).toHaveLength(0);
  });
  it('rejects an impossible calendar date before evaluating a cash statement', async () => {
    const f = fixture();
    await expect(f.service.ownStatement(actor, '2026-02-31')).rejects.toThrow(/valid current or past business date/);
    await expect(f.service.ownStatement(actor, '2026-13-01')).rejects.toThrow(/valid current or past business date/);
  });
  it('lists location cases with bounded pagination and denies another location', async () => {
    const f = fixture();
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'listed' });
    expect(await f.service.locationCases(reviewer, location, { employeeProfileId: employeeId, page: 1, limit: 20 }))
      .toMatchObject({ total: 1, page: 1, limit: 20, rows: [{ idempotencyKey: 'listed' }] });
    await expect(f.service.locationCases(reviewer, location, { limit: 101 })).rejects.toThrow(/Invalid cash reconciliation filters/);
    Object.assign(f.service, { admins: { findOne: vi.fn(() => query({ divisionId: 'ffffffffffffffffffffffff' })) } });
    await expect(f.service.locationCases(reviewer, location, {})).rejects.toThrow(/outside the assigned Service Location/);
  });
  it('derives review overdue from an explicitly active policy without modifying the count', async () => {
    const f = fixture();
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000, idempotencyKey: 'review-due' });
    f.counts[0].countedAt = new Date(Date.now() - 2 * 3_600_000);
    Object.assign(f.service, { policies: { findOne: vi.fn(() => query({ reconciliationRequired: true,
      reviewDeadlineHours: 1 })) } });
    const result = await f.service.locationCases(reviewer, location, { employeeProfileId: employeeId });
    expect(result.rows[0].reviewOverdue).toBe(true);
    expect(f.counts[0].status).toBe('MATCHED');
  });
  it('does not convert an excess count into spendable cash or close it by reviewer note alone', async () => {
    const f = fixture();
    const before = await f.service.ownStatement(actor, date);
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_100,
      idempotencyKey: 'excess', explanation: 'Unexpected notes in cash pouch' });
    expect(f.counts[0]).toMatchObject({ status: 'EXCESS', differencePaise: 100 });
    await f.service.addNote(reviewer, 'count-1', 'REVIEWER_INVESTIGATION', {
      text: 'Source tracing in progress', idempotencyKey: 'investigation' });
    await expect(f.service.review(reviewer, 'count-1', 'APPROVE', 'Notes entered'))
      .rejects.toThrow(/approved accounting policy/);
    expect((await f.service.ownStatement(actor, date)).availablePaise).toBe(before.availablePaise);
    expect(f.movements).toHaveLength(4);
  });
  it('tracks an authorized investigation separately from a financial adjustment', async () => {
    const f = fixture();
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 19_900,
      idempotencyKey: 'investigate', explanation: 'Missing note denomination' });
    expect((await f.service.review(reviewer, 'count-1', 'INVESTIGATE', 'Trace cash sources')).status).toBe('INVESTIGATING');
    expect(f.audits.at(-1)).toMatchObject({ action: 'CASH_RECONCILIATION_INVESTIGATE',
      metadata: { reviewReason: 'Trace cash sources', status: 'INVESTIGATING' } });
    await expect(f.service.review(reviewer, 'count-1', 'APPROVE', 'Notes reviewed'))
      .rejects.toThrow(/approved accounting policy/);
    expect((await f.service.review(reviewer, 'count-1', 'ESCALATE', 'Policy mapping unavailable')).status)
      .toBe('RECONCILIATION_REQUIRED');
  });
  for (const custody of ['EMPLOYEE', 'COMPANY'] as const) {
    for (const difference of [-1_000, 1_000]) {
      it(`posts a source-linked ${custody.toLowerCase()} ${difference < 0 ? 'shortage' : 'excess'} correction once`, async () => {
        const f = fixture();
        approveTestMapping(f);
        if (custody === 'COMPANY') f.movements.push(movement('company-opening', '2026-11-24T12:00:00Z', 20_000,
          'IN_TRANSIT', 'COMPANY', 'OPENING_CUSTODY'));
        const submitter = custody === 'COMPANY' ? reviewer : actor;
        const count = custody === 'COMPANY'
          ? await f.service.submitCompanyCount(submitter, { divisionId: location, businessDate: date,
            countedPaise: 20_000 + difference, idempotencyKey: `count-${custody}-${difference}`,
            explanation: 'Physical count differs from custody ledger' })
          : await f.service.submitOwnCount(submitter, { businessDate: date,
            countedPaise: 20_000 + difference, idempotencyKey: `count-${custody}-${difference}`,
            explanation: 'Physical count differs from custody ledger' });
        const investigator = custody === 'COMPANY' ? { userId: 'accountant-2', staffRole: 'ACCOUNTANT' } : reviewer;
        const corrector = { userId: custody === 'COMPANY' ? 'accountant-3' : 'accountant-2', staffRole: 'ACCOUNTANT' };
        await f.service.review(investigator, String(count._id), 'INVESTIGATE', 'Document discrepancy investigation');
        const correctionInput = { idempotencyKey: `correction-${custody}-${difference}`, reason: 'Approved test mapping',
          evidenceReference: 'synthetic-test-evidence' };
        const correction = await f.service.correctDiscrepancy(corrector, String(count._id), correctionInput);
        expect(correction).toMatchObject({ amountPaise: 1_000, kind: `${custody}_${difference < 0 ? 'SHORTAGE' : 'EXCESS'}`,
          policyVersion: 1, reconciliationId: count._id, journalId: 'journal-1' });
        expect(f.journals).toHaveLength(1);
        expect(f.journals[0].lines).toHaveLength(2);
        expect(f.journals[0].lines.reduce((sum: number, line: { debitPaise: number }) => sum + line.debitPaise, 0))
          .toBe(1_000);
        expect(f.movements.at(-1)).toMatchObject({ type: 'APPROVED_ADJUSTMENT', sourceId: count._id,
          amountPaise: 1_000, fromCustody: difference < 0 ? custody : 'RECONCILIATION_VARIANCE',
          toCustody: difference < 0 ? 'RECONCILIATION_VARIANCE' : custody });
        const currentDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
        const currentStatement = custody === 'COMPANY'
          ? await f.service.locationStatement(investigator, location, currentDate)
          : await f.service.ownStatement(actor, currentDate);
        expect(currentStatement.expectedPaise).toBe(20_000 + difference);
        expect(await f.service.correctDiscrepancy(corrector, String(count._id), correctionInput)).toBe(correction);
        expect(f.journals).toHaveLength(1);
        expect(f.corrections).toHaveLength(1);
        expect(f.counts[0].status).toBe('FINANCIALLY_CORRECTED');
        await expect(f.service.review(corrector, String(count._id), 'APPROVE', 'Self approval'))
          .rejects.toThrow(/separate reviewer/);
        expect((await f.service.review(investigator, String(count._id), 'APPROVE', 'Correction reviewed')).status).toBe('APPROVED');
        expect((await f.service.review(investigator, String(count._id), 'CLOSE', 'Reconciliation closed')).status).toBe('CLOSED');
      });
    }
  }
  it('requires an approved policy and a separately authorized reviewer before correction', async () => {
    const f = fixture();
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 19_000,
      idempotencyKey: 'missing-policy', explanation: 'Missing counted cash' });
    await f.service.review(reviewer, 'count-1', 'INVESTIGATE', 'Evidence being reviewed');
    const input = { idempotencyKey: 'attempt-1', reason: 'Documented variance', evidenceReference: 'case-1' };
    await expect(f.service.correctDiscrepancy({ userId: 'employee-user' }, 'count-1', input))
      .rejects.toThrow(/Finance correction permission/);
    await expect(f.service.correctDiscrepancy(reviewer, 'count-1', input))
      .rejects.toThrow(/current, separately reviewed/);
    vi.stubEnv('P7_ACCOUNTING_MAPPING_APPROVED', 'true');
    vi.stubEnv('P7_EMPLOYEE_CASH_ACCOUNT_CODE', 'EMPLOYEE_CASH');
    vi.stubEnv('P7_COMPANY_CASH_ACCOUNT_CODE', 'COMPANY_CASH');
    await expect(f.service.correctDiscrepancy({ userId: 'accountant-2', staffRole: 'ACCOUNTANT' }, 'count-1', input))
      .rejects.toThrow(/approved, separately authorized discrepancy accounting policy/);
    expect(f.journals).toHaveLength(0);
    expect(f.corrections).toHaveLength(0);
  });
  it('rejects an unapproved account direction, stale source count, and cross-location correction', async () => {
    const f = fixture();
    approveTestMapping(f);
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 19_000,
      idempotencyKey: 'cross-location', explanation: 'Physical shortage' });
    await f.service.review(reviewer, 'count-1', 'INVESTIGATE', 'Checking physical cash');
    const input = { idempotencyKey: 'correction-attempt', reason: 'Documented variance', evidenceReference: 'case-2' };
    const corrector = { userId: 'accountant-2', staffRole: 'ACCOUNTANT' };
    f.approvedPolicies[0].treatments[0].creditAccountCode = 'WRONG_ACCOUNT';
    await expect(f.service.correctDiscrepancy(corrector, 'count-1', input))
      .rejects.toThrow(/Approved custody account mapping/);
    f.approvedPolicies[0].treatments[0].creditAccountCode = 'EMPLOYEE_CASH';
    Object.assign(f.service, { admins: { findOne: vi.fn(() => query({ divisionId: 'ffffffffffffffffffffffff' })) } });
    await expect(f.service.correctDiscrepancy(corrector, 'count-1', input))
      .rejects.toThrow(/outside the assigned Service Location/);
    Object.assign(f.service, { admins: { findOne: vi.fn(() => query({ divisionId: location })) } });
    f.movements.push(movement('late-cash', '2026-11-26T11:00:00Z', 100,
      'IN_TRANSIT', 'EMPLOYEE', 'TOP_UP'));
    await expect(f.service.correctDiscrepancy(corrector, 'count-1', input))
      .rejects.toThrow(/snapshot or transfer exposure changed/);
    expect(f.journals).toHaveLength(0);
  });
  it('approves all four account mappings only through a Super Admin policy action', async () => {
    const f = fixture();
    approveTestMapping(f);
    const treatments = f.approvedPolicies.pop()!.treatments;
    const input = { divisionId: location, effectiveAt: new Date().toISOString(),
      approvalReason: 'Synthetic approved mapping for service tests', treatments };
    await expect(f.service.approveDiscrepancyPolicy(reviewer, input)).rejects.toThrow(/Only Super Admin/);
    const created = await f.service.approveDiscrepancyPolicy({ userId: 'super-user', staffRole: 'SUPER_ADMIN' }, input);
    expect(created).toMatchObject({ version: 1, approvedBy: 'super-user' });
    expect(created.treatments).toHaveLength(4);
    expect(created.treatments[0]).toMatchObject({ kind: 'EMPLOYEE_SHORTAGE', evidenceRequired: true });
    expect(f.audits.at(-1)).toMatchObject({ action: 'CASH_DISCREPANCY_POLICY_APPROVED' });
  });
  it('keeps discrepancy policy approval closed when base cash mapping is unapproved', async () => {
    const f = fixture();
    approveTestMapping(f);
    const treatments = f.approvedPolicies.pop()!.treatments;
    vi.stubEnv('P7_ACCOUNTING_MAPPING_APPROVED', 'false');
    const input = { divisionId: location, effectiveAt: new Date().toISOString(),
      approvalReason: 'Synthetic test-only policy', treatments };
    await expect(f.service.approveDiscrepancyPolicy({ userId: 'super-user', staffRole: 'SUPER_ADMIN' }, input))
      .rejects.toThrow(/Approved physical cash account mappings/);
    expect(f.approvedPolicies).toHaveLength(0);
  });
  it('rolls back a journal if the mandatory movement fails and permits a clean retry', async () => {
    const f = fixture();
    approveTestMapping(f);
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 19_000,
      idempotencyKey: 'rollback-count', explanation: 'Counted physical cash is short' });
    await f.service.review(reviewer, 'count-1', 'INVESTIGATE', 'Evidence reviewed');
    const corrector = { userId: 'accountant-2', staffRole: 'ACCOUNTANT' };
    const input = { idempotencyKey: 'rollback-correction', reason: 'Approved correction', evidenceReference: 'case-rollback' };
    const model = Reflect.get(f.service, 'movements');
    const originalCreate = model.create;
    model.create = vi.fn().mockRejectedValueOnce(new Error('movement write failed'))
      .mockImplementation(originalCreate);
    const transaction = Reflect.get(f.service, 'transactions');
    transaction.runInTransaction = async (operation: (active: typeof session) => Promise<unknown>) => {
      const journalCount = f.journals.length;
      const movementCount = f.movements.length;
      try { return await operation(session); } catch (error) {
        f.journals.splice(journalCount);
        f.movements.splice(movementCount);
        throw error;
      }
    };
    await expect(f.service.correctDiscrepancy(corrector, 'count-1', input)).rejects.toThrow(/movement write failed/);
    expect(f.journals).toHaveLength(0);
    expect(f.corrections).toHaveLength(0);
    expect(f.counts[0].status).toBe('INVESTIGATING');
    await f.service.correctDiscrepancy(corrector, 'count-1', input);
    expect(f.journals).toHaveLength(1);
    expect(f.corrections).toHaveLength(1);
  });
  it('leaves authorized existing reconciliation recovery available after the new-count flag is disabled', async () => {
    const f = fixture();
    await f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000,
      idempotencyKey: 'recovery' });
    vi.stubEnv('ENABLE_CASH_RECONCILIATION', 'false');
    await expect(f.service.submitOwnCount(actor, { businessDate: date, countedPaise: 20_000,
      idempotencyKey: 'new-while-disabled' })).rejects.toThrow(/not enabled/);
    expect((await f.service.review(reviewer, 'count-1', 'APPROVE', 'Existing count review')).status).toBe('APPROVED');
    expect((await f.service.review(reviewer, 'count-1', 'CLOSE', 'Existing count closure')).status).toBe('CLOSED');
  });
});
