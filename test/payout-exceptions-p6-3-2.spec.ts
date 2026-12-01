import { ConflictException, ForbiddenException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import { FinancialPostingService } from '../src/modules/operations/financial-posting.service.js';
import { PayoutAccountingService } from '../src/modules/payment-authorization/payout-accounting.service.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import { PayoutFinancialExceptionService } from '../src/modules/payment-authorization/payout-exception.service.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.ACCOUNTANT };
const dispatcher: CurrentUserPayload = { userId: OID(3), roles: ['ADMIN'] as any, staffRole: StaffRole.DISPATCHER };

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 2000;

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
      if (k === '$and' && Array.isArray(v)) {
        if (!v.every((sub) => matchFilter(row, sub))) return false;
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
        if ('$lte' in v) {
          if (row[k] == null || new Date(row[k]).getTime() > new Date(v.$lte).getTime()) return false;
          continue;
        }
        if ('$gt' in v) {
          if (row[k] == null || new Date(row[k]).getTime() <= new Date(v.$gt).getTime()) return false;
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
    findById(id: string) { return queryChain(rows.filter((r) => String(r._id) === String(id)), true); },
    async create(docs: T | T[]) {
      const arr = Array.isArray(docs) ? docs : [docs];
      const created = arr.map((d) => {
        const item = wrapDoc({ ...d, _id: d._id || OID(seq++), createdAt: new Date(), updatedAt: new Date() });
        rows.push(item);
        return item;
      });
      return Array.isArray(docs) ? created : created[0];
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
    findOneAndUpdate(filter: Record<string, any>, update: Record<string, any>) {
      const idx = rows.findIndex((r) => matchFilter(r, filter));
      if (idx === -1) return queryChain([], true);
      const target = rows[idx];
      if (update.$set) Object.assign(target, update.$set);
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          (target as any)[k] = Number((target as any)[k] || 0) + Number(v);
        }
      }
      return queryChain([target], true);
    },
  };
}

let prevStrictEnv: string | undefined;
afterEach(() => {
  if (prevStrictEnv === undefined) delete process.env.PAYOUT_STRICT_EVIDENCE;
  else process.env.PAYOUT_STRICT_EVIDENCE = prevStrictEnv;
});

async function createExceptionHarness() {
  const divisionId = OID(13);
  const accounts = makeStore<any>([]);
  const journals = makeStore<any>([]);
  const journalLines = makeStore<any>([]);
  const audits = makeStore<any>([]);
  const outboxStore = makeStore<any>([]);
  const accountingPolicies = makeStore<any>([]);
  const postingRecords = makeStore<any>([]);
  const instructions = makeStore<any>([]);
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

  // REAL OutboxService!
  const outbox = new OutboxService(
    outboxStore as any,
    { emit: vi.fn() } as any,
    makeStore([]) as any,
    makeStore([]) as any,
    { create: vi.fn() } as any,
  );

  // REAL FinancialPostingService!
  const financialPosting = new FinancialPostingService(
    accounts as any,
    journals as any,
    journalLines as any,
    audits as any,
    transactions,
  );
  await financialPosting.initializeLocationAccounts(divisionId, { userId: superAdmin.userId, staffRole: 'SUPER_ADMIN' }, {} as any);

  const recovery = new PayoutRecoveryService(
    retryPolicies as any,
    recoveryRecords as any,
    suspensions as any,
    recoveryEvents as any,
    instructions as any,
    settlements as any,
    transactions,
    outbox,
    inbox as any,
  );

  const accounting = new PayoutAccountingService(
    accountingPolicies as any,
    postingRecords as any,
    instructions as any,
    settlements as any,
    financialPosting,
    transactions,
    outbox,
    recoveryRecords as any,
    inbox as any,
  );

  const exceptionService = new PayoutFinancialExceptionService(
    exceptions as any,
    exceptionEvents as any,
    instructions as any,
    financialPosting,
    transactions,
    outbox,
    recovery,
    inbox as any,
  );

  return {
    divisionId,
    accounts,
    journals,
    journalLines,
    outboxStore,
    accountingPolicies,
    postingRecords,
    instructions,
    settlements,
    inbox,
    exceptions,
    exceptionEvents,
    suspensions,
    financialPosting,
    recovery,
    accounting,
    exceptionService,
  };
}

describe('P6.3.2 Financial Exceptions, Compensation & Controlled Repayment', () => {
  it('enforces P6.3.1 strict inbox evidence and cumulative provider fee refund ceilings', async () => {
    const h = await createExceptionHarness();
    prevStrictEnv = process.env.PAYOUT_STRICT_EVIDENCE;
    process.env.PAYOUT_STRICT_EVIDENCE = 'true';

    await h.accounting.createApprovedPolicy(accountant, {
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      fundingModel: 'DIRECT_BANK',
      principalCreditAccountCode: 'BANK',
    });
    const inst = await h.instructions.create({
      _id: OID(100),
      pickupId: OID(101),
      divisionId: h.divisionId,
      method: 'UPI',
      amountPaise: 30_000,
      providerId: 'SYNTH',
      payoutProviderId: 'SYNTH',
      payoutProviderEnvironment: 'SANDBOX',
    });

    // Unauthenticated/missing inbox evidence rejected when strict evidence is enabled
    await expect(
      h.accounting.postProviderFee(accountant, {
        instructionId: String(inst._id),
        feeStatus: 'CONFIRMED',
        feePaise: 400,
        totalChargePaise: 400,
        feeReference: 'fee-1',
        evidenceReference: 'FAKE_EV_REF',
      }),
    ).rejects.toThrow(ConflictException);

    // Seed authenticated inbox evidence
    await h.inbox.create({
      _id: OID(150),
      providerId: 'SYNTH',
      environment: 'SANDBOX',
      evidenceReference: 'AUTH_FEE_EV_1',
      authenticationResult: 'AUTHENTICATED',
    });
    await h.inbox.create({
      _id: OID(151),
      providerId: 'SYNTH',
      environment: 'SANDBOX',
      evidenceReference: 'AUTH_REFUND_EV_1',
      authenticationResult: 'AUTHENTICATED',
    });

    const feeRec = await h.accounting.postProviderFee(accountant, {
      instructionId: String(inst._id),
      feeStatus: 'CONFIRMED',
      feePaise: 400,
      totalChargePaise: 400,
      feeReference: 'fee-1',
      evidenceReference: 'AUTH_FEE_EV_1',
    });

    // Partial refund 250 succeeds
    const r1 = await h.accounting.postProviderFeeRefund(accountant, {
      originalFeePostingId: String(feeRec._id),
      refundPaise: 250,
      refundReference: 'fref-1',
      evidenceReference: 'AUTH_REFUND_EV_1',
    });
    expect(r1.postingCategory).toBe('PROVIDER_FEE_REFUND');

    // Over-ceiling refund 200 (250 + 200 > 400) rejected
    await expect(
      h.accounting.postProviderFeeRefund(accountant, {
        originalFeePostingId: String(feeRec._id),
        refundPaise: 200,
        refundReference: 'fref-2',
        evidenceReference: 'AUTH_REFUND_EV_1',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('Scenario A — Definitive failure -> investigation -> maker-checker repayment -> single-use replacement instruction -> closure with REAL OutboxService', async () => {
    const h = await createExceptionHarness();
    const exc = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'def-fail:inst-200',
      category: 'EXTERNAL_PAYMENT_DEFINITIVELY_FAILED',
      severity: 'HIGH_PRIORITY',
      divisionId: h.divisionId,
      pickupId: OID(201),
      customerId: OID(202),
      employeeProfileId: OID(203),
      instructionId: OID(200),
      settlementId: OID(204),
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      fundingContextId: 'SRC-1',
      amountPaise: 50_000,
      effectivePaidPaise: 0,
      nonExecutionConfirmed: true,
      originalOperationLocked: true,
      evidenceReference: 'AUTH_NON_EXEC_200',
      reason: 'Bank returned definitive non-execution with no debit',
    });

    // Deduplication: identical event does not create second exception
    const dupExc = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'def-fail:inst-200',
      category: 'EXTERNAL_PAYMENT_DEFINITIVELY_FAILED',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 50_000,
      evidenceReference: 'AUTH_NON_EXEC_200',
      reason: 'Duplicate delivery',
    });
    expect(String(dupExc._id)).toBe(String(exc._id));

    await h.exceptionService.investigateException(
      accountant,
      String(exc._id),
      'Verified no debit on statement and valid UPI beneficiary',
      h.divisionId,
    );

    // Request repayment (accountant)
    await h.exceptionService.requestControlledRepayment(accountant, String(exc._id), {
      requestedAmountPaise: 50_000,
      evidenceReference: 'AUTH_NON_EXEC_200',
      beneficiaryVersion: 1,
      destinationSnapshot: 'enc:v1:approved-dest',
      reason: 'Customer still unpaid after definitive failure',
    });

    // Same actor cannot approve own repayment request
    await expect(
      h.exceptionService.approveControlledRepayment(accountant, String(exc._id), 'Attempt self approval'),
    ).rejects.toThrow(ForbiddenException);

    // Super Admin approves
    const approved = await h.exceptionService.approveControlledRepayment(
      superAdmin,
      String(exc._id),
      'Independent Super Admin approval after verifying obligation',
    );
    expect(approved.status).toBe('APPROVED_FOR_CONTROLLED_REPAYMENT');

    // Single-use consumption creates immutable replacement instruction
    const { replacementInstruction } = await h.exceptionService.consumeRepaymentApprovalAndCreateInstruction(
      String(exc._id),
      {
        authorizationId: OID(250),
        reservationId: OID(251),
        settlementId: OID(204),
        pickupId: OID(201),
        method: 'UPI',
        maskedDestination: '****@upi',
        encryptedDestinationSnapshot: 'enc:v1:approved-dest',
        destinationKeyVersion: 1,
      },
    );
    expect(replacementInstruction.state).toBe('COMMITTED_NOT_DISPATCHABLE');
    expect(replacementInstruction.amountPaise).toBe(50_000);

    // Duplicate consumption rejected
    await expect(
      h.exceptionService.consumeRepaymentApprovalAndCreateInstruction(String(exc._id), {
        authorizationId: OID(252),
        reservationId: OID(253),
        settlementId: OID(204),
        pickupId: OID(201),
        method: 'UPI',
        maskedDestination: '****@upi',
        encryptedDestinationSnapshot: 'enc:v1:approved-dest',
        destinationKeyVersion: 1,
      }),
    ).rejects.toThrow(ConflictException);

    // Closure blocked while obligation outstanding
    await expect(
      h.exceptionService.closeException(superAdmin, String(exc._id), 'Premature closure before confirmation'),
    ).rejects.toThrow(ConflictException);

    // Close after replacement confirmation
    const closed = await h.exceptionService.closeException(
      superAdmin,
      String(exc._id),
      'Replacement payout confirmed and settled',
      { effectivePaidAfterReplacementPaise: 50_000 },
    );
    expect(closed.status).toBe('RESOLVED');
    expect(closed.outstandingObligationPaise).toBe(0);
    expect(h.outboxStore.rows.some((r) => r.eventType === 'payout.exception.created')).toBe(true);
    expect(h.outboxStore.rows.some((r) => r.eventType === 'payout.exception.repayment_approved')).toBe(true);
    expect(h.outboxStore.rows.some((r) => r.eventType === 'payout.exception.closed')).toBe(true);
  });

  it('Scenario C & D — Partial reversal obligation cap, separate funds return, uncertain outcome block, and suspense compensation', async () => {
    const h = await createExceptionHarness();

    // Scenario C: Partial reversal (20,000 reversed of 50,000 paid -> 30,000 effective paid, 20,000 outstanding)
    const revExc = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'part-rev:inst-300',
      category: 'PARTIAL_REVERSAL',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 50_000,
      effectivePaidPaise: 30_000,
      confirmedReversedPaise: 20_000,
      originalOperationLocked: true,
      evidenceReference: 'REV_PART_20K',
      reason: 'Partial reversal of 20,000 paise',
    });
    await h.inbox.create({
      providerId: 'SYNTH',
      environment: 'SANDBOX',
      evidenceReference: 'REV_PART_20K',
      authenticationResult: 'AUTHENTICATED',
      amountPaise: 20_000,
    });
    await h.inbox.create({
      providerId: 'SYNTH',
      environment: 'SANDBOX',
      evidenceReference: 'STMT-CR-20K',
      authenticationResult: 'AUTHENTICATED',
      amountPaise: 20_000,
    });

    // Cannot request repayment before reversal compensation is completed
    await expect(
      h.exceptionService.requestControlledRepayment(accountant, String(revExc._id), {
        requestedAmountPaise: 20_000,
        evidenceReference: 'REV_PART_20K',
        beneficiaryVersion: 1,
        destinationSnapshot: 'enc:v1:dest',
        reason: 'Repay partial reversal',
      }),
    ).rejects.toThrow(ConflictException);

    // Maker-checker reversal compensation
    await h.exceptionService.proposeCompensation(accountant, String(revExc._id), {
      compensationType: 'REVERSAL_COMPENSATION',
      amountPaise: 20_000,
      debitAccountCode: 'REVERSAL_CLEARING',
      creditAccountCode: 'PICKUP_PAYABLES',
      evidenceReference: 'REV_PART_20K',
      reason: 'Restore 20,000 paise customer payable',
    });
    await h.exceptionService.approveAndPostCompensation(superAdmin, String(revExc._id), 'Approved reversal compensation');

    // Separate funds return (Debit: BANK, Credit: REVERSAL_CLEARING)
    const returned = await h.exceptionService.recordFundsReturn(accountant, String(revExc._id), {
      returnAmountPaise: 20_000,
      returnReference: 'BANK-CR-20K',
      evidenceReference: 'STMT-CR-20K',
      creditTargetAccountCode: 'BANK',
    });
    expect(returned.fundsReturnedPaise).toBe(20_000);

    // Repayment > restored 20,000 obligation is rejected
    await expect(
      h.exceptionService.requestControlledRepayment(accountant, String(revExc._id), {
        requestedAmountPaise: 25_000,
        evidenceReference: 'REV_PART_20K',
        beneficiaryVersion: 1,
        destinationSnapshot: 'enc:v1:dest',
        reason: 'Over-repayment attempt',
      }),
    ).rejects.toThrow(ConflictException);

    // Repayment of exact 20,000 succeeds
    const reqOk = await h.exceptionService.requestControlledRepayment(accountant, String(revExc._id), {
      requestedAmountPaise: 20_000,
      evidenceReference: 'REV_PART_20K',
      beneficiaryVersion: 1,
      destinationSnapshot: 'enc:v1:dest',
      reason: 'Repay exact restored 20,000 obligation',
    });
    expect(reqOk.status).toBe('AWAITING_APPROVAL');

    // Scenario D: Uncertain payment blocks repayment; Dispatcher & cross-location access rejected
    const unkExc = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'unk:inst-400',
      category: 'EXTERNAL_PAYMENT_OUTCOME_UNKNOWN',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 15_000,
      evidenceReference: 'TIMEOUT_400',
      reason: 'Timed out during submission',
    });
    await expect(
      h.exceptionService.requestControlledRepayment(accountant, String(unkExc._id), {
        requestedAmountPaise: 15_000,
        evidenceReference: 'TIMEOUT_400',
        beneficiaryVersion: 1,
        destinationSnapshot: 'enc:v1:dest',
        reason: 'Unsafe repayment during uncertainty',
      }),
    ).rejects.toThrow(ConflictException);

    await expect(h.exceptionService.investigateException(dispatcher, String(unkExc._id), 'Dispatcher cannot investigate')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(h.exceptionService.getExceptionDetails(accountant, String(unkExc._id), OID(999))).rejects.toThrow(
      ForbiddenException,
    );
  });
});
