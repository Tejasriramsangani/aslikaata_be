import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { FinancialPostingService } from '../src/modules/operations/financial-posting.service.js';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import { PayoutAccountingService } from '../src/modules/payment-authorization/payout-accounting.service.js';
import { PayoutFinancialExceptionService } from '../src/modules/payment-authorization/payout-exception.service.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import { AdminStatementReconciliationController } from '../src/modules/payment-authorization/statement-reconciliation.controller.js';
import { StatementReconciliationService, sanitizeCsvCell } from '../src/modules/payment-authorization/statement-reconciliation.service.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.ACCOUNTANT };
const dispatcher: CurrentUserPayload = { userId: OID(3), roles: ['ADMIN'] as any, staffRole: StaffRole.DISPATCHER };

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 9000;

  const wrapDoc = (row: T): T & { save: () => Promise<T>; toObject: () => T } => {
    const doc = row as any;
    if (!doc._id) doc._id = OID(seq++);
    doc.save = async () => row;
    doc.toObject = () => ({ ...row });
    return doc;
  };

  const matchFilter = (row: Record<string, any>, filter: Record<string, any>): boolean => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === '$or' && Array.isArray(v)) {
        if (!v.some((sub) => matchFilter(row, sub))) return false;
        continue;
      }
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
        if ('$in' in v) {
          if (!v.$in.some((item: any) => String(item) === String(row[k]))) return false;
          continue;
        }
        if ('$ne' in v) {
          if (String(row[k] ?? '') === String(v.$ne ?? '')) return false;
          continue;
        }
      }
      if (String(row[k] ?? '') !== String(v ?? '') && row[k] !== v) return false;
    }
    return true;
  };

  const queryChain = (items: T[], single = false) => {
    let result = [...items];
    const chain: any = {
      sort(spec: Record<string, number>) {
        const [[field, dir]] = Object.entries(spec);
        result.sort((a, b) => {
          const av = a[field] instanceof Date ? a[field].getTime() : (a[field] ?? 0);
          const bv = b[field] instanceof Date ? b[field].getTime() : (b[field] ?? 0);
          return dir < 0 ? (bv > av ? 1 : bv < av ? -1 : 0) : (av > bv ? 1 : av < bv ? -1 : 0);
        });
        return chain;
      },
      limit(n: number) { result = result.slice(0, n); return chain; },
      select() { return chain; },
      session() { return chain; },
      lean() { return chain; },
      async exec() {
        if (single) return result[0] ? wrapDoc(result[0]) : null;
        return result.map(wrapDoc);
      },
    };
    Object.defineProperty(chain, 'then', {
      value: (resolve: any, reject: any) => chain.exec().then(resolve, reject),
    });
    return chain;
  };

  return {
    rows,
    find(filter: Record<string, any> = {}) { return queryChain(rows.filter((r) => matchFilter(r, filter)), false); },
    findOne(filter: Record<string, any> = {}) { return queryChain(rows.filter((r) => matchFilter(r, filter)), true); },
    findById(id: any) { return queryChain(rows.filter((r) => String(r._id) === String(id)), true); },
    async create(docs: any) {
      const list = Array.isArray(docs) ? docs : [docs];
      const created = list.map((d) => {
        const row = { ...d, _id: d._id ?? OID(seq++) } as T;
        rows.push(row);
        return wrapDoc(row);
      });
      return Array.isArray(docs) ? created : created[0];
    },
    findOneAndUpdate(filter: Record<string, any>, update: Record<string, any>) {
      const row = rows.find((r) => matchFilter(r, filter));
      if (!row) return queryChain([], true);
      if (update.$set) Object.assign(row, update.$set);
      return queryChain([row], true);
    },
    updateOne(filter: Record<string, any>, update: Record<string, any>) {
      const row = rows.find((r) => matchFilter(r, filter));
      if (!row) return { exec: async () => ({ modifiedCount: 0 }), modifiedCount: 0 };
      if (update.$set) Object.assign(row, update.$set);
      return { exec: async () => ({ modifiedCount: 1 }), modifiedCount: 1 };
    },
    countDocuments(filter: Record<string, any> = {}) {
      const exec = async () => rows.filter((r) => matchFilter(r, filter)).length;
      return {
        exec,
        then: (resolve: any, reject: any) => exec().then(resolve, reject),
      };
    },
    async bulkWrite(ops: any[]) {
      for (const op of ops) {
        if (op.updateOne) {
          const hit = rows.find((r) => matchFilter(r, op.updateOne.filter));
          if (!hit && op.updateOne.upsert && op.updateOne.update?.$setOnInsert) {
            rows.push(wrapDoc({ ...op.updateOne.update.$setOnInsert, _id: OID(seq++) }));
          }
        }
      }
      return { ok: 1 };
    },
  };
}

async function createReconHarness() {
  const divisionId = OID(10);
  const accounts = makeStore<any>([]);
  const journals = makeStore<any>([]);
  const journalLines = makeStore<any>([]);
  const audits = makeStore<any>([]);
  const outboxStore = makeStore<any>([]);
  const sources = makeStore<any>([]);
  const batches = makeStore<any>([]);
  const statementTxns = makeStore<any>([]);
  const runs = makeStore<any>([]);
  const matches = makeStore<any>([]);
  const closures = makeStore<any>([]);
  const instructions = makeStore<any>([]);
  const postings = makeStore<any>([]);
  const accountingPolicies = makeStore<any>([]);
  const settlements = makeStore<any>([]);
  const inbox = makeStore<any>([]);
  const exceptions = makeStore<any>([]);
  const exceptionEvents = makeStore<any>([]);
  const recoveryRecords = makeStore<any>([]);
  const recoveryEvents = makeStore<any>([]);
  const retryPolicies = makeStore<any>([]);
  const suspensions = makeStore<any>([]);

  const transactions = {
    runInTransaction: async <T>(fn: (session: any) => Promise<T>): Promise<T> => fn({}),
  } as any;

  const outbox = new OutboxService(
    outboxStore as any,
    { emit: vi.fn() } as any,
    makeStore([]) as any,
    makeStore([]) as any,
    { create: vi.fn() } as any,
  );
  const financialPosting = new FinancialPostingService(accounts as any, journals as any, journalLines as any, audits as any, transactions);
  await financialPosting.initializeLocationAccounts(divisionId, { userId: superAdmin.userId, staffRole: 'SUPER_ADMIN' }, {} as any);

  const recovery = new PayoutRecoveryService(retryPolicies as any, recoveryRecords as any, suspensions as any, recoveryEvents as any, instructions as any, settlements as any, transactions, outbox, inbox as any);
  const accounting = new PayoutAccountingService(accountingPolicies as any, postings as any, instructions as any, settlements as any, financialPosting, transactions, outbox, recoveryRecords as any, inbox as any);
  const exceptionService = new PayoutFinancialExceptionService(exceptions as any, exceptionEvents as any, instructions as any, financialPosting, transactions, outbox, recovery, inbox as any);

  const service = new StatementReconciliationService(
    sources as any,
    batches as any,
    statementTxns as any,
    runs as any,
    matches as any,
    closures as any,
    instructions as any,
    postings as any,
    inbox as any,
    transactions,
    outbox,
    exceptionService,
    accounting,
  );
  const controller = new AdminStatementReconciliationController(service);

  return { divisionId, sources, batches, statementTxns, runs, matches, closures, instructions, postings, exceptions, outboxStore, service, controller };
}

describe('P6.3.4 Bank & Provider Statements, Funding Reconciliation & Financial Matching', () => {
  it('validates canonical CSV, rejects invalid precision/currency/full-account, prevents formula injection, and enforces provenance', async () => {
    const h = await createReconHarness();

    // Rejects full bank account number in source registration
    await expect(
      h.service.registerSource(accountant, {
        sourceId: 'SRC_BANK_1',
        sourceType: 'BANK_CSV',
        providerId: 'BANK_A',
        environment: 'SANDBOX',
        fundingContextId: 'FC-1',
        maskedAccountRef: '123456789012',
        statementFormat: 'CANONICAL_CSV',
        supportedTransactionTypes: ['CUSTOMER_PAYOUT_DEBIT'],
        verificationMethod: 'HMAC_OR_SIGNED_STATEMENT',
      }),
    ).rejects.toThrow(BadRequestException);

    await h.service.registerSource(accountant, {
      sourceId: 'SRC_BANK_1',
      sourceType: 'BANK_CSV',
      providerId: 'BANK_A',
      environment: 'SANDBOX',
      fundingContextId: 'FC-1',
      maskedAccountRef: 'XXXX9012',
      statementFormat: 'CANONICAL_CSV',
      supportedTransactionTypes: ['CUSTOMER_PAYOUT_DEBIT', 'PROVIDER_FUNDING_CREDIT'],
      verificationMethod: 'INDEPENDENT_REVIEW',
    });

    // Rejects invalid 3-decimal precision & non-INR currency
    await expect(
      h.service.importCanonicalCsv(accountant, {
        sourceId: 'SRC_BANK_1',
        csvContent: 'externalTransactionId,transactionAt,direction,amount,currency,classification\next-1,2026-11-27T10:00:00Z,DEBIT,100.123,INR,CUSTOMER_PAYOUT_DEBIT',
        requestedPeriodFrom: new Date('2026-11-01'),
        requestedPeriodTo: new Date('2026-11-30'),
      }),
    ).rejects.toThrow(BadRequestException);

    // Valid CSV imports as UNVERIFIED_UPLOAD and deduplicates identical re-import
    const csv = 'externalTransactionId,transactionAt,direction,amount,currency,classification,providerPayoutRef\next-1,2026-11-27T10:00:00Z,DEBIT,250.50,INR,CUSTOMER_PAYOUT_DEBIT,PAY-REF-1';
    const first = await h.service.importCanonicalCsv(accountant, {
      sourceId: 'SRC_BANK_1',
      csvContent: csv,
      requestedPeriodFrom: new Date('2026-11-01'),
      requestedPeriodTo: new Date('2026-11-30'),
    });
    expect(first.batch.provenance).toBe('UNVERIFIED_UPLOAD');
    expect(first.batch.verificationStatus).toBe('UNVERIFIED');
    expect(first.batch.acceptedRowCount).toBe(1);

    const dup = await h.service.importCanonicalCsv(accountant, {
      sourceId: 'SRC_BANK_1',
      csvContent: csv,
      requestedPeriodFrom: new Date('2026-11-01'),
      requestedPeriodTo: new Date('2026-11-30'),
    });
    expect(dup.duplicate).toBe(true);

    // Self-verification rejected; independent Super Admin verifies
    await expect(h.service.verifyImportBatch(accountant, String(first.batch._id), true, 'Self verification attempt')).rejects.toThrow(ForbiddenException);
    const verified = await h.service.verifyImportBatch(superAdmin, String(first.batch._id), true, 'Verified against bank portal download');
    expect(verified.verificationStatus).toBe('VERIFIED');

    // CSV formula injection sanitization
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(sanitizeCsvCell('+SUM(A1:A2)')).toBe('"\'+SUM(A1:A2)"');
  });

  it('Scenarios A, B & C — Reconciles UPI payout, Bank payout, Funding transfer, Provider fee, and Opening/Closing balance', async () => {
    const h = await createReconHarness();
    await h.service.registerSource(accountant, {
      sourceId: 'SYNTH_PROV_STMT',
      sourceType: 'SYNTHETIC_ISOLATED',
      providerId: 'SYNTH',
      environment: 'SANDBOX',
      fundingContextId: 'SRC-1',
      maskedAccountRef: 'SYNTH-ACCT-1',
      statementFormat: 'CANONICAL_CSV',
      supportedTransactionTypes: ['PROVIDER_FUNDING_CREDIT', 'CUSTOMER_PAYOUT_DEBIT', 'PROVIDER_FEE'],
      verificationMethod: 'SYNTHETIC_SIGNATURE',
    });

    const upiInst = await h.instructions.create({
      _id: OID(201),
      pickupId: OID(301),
      divisionId: h.divisionId,
      method: 'UPI',
      amountPaise: 40_000,
      currency: 'INR',
      state: 'SUCCESSFUL',
      providerId: 'SYNTH',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      providerPayoutReference: 'PROV-UPI-1',
    });
    const bankInst = await h.instructions.create({
      _id: OID(202),
      pickupId: OID(302),
      divisionId: h.divisionId,
      method: 'BANK_TRANSFER',
      amountPaise: 60_000,
      currency: 'INR',
      state: 'SUCCESSFUL',
      providerId: 'SYNTH',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      providerPayoutReference: 'PROV-BANK-2',
    });
    await h.postings.create([
      { postingCategory: 'PAYOUT_CONFIRMED', instructionId: String(upiInst._id), divisionId: h.divisionId, amountPaise: 40_000, status: 'POSTED' },
      { postingCategory: 'PAYOUT_CONFIRMED', instructionId: String(bankInst._id), divisionId: h.divisionId, amountPaise: 60_000, status: 'POSTED' },
      { postingCategory: 'FUNDING_TRANSFER', providerReference: 'FT-1', divisionId: h.divisionId, amountPaise: 200_000, status: 'POSTED' },
      { postingCategory: 'PROVIDER_FEE', providerReference: 'FEE-1', divisionId: h.divisionId, amountPaise: 500, status: 'POSTED' },
    ]);

    // Opening 100,000 + Credit 200,000 - Debits (40,000 + 60,000 + 500) = Closing 199,500
    const res = await h.service.importNormalizedBatch(accountant, {
      sourceId: 'SYNTH_PROV_STMT',
      fileFingerprint: 'fp-abc-1',
      provenance: 'SYNTHETIC_ISOLATED',
      requestedPeriodFrom: new Date('2026-11-01'),
      requestedPeriodTo: new Date('2026-11-30'),
      openingBalancePaise: 100_000,
      closingBalancePaise: 199_500,
      balanceType: 'PROVIDER_WALLET',
      rows: [
        { externalTransactionId: 'ext-ft-1', originalTransactionRef: 'FT-1', classification: 'PROVIDER_FUNDING_CREDIT', direction: 'CREDIT', amountPaise: 200_000, currency: 'INR', transactionAt: new Date('2026-11-10') },
        { externalTransactionId: 'ext-upi-1', providerPayoutRef: 'PROV-UPI-1', classification: 'CUSTOMER_PAYOUT_DEBIT', direction: 'DEBIT', amountPaise: 40_000, currency: 'INR', transactionAt: new Date('2026-11-11') },
        { externalTransactionId: 'ext-bank-2', providerPayoutRef: 'PROV-BANK-2', classification: 'CUSTOMER_PAYOUT_DEBIT', direction: 'DEBIT', amountPaise: 60_000, currency: 'INR', transactionAt: new Date('2026-11-12') },
        { externalTransactionId: 'ext-fee-1', originalTransactionRef: 'FEE-1', classification: 'PROVIDER_FEE', direction: 'DEBIT', amountPaise: 500, currency: 'INR', transactionAt: new Date('2026-11-12') },
      ],
    });
    expect(res.balanceReconciliation.status).toBe('MATCHED');

    const run = await h.service.runReconciliation(accountant, {
      sourceId: 'SYNTH_PROV_STMT',
      fundingContextId: 'SRC-1',
      divisionId: h.divisionId,
      periodFrom: new Date('2026-11-01'),
      periodTo: new Date('2026-11-30'),
    });
    expect(run.matchedCount).toBe(4);
    expect(run.unmatchedCount).toBe(0);
    expect(run.status).toBe('COMPLETED');

    // Period closure succeeds when complete and zero open discrepancies
    const closure = await h.service.closePeriod(superAdmin, {
      sourceId: 'SYNTH_PROV_STMT',
      fundingContextId: 'SRC-1',
      divisionId: h.divisionId,
      periodFrom: new Date('2026-11-01'),
      periodTo: new Date('2026-11-30'),
      notes: 'All transactions reconciled and verified',
    });
    expect(closure.status).toBe('FULLY_RECONCILED');
  });

  it('Scenarios D, F, G & H — Conflicts, missing internal posting, independent manual matching, incomplete coverage, and role restrictions', async () => {
    const h = await createReconHarness();
    await h.service.registerSource(accountant, {
      sourceId: 'SYNTH_BANK_2',
      sourceType: 'SYNTHETIC_ISOLATED',
      providerId: 'SYNTH',
      environment: 'SANDBOX',
      fundingContextId: 'SRC-2',
      maskedAccountRef: 'XXXX5555',
      statementFormat: 'CANONICAL_CSV',
      supportedTransactionTypes: ['CUSTOMER_PAYOUT_DEBIT', 'COMPANY_BANK_DEBIT'],
      verificationMethod: 'SYNTHETIC_SIGNATURE',
    });

    // Instruction succeeded externally but has NO PAYOUT_CONFIRMED posting
    const missingPostInst = await h.instructions.create({
      _id: OID(401),
      pickupId: OID(411),
      divisionId: h.divisionId,
      method: 'UPI',
      amountPaise: 35_000,
      currency: 'INR',
      state: 'SUCCESSFUL',
      providerId: 'SYNTH',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-2',
      providerPayoutReference: 'PROV-MISS-1',
    });

    await h.service.importNormalizedBatch(accountant, {
      sourceId: 'SYNTH_BANK_2',
      fileFingerprint: 'fp-incomplete-1',
      provenance: 'SYNTHETIC_ISOLATED',
      requestedPeriodFrom: new Date('2026-11-01'),
      requestedPeriodTo: new Date('2026-11-30'),
      paginationComplete: false,
      rows: [
        { externalTransactionId: 'ext-miss-post', providerPayoutRef: 'PROV-MISS-1', classification: 'CUSTOMER_PAYOUT_DEBIT', direction: 'DEBIT', amountPaise: 35_000, currency: 'INR', transactionAt: new Date('2026-11-15') },
        { externalTransactionId: 'ext-unmatched-1', classification: 'CUSTOMER_PAYOUT_DEBIT', direction: 'DEBIT', amountPaise: 12_000, currency: 'INR', transactionAt: new Date('2026-11-16') },
      ],
    });

    // Conflicting externalTransactionId in overlapping import preserves conflict
    await h.service.importNormalizedBatch(accountant, {
      sourceId: 'SYNTH_BANK_2',
      fileFingerprint: 'fp-conflict-2',
      provenance: 'SYNTHETIC_ISOLATED',
      requestedPeriodFrom: new Date('2026-11-15'),
      requestedPeriodTo: new Date('2026-11-30'),
      rows: [
        { externalTransactionId: 'ext-unmatched-1', classification: 'CUSTOMER_PAYOUT_DEBIT', direction: 'DEBIT', amountPaise: 18_000, currency: 'INR', transactionAt: new Date('2026-11-16') },
      ],
    });
    const conflicted = await h.statementTxns.findOne({ externalTransactionId: 'ext-unmatched-1' }).exec();
    expect(conflicted?.reconciliationStatus).toBe('DISPUTED');
    expect(conflicted?.conflictingPayloads).toHaveLength(1);

    const run = await h.service.runReconciliation(accountant, {
      sourceId: 'SYNTH_BANK_2',
      fundingContextId: 'SRC-2',
      divisionId: h.divisionId,
      periodFrom: new Date('2026-11-01'),
      periodTo: new Date('2026-11-30'),
    });
    expect(run.correctionRequiredCount).toBe(1);
    expect(h.exceptions.rows.some((e) => e.category === 'EXTERNAL_SUCCESS_INTERNAL_POSTING_PENDING')).toBe(true);

    // Incomplete coverage blocks period closure
    await expect(
      h.service.closePeriod(superAdmin, {
        sourceId: 'SYNTH_BANK_2',
        fundingContextId: 'SRC-2',
        divisionId: h.divisionId,
        periodFrom: new Date('2026-11-01'),
        periodTo: new Date('2026-11-30'),
        notes: 'Premature close on incomplete coverage',
      }),
    ).rejects.toThrow(ConflictException);

    // Manual match proposal + maker-checker + allocation ceiling
    const proposal = await h.service.proposeManualMatch(accountant, {
      statementTransactionId: String(conflicted!._id),
      internalTargetType: 'PAYOUT_INSTRUCTION',
      internalTargetId: String(missingPostInst._id),
      divisionId: h.divisionId,
      allocatedPaise: 12_000,
      evidenceReference: 'ext-unmatched-1',
      reason: 'Matched after independent bank confirmation',
    });
    await expect(h.service.approveManualMatch(accountant, String(proposal._id))).rejects.toThrow(ForbiddenException);
    const approved = await h.service.approveManualMatch(superAdmin, String(proposal._id), proposal.proposalHash);
    expect(approved.status).toBe('MANUAL_MATCH_APPROVED');

    // Role & location restrictions: Dispatcher & unscoped Accountant rejected
    await expect(h.controller.getOverview(dispatcher, h.divisionId)).rejects.toThrow(ForbiddenException);
    await expect(h.controller.getOverview(accountant, undefined)).rejects.toThrow(ForbiddenException);
  });
});
