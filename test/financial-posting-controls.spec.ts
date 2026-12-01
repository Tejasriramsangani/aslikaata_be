import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { FinancialPostingService } from '../src/modules/operations/financial-posting.service.js';
import { FinancialAccountSchema } from '../src/modules/operations/schemas/financial-account.schema.js';
import { FinancialJournalSchema } from '../src/modules/operations/schemas/financial-journal.schema.js';
import { OperationsController } from '../src/modules/operations/operations.controller.js';
import { STAFF_ACCESS_KEY, StaffRole } from '../src/common/decorators/staff-access.decorator.js';

const activeAccounts = ['PICKUP_ACQUISITION_EXPENSE', 'PICKUP_PAYABLES', 'CASH'].map(code => ({ code, active: true }));
const session = { marker: 'session' };
function query<T>(value: T) {
  const q = { session: vi.fn(() => q), lean: vi.fn(() => q), sort: vi.fn(() => q), exec: vi.fn(async () => value) };
  return q;
}

describe('financial account controls and reporting', () => {
  it('provisions accounts idempotently through the transaction and writes actor/location audit in the same session', async () => {
    const accounts = { bulkWrite: vi.fn(async () => ({ upsertedCount: 19 })), find: vi.fn(() => query(activeAccounts)) };
    const audits = { create: vi.fn(async (rows: unknown[]) => rows) };
    const transactions = { runInTransaction: vi.fn(async (work: (tx: typeof session) => Promise<unknown>) => work(session)) };
    const service = new FinancialPostingService(accounts as never, {} as never, {} as never, audits as never, transactions as never);
    const rows = await service.provisionLocationAccounts('location-1', { userId: 'actor-1', staffRole: 'SUPER_ADMIN' });
    expect(rows).toEqual(activeAccounts);
    expect(accounts.bulkWrite).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ updateOne: expect.objectContaining({ upsert: true }) })]), { ordered: true, session });
    expect(audits.create).toHaveBeenCalledWith([expect.objectContaining({ actorId: 'actor-1', actorRole: 'SUPER_ADMIN', action: 'FINANCIAL_ACCOUNTS_PROVISIONED', metadata: expect.objectContaining({ divisionId: 'location-1', accountCount: 19 }) })], { session, ordered: true });
  });

  it('has database uniqueness constraints for location account codes, source postings and one reversal per original', () => {
    expect(FinancialAccountSchema.indexes()).toContainEqual([expect.objectContaining({ code: 1, divisionId: 1 }), expect.objectContaining({ unique: true })]);
    expect(FinancialJournalSchema.indexes()).toContainEqual([expect.objectContaining({ sourceType: 1, sourceId: 1, postingType: 1 }), expect.objectContaining({ unique: true })]);
    expect(FinancialJournalSchema.indexes()).toContainEqual([expect.objectContaining({ reversalOfId: 1 }), expect.objectContaining({ unique: true, partialFilterExpression: expect.any(Object) })]);
  });

  it('falls back to the already-provisioned location accounts when a concurrent upsert hits the unique index', async () => {
    const duplicate = Object.assign(new Error('duplicate key'), { code: 11000 });
    const accounts = { bulkWrite: vi.fn().mockRejectedValueOnce(duplicate).mockResolvedValue({ upsertedCount: 0 }), find: vi.fn(() => query(activeAccounts)) };
    const audits = { create: vi.fn(async (rows: unknown[]) => rows) };
    const transactions = { runInTransaction: vi.fn(async (work: (tx: typeof session) => Promise<unknown>) => work(session)) };
    const service = new FinancialPostingService(accounts as never, {} as never, {} as never, audits as never, transactions as never);
    await expect(service.provisionLocationAccounts('location-1', { userId: 'actor-1', staffRole: 'ACCOUNTANT' })).resolves.toEqual(activeAccounts);
    expect(accounts.find).toHaveBeenCalledWith({ divisionId: 'location-1' });
    expect(accounts.bulkWrite).toHaveBeenCalledTimes(2);
    expect(audits.create).toHaveBeenCalledTimes(1);
  });

  it('restricts finance account mutations and reporting routes to the established Accountant staff permission', () => {
    const provision = Reflect.getMetadata(STAFF_ACCESS_KEY, OperationsController.prototype.provisionFinancialAccounts) as { write?: StaffRole[] };
    const status = Reflect.getMetadata(STAFF_ACCESS_KEY, OperationsController.prototype.setFinancialAccountStatus) as { write?: StaffRole[] };
    const report = Reflect.getMetadata(STAFF_ACCESS_KEY, OperationsController.prototype.getFinanceOverview) as { read?: StaffRole[] };
    const pickupReadiness = Reflect.getMetadata(STAFF_ACCESS_KEY, OperationsController.prototype.getPickupCompletionFinanceReadiness) as { read?: StaffRole[] };
    expect(provision.write).toEqual([StaffRole.ACCOUNTANT]);
    expect(status.write).toEqual([StaffRole.ACCOUNTANT]);
    expect(report.read).toEqual([StaffRole.ACCOUNTANT]);
    expect(pickupReadiness.read).toEqual([StaffRole.ACCOUNTANT]);
    expect(pickupReadiness.read).not.toContain(StaffRole.DISPATCHER);
    expect(provision.write).not.toContain(StaffRole.DISPATCHER);
  });

  it('treats an identical journal retry as idempotent and rejects changed source details', async () => {
    const saved: Array<Record<string, unknown>> = [];
    const journals = {
      findOne: vi.fn((filter: Record<string, unknown>) => {
        const prior = saved.find((doc) => (filter.$or as Array<Record<string, unknown>> | undefined)?.some((clause) => Object.entries(clause).every(([key, value]) => doc[key] === value)));
        return query(prior || null);
      }),
      create: vi.fn(async (docs: Array<Record<string, unknown>>) => { const inserted = { _id: 'journal-1', ...docs[0] }; saved.push(inserted); return [inserted]; }),
    };
    const lines = { create: vi.fn(async (docs: unknown[]) => docs) };
    const accounts = { find: vi.fn(() => query([{ _id: 'asset', active: true, divisionId: 'location-1' }, { _id: 'cash', active: true, divisionId: 'location-1' }])) };
    const service = new FinancialPostingService(accounts as never, journals as never, lines as never, {} as never, {} as never);
    const input = { currency: 'INR' as const, sourceType: 'TEST_SOURCE', sourceId: 'source-1', postingType: 'RECOGNITION', idempotencyKey: 'source-1:recognition', divisionId: 'location-1', actorId: 'actor-1', actorRole: 'ACCOUNTANT', lines: [
      { accountId: 'asset', debitPaise: 100, creditPaise: 0, serviceLocationId: 'location-1' },
      { accountId: 'cash', debitPaise: 0, creditPaise: 100, serviceLocationId: 'location-1' },
    ] };
    const first = await service.post(input, session as never);
    const retry = await service.post(input, session as never);
    expect(retry._id).toBe(first._id);
    expect(journals.create).toHaveBeenCalledTimes(1);
    expect(journals.create).toHaveBeenCalledWith([expect.objectContaining({ sourceType: 'TEST_SOURCE', sourceId: 'source-1' })], { session, ordered: true });
    expect(lines.create).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ journalId: 'journal-1' })]), { session, ordered: true });
    await expect(service.post({ ...input, lines: [{ ...input.lines[0]!, debitPaise: 200 }, { ...input.lines[1]!, creditPaise: 200 }] }, session as never)).rejects.toBeInstanceOf(ConflictException);
  });

  it('audits account activation inside the transaction and prevents deactivation of system accounts', async () => {
    const account = { _id: 'account-1', active: false, system: false, divisionId: 'location-1', code: 'CASH', save: vi.fn(async () => undefined), toObject: () => ({ active: true }) };
    const accounts = { findOne: vi.fn(() => query(account)) };
    const audits = { create: vi.fn(async (rows: unknown[]) => rows) };
    const transactions = { runInTransaction: vi.fn(async (work: (tx: typeof session) => Promise<unknown>) => work(session)) };
    const service = new FinancialPostingService(accounts as never, {} as never, {} as never, audits as never, transactions as never);
    await service.setAccountActive('account-1', { divisionId: 'location-1' }, true, { userId: 'actor-1', staffRole: 'ACCOUNTANT' });
    expect(account.save).toHaveBeenCalledWith({ session });
    expect(audits.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'FINANCIAL_ACCOUNT_ACTIVATED', actorId: 'actor-1', metadata: expect.objectContaining({ divisionId: 'location-1', code: 'CASH', active: true }) })], { session, ordered: true });
    account.system = true;
    await expect(service.setAccountActive('account-1', { divisionId: 'location-1' }, false, { userId: 'actor-1', staffRole: 'ACCOUNTANT' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns persisted trial-balance debit and credit totals without fabricating opening balances', async () => {
    const lines = { aggregate: vi.fn(() => ({ exec: async () => [{ _id: 'account-1', debitPaise: 400, creditPaise: 400, account: { code: 'CASH', name: 'Cash', classification: 'ASSET', divisionId: 'location-1' } }] })) };
    const service = new FinancialPostingService({} as never, {} as never, lines as never, {} as never, {} as never);
    const result = await service.trialBalance({ divisionId: 'location-1' }, '2026-01-01', '2026-01-31');
    expect(result).toMatchObject({ debitPaise: 400, creditPaise: 400, balanced: true, historicalOpeningBalances: 'NOT_BACKFILLED', period: { from: '2026-01-01', to: '2026-01-31' } });
    expect(lines.aggregate).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ $lookup: expect.any(Object) })]));
    const pipeline = lines.aggregate.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    const lookup = pipeline[0]?.$lookup as { pipeline: Array<Record<string, unknown>> };
    expect(lookup.pipeline).toContainEqual({ $match: { effectiveAt: { $gte: new Date('2026-01-01T00:00:00.000Z'), $lte: new Date('2026-01-31T23:59:59.999Z') } } });
  });

  it('includes active and zero-balance accounts with opening, period and closing values', async () => {
    const service = Object.create(FinancialPostingService.prototype) as FinancialPostingService & { trialBalance: ReturnType<typeof vi.fn>; listAccounts: ReturnType<typeof vi.fn> };
    service.trialBalance = vi.fn(async (_scope: unknown, from?: string, to?: string) => {
      if (from) return { accounts: [{ accountId: 'a1', debitPaise: 200, creditPaise: 50, balancePaise: 150 }], debitPaise: 200, creditPaise: 50 };
      if (to && to < '2026-02-01') return { accounts: [{ accountId: 'a1', debitPaise: 100, creditPaise: 20, balancePaise: 80 }], debitPaise: 100, creditPaise: 20 };
      return { accounts: [{ accountId: 'a1', debitPaise: 300, creditPaise: 80, balancePaise: 220 }], debitPaise: 300, creditPaise: 80 };
    }) as never;
    service.listAccounts = vi.fn(async () => [{ _id: 'a1', code: 'CASH', name: 'Cash', classification: 'ASSET', divisionId: 'location-1' }, { _id: 'a2', code: 'BANK', name: 'Bank', classification: 'ASSET', divisionId: 'location-1' }]) as never;
    const result = await service.accountBalances({ divisionId: 'location-1' }, { from: '2026-02-01', to: '2026-02-28' });
    expect(result.items).toEqual(expect.arrayContaining([expect.objectContaining({ accountId: 'a1', openingBalancePaise: 80, periodDebitPaise: 200, periodCreditPaise: 50, closingBalancePaise: 220 }), expect.objectContaining({ accountId: 'a2', openingBalancePaise: 0, periodDebitPaise: 0, closingBalancePaise: 0 })]));
  });
});
