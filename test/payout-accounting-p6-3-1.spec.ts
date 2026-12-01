import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { FinancialPostingService } from '../src/modules/operations/financial-posting.service.js';
import { PayoutAccountingService } from '../src/modules/payment-authorization/payout-accounting.service.js';
import { PayoutEventService } from '../src/modules/payment-authorization/payout-event.service.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import { ProviderPayoutEvidenceVerifier, type ProviderPayoutEvidenceAdapter } from '../src/modules/payment-authorization/payout-evidence-verifier.js';
import { PayoutStatus, SettlementStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.ACCOUNTANT };
const dispatcher: CurrentUserPayload = { userId: OID(3), roles: ['ADMIN'] as any, staffRole: StaffRole.DISPATCHER };

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 1000;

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
      skip(n: number) { result = result.slice(n); return chain; },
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
    async countDocuments(filter: Record<string, any> = {}) {
      return rows.filter((r) => matchFilter(r, filter)).length;
    },
    exists(filter: Record<string, any>) {
      const p = Promise.resolve(rows.some((r) => matchFilter(r, filter)) ? { _id: OID(1) } : null);
      return { session: () => p, exec: () => p };
    },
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
    updateOne(filter: Record<string, any>, update: Record<string, any>) {
      const idx = rows.findIndex((r) => matchFilter(r, filter));
      const res = idx === -1 ? { matchedCount: 0, modifiedCount: 0 } : (() => {
        const target = rows[idx];
        if (update.$set) Object.assign(target, update.$set);
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            (target as any)[k] = Number((target as any)[k] || 0) + Number(v);
          }
        }
        return { matchedCount: 1, modifiedCount: 1 };
      })();
      return { exec: async () => res };
    },
  };
}

async function createRealAccountingHarness() {
  const divisionId = OID(13);
  const accounts = makeStore<any>([]);
  const journals = makeStore<any>([]);
  const journalLines = makeStore<any>([]);
  const audits = makeStore<any>([]);
  const accountingPolicies = makeStore<any>([]);
  const postingRecords = makeStore<any>([]);
  const instructions = makeStore<any>([]);
  const authorizations = makeStore<any>([]);
  const reservations = makeStore<any>([]);
  const settlements = makeStore<any>([]);
  const employees = makeStore<any>([]);
  const inbox = makeStore<any>([]);
  const providerEvents = makeStore<any>([]);
  const recoveryRecords = makeStore<any>([]);
  const recoveryEvents = makeStore<any>([]);
  const retryPolicies = makeStore<any>([]);
  const suspensions = makeStore<any>([]);
  const outboxEvents: Array<{ type: string; payload: any }> = [];

  const transactions = {
    runInTransaction: async <T>(fn: (session: any) => Promise<T>): Promise<T> => fn({}),
  } as any;
  const outbox = {
    createEvent: vi.fn(async (type: string, payload: any) => {
      outboxEvents.push({ type, payload });
      return { _id: OID(999), type, payload };
    }),
  } as any;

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

  return {
    divisionId,
    accounts,
    journals,
    journalLines,
    audits,
    accountingPolicies,
    postingRecords,
    instructions,
    authorizations,
    reservations,
    settlements,
    employees,
    inbox,
    providerEvents,
    recoveryRecords,
    outboxEvents,
    transactions,
    outbox,
    financialPosting,
    recovery,
    accounting,
  };
}

describe('P6.3.1 Online Payment Accounting, Financial Posting & Ledger Integrity', () => {
  it('provisions all P6.3.1 accounts and enforces policy validation, maker-checker, and revocation', async () => {
    const h = await createRealAccountingHarness();
    const codes = new Set(h.accounts.rows.map((a) => a.code));
    expect(codes.has('PROVIDER_HELD_FUNDS')).toBe(true);
    expect(codes.has('PAYOUT_FEE_EXPENSE')).toBe(true);
    expect(codes.has('VERIFICATION_FEE_EXPENSE')).toBe(true);
    expect(codes.has('REVERSAL_CLEARING')).toBe(true);
    expect(codes.has('TAX_INPUT_OR_EXPENSE')).toBe(true);

    // Mismatched fundingModel vs credit account fails
    await expect(
      h.accounting.createApprovedPolicy(superAdmin, {
        providerId: 'SYNTH',
        providerEnvironment: 'SANDBOX',
        method: 'UPI',
        fundingModel: 'PREFUNDED_PROVIDER',
        principalCreditAccountCode: 'BANK',
      }),
    ).rejects.toThrow(BadRequestException);

    // Maker-checker rejects self-approval
    await expect(
      h.accounting.createApprovedPolicy(superAdmin, {
        providerId: 'SYNTH',
        providerEnvironment: 'SANDBOX',
        method: 'UPI',
        fundingModel: 'DIRECT_BANK',
        principalCreditAccountCode: 'BANK',
        createdBy: superAdmin.userId,
      }),
    ).rejects.toThrow(ForbiddenException);

    const policy = await h.accounting.createApprovedPolicy(accountant, {
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      fundingModel: 'DIRECT_BANK',
      principalCreditAccountCode: 'BANK',
      createdBy: superAdmin.userId,
    });
    expect(policy.policyVersion).toBe(1);

    await h.accounting.revokePolicy(superAdmin, String(policy._id), 'Switched to clearing model');
    expect(await h.accounting.getActivePolicy('SYNTH', 'SANDBOX', 'UPI')).toBeNull();
  });

  it.each(['UPI', 'BANK_TRANSFER'] as const)(
    'executes connected %s payout confirmation through REAL FinancialPostingService & PayoutEventService with idempotency',
    async (method) => {
      const h = await createRealAccountingHarness();
      const idx = method === 'UPI' ? 1 : 2;
      const secret = 'p631-hmac-secret';
      const pickupId = OID(200 + idx);
      const settlementId = OID(210 + idx);
      const reservationId = OID(220 + idx);
      const authorizationId = OID(230 + idx);
      const instructionId = OID(240 + idx);
      const customerId = OID(14);
      const employeeProfileId = OID(15);
      const summaryHash = createHash('sha256').update(`sum-${method}`).digest('hex');
      const amountPaise = 65_000;

      await h.accounting.createApprovedPolicy(accountant, {
        providerId: 'SYNTH_BANK',
        providerEnvironment: 'SANDBOX',
        method,
        fundingModel: method === 'UPI' ? 'CLEARING' : 'DIRECT_BANK',
        principalCreditAccountCode: method === 'UPI' ? 'UPI_CLEARING' : 'BANK',
        reversalDebitAccountCode: 'REVERSAL_CLEARING',
        allowPartialReversalAccounting: true,
      });

      process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = 'true';
      process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = 'UPI_CLEARING';

      await h.authorizations.create({
        _id: authorizationId,
        status: 'COMMITTED',
        committedAt: new Date(),
        customerApprovedAt: new Date(),
        verifiedAt: new Date(),
        summaryHash,
        method,
        customerId,
        employeeProfileId,
        divisionId: h.divisionId,
        pickupId,
        amountPaise,
        currency: 'INR',
        reservationId,
      });
      await h.reservations.create({
        _id: reservationId,
        state: 'COMMITTED',
        committedPaise: amountPaise,
        utilizedPaise: 0,
        summaryHash,
        divisionId: h.divisionId,
        pickupId,
        employeeProfileId,
      });
      await h.settlements.create({
        _id: settlementId,
        pickupId,
        type: method === 'UPI' ? SettlementType.UPI : SettlementType.BANK_TRANSFER,
        status: SettlementStatus.COMPLETED,
        payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
        amount: amountPaise,
      });
      await h.instructions.create({
        _id: instructionId,
        pickupId,
        settlementId,
        authorizationId,
        reservationId,
        customerId,
        employeeProfileId,
        divisionId: h.divisionId,
        amountPaise,
        currency: 'INR',
        method,
        maskedDestination: method === 'UPI' ? '****@upi' : '****1234',
        providerId: 'SYNTH_BANK',
        payoutProviderId: 'SYNTH_BANK',
        payoutProviderEnvironment: 'SANDBOX',
        fundingSourceReference: 'ACCT-1',
        providerOperationId: `op_${method}_${idx}`,
        submissionIntentAt: new Date(),
        dispatchEligible: true,
        state: 'PROVIDER_ACCEPTED',
      });
      await h.employees.create({ _id: employeeProfileId, operationalGateVersion: 1 });

      const adapter: ProviderPayoutEvidenceAdapter = {
        providerId: 'SYNTH_BANK',
        environment: 'SANDBOX',
        capabilities: { authenticatedWebhooks: true, authenticatedStatusEnquiry: false, authenticatedSubmissionResponse: false },
        security: { webhookAuthentication: 'DOCUMENTED_CRYPTO', replayProtection: true, merchantContextValidation: true, providerApiAuthentication: false },
        verifyAndNormalize(env) {
          const sig = String(env.headers['x-sig'] || '');
          const exp = createHmac('sha256', secret).update(env.rawBody).digest('hex');
          if (sig !== exp) throw new ServiceUnavailableException('Invalid signature');
          const p = JSON.parse(env.rawBody.toString('utf8'));
          return {
            eventId: p.eventId,
            providerId: 'SYNTH_BANK',
            providerPayoutReference: p.providerPayoutReference,
            instructionId: p.instructionId,
            occurredAt: new Date(p.occurredAt),
            outcome: p.outcome,
            amountPaise: p.amountPaise,
            currency: 'INR',
            evidenceReference: p.evidenceReference,
            providerEnvironment: 'SANDBOX',
            fundingContextId: 'ACCT-1',
            evidenceFingerprint: createHash('sha256').update(env.rawBody).digest('hex'),
            source: 'WEBHOOK',
            providerStatus: p.providerStatus,
            paymentMethod: method,
            operationId: p.operationId,
            authenticationMethod: 'HMAC_SHA256',
            ...(p.reversalAmountPaise !== undefined ? { reversalAmountPaise: p.reversalAmountPaise } : {}),
            ...(p.providerReversalId ? { providerReversalId: p.providerReversalId } : {}),
            ...(p.supportsPartialReversals !== undefined ? { supportsPartialReversals: p.supportsPartialReversals } : {}),
          };
        },
      };

      const eventService = new PayoutEventService(
        h.instructions as any,
        h.providerEvents as any,
        h.inbox as any,
        h.authorizations as any,
        h.reservations as any,
        h.settlements as any,
        h.employees as any,
        h.transactions,
        h.financialPosting,
        h.outbox,
        new ProviderPayoutEvidenceVerifier([adapter]),
        h.recovery,
        h.accounting,
      );

      const rawSuccess = Buffer.from(
        JSON.stringify({
          eventId: `ev_ok_${method}`,
          providerPayoutReference: `pout_${method}`,
          instructionId,
          occurredAt: new Date().toISOString(),
          outcome: 'SUCCESSFUL',
          amountPaise,
          evidenceReference: `UTR_${method}`,
          providerStatus: 'processed',
          operationId: `op_${method}_${idx}`,
        }),
      );
      const sigSuccess = createHmac('sha256', secret).update(rawSuccess).digest('hex');

      const res = await eventService.process({
        providerId: 'SYNTH_BANK',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody: rawSuccess,
        headers: { 'x-sig': sigSuccess },
        receivedAt: new Date(),
      });
      expect(res.state).toBe('SUCCESSFUL');
      expect(h.journals.rows).toHaveLength(1);
      expect(h.journals.rows[0]!.debitTotalPaise).toBe(amountPaise);
      expect(h.journals.rows[0]!.creditTotalPaise).toBe(amountPaise);
      expect(h.journalLines.rows).toHaveLength(2);
      expect(h.postingRecords.rows).toHaveLength(1);
      expect(h.postingRecords.rows[0]!.postingCategory).toBe('PAYOUT_CONFIRMED');

      // Duplicate webhook does NOT duplicate journal or posting record
      const dup = await eventService.process({
        providerId: 'SYNTH_BANK',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody: rawSuccess,
        headers: { 'x-sig': sigSuccess },
        receivedAt: new Date(),
      });
      expect(dup.duplicate).toBe(true);
      expect(h.journals.rows).toHaveLength(1);
      expect(h.postingRecords.rows).toHaveLength(1);

      // Partial reversal posts compensating journal while preserving original confirmed journal!
      const rawRev = Buffer.from(
        JSON.stringify({
          eventId: `ev_rev_${method}`,
          providerPayoutReference: `pout_${method}`,
          instructionId,
          occurredAt: new Date().toISOString(),
          outcome: 'REVERSED',
          amountPaise,
          reversalAmountPaise: 25_000,
          providerReversalId: `rev_${method}`,
          supportsPartialReversals: true,
          evidenceReference: `REV_UTR_${method}`,
          providerStatus: 'reversed',
          operationId: `op_${method}_${idx}`,
        }),
      );
      const sigRev = createHmac('sha256', secret).update(rawRev).digest('hex');
      const revProcessed = await eventService.process({
        providerId: 'SYNTH_BANK',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody: rawRev,
        headers: { 'x-sig': sigRev },
        receivedAt: new Date(),
      });
      expect(revProcessed.state).toBe('RECONCILIATION_REQUIRED');
      expect(h.journals.rows).toHaveLength(2); // Original + compensating reversal
      expect(h.journals.rows[1]!.postingType).toBe('PAYOUT_REVERSAL_PARTIAL');
      expect(h.journals.rows[1]!.debitTotalPaise).toBe(25_000);
      expect(h.outboxEvents.some((e) => e.type === 'payment.accounting.reversal_posted')).toBe(true);
    },
  );

  it('handles funding transfers, bank settlement, confirmed provider fees, verification charges, and tax fail-closed', async () => {
    const h = await createRealAccountingHarness();

    await h.inbox.create({
      providerId: 'PREFUND_PROV',
      environment: 'SANDBOX',
      evidenceReference: 'BANK-STMT-1',
      authenticationResult: 'AUTHENTICATED',
      amountPaise: 500_000,
    });
    await h.inbox.create({
      providerId: 'PREFUND_PROV',
      environment: 'SANDBOX',
      evidenceReference: 'ev-2',
      authenticationResult: 'AUTHENTICATED',
      amountPaise: 590,
    });
    await h.inbox.create({
      providerId: 'PREFUND_PROV',
      environment: 'SANDBOX',
      evidenceReference: 'ev-3',
      authenticationResult: 'AUTHENTICATED',
      amountPaise: 500,
    });
    await h.inbox.create({
      providerId: 'PREFUND_PROV',
      environment: 'SANDBOX',
      evidenceReference: 'ev-vc-ok',
      authenticationResult: 'AUTHENTICATED',
      amountPaise: 100,
    });

    // Prefunded policy
    await h.accounting.createApprovedPolicy(accountant, {
      providerId: 'PREFUND_PROV',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      fundingModel: 'PREFUNDED_PROVIDER',
      principalCreditAccountCode: 'PROVIDER_HELD_FUNDS',
      feeCreditAccountCode: 'PROVIDER_HELD_FUNDS',
      verificationCreditAccountCode: 'PROVIDER_HELD_FUNDS',
      taxTreatmentApproved: false,
    });

    // Funding transfer
    const ft = await h.accounting.postFundingTransfer(accountant, {
      divisionId: h.divisionId,
      providerId: 'PREFUND_PROV',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      amountPaise: 500_000,
      transferReference: 'NEFT-FUND-1',
      evidenceReference: 'BANK-STMT-1',
    });
    expect(ft.postingCategory).toBe('FUNDING_TRANSFER');
    // Duplicate funding transfer is idempotent
    const ftDup = await h.accounting.postFundingTransfer(accountant, {
      divisionId: h.divisionId,
      providerId: 'PREFUND_PROV',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      amountPaise: 500_000,
      transferReference: 'NEFT-FUND-1',
      evidenceReference: 'BANK-STMT-1',
    });
    expect(String(ftDup._id)).toBe(String(ft._id));

    // Instruction for fee test
    const inst = await h.instructions.create({
      _id: OID(300),
      pickupId: OID(301),
      divisionId: h.divisionId,
      method: 'UPI',
      amountPaise: 20_000,
      providerId: 'PREFUND_PROV',
      payoutProviderId: 'PREFUND_PROV',
      payoutProviderEnvironment: 'SANDBOX',
    });

    // Estimated fee is rejected
    await expect(
      h.accounting.postProviderFee(accountant, {
        instructionId: String(inst._id),
        feeStatus: 'ESTIMATED',
        feePaise: 500,
        totalChargePaise: 500,
        feeReference: 'fee-est-1',
        evidenceReference: 'ev-1',
      }),
    ).rejects.toThrow(ConflictException);

    // Tax component without approved tax treatment fails closed
    await expect(
      h.accounting.postProviderFee(accountant, {
        instructionId: String(inst._id),
        feeStatus: 'CONFIRMED',
        feePaise: 500,
        taxPaise: 90,
        totalChargePaise: 590,
        feeReference: 'fee-tax-1',
        evidenceReference: 'ev-2',
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    // Confirmed fee without tax posts cleanly
    const feeRec = await h.accounting.postProviderFee(accountant, {
      instructionId: String(inst._id),
      feeStatus: 'CONFIRMED',
      feePaise: 500,
      taxPaise: 0,
      totalChargePaise: 500,
      feeReference: 'fee-ok-1',
      evidenceReference: 'ev-3',
    });
    expect(feeRec.feePaise).toBe(500);

    // Unknown verification charge fails closed; confirmed & refunded post cleanly
    await expect(
      h.accounting.postVerificationChargeOrRefund(accountant, {
        chargeAuthorizationId: 'vc-1',
        divisionId: h.divisionId,
        providerId: 'PREFUND_PROV',
        providerEnvironment: 'SANDBOX',
        method: 'UPI',
        chargeOutcome: 'UNKNOWN',
        amountPaise: 100,
        evidenceReference: 'ev-vc-unk',
      }),
    ).rejects.toThrow(ConflictException);

    const vcPosted = await h.accounting.postVerificationChargeOrRefund(accountant, {
      chargeAuthorizationId: 'vc-1',
      divisionId: h.divisionId,
      providerId: 'PREFUND_PROV',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      chargeOutcome: 'CONFIRMED',
      amountPaise: 100,
      evidenceReference: 'ev-vc-ok',
    });
    expect(vcPosted.postingCategory).toBe('VERIFICATION_FEE');

    // Admin/Accountant financial summary & role/location enforcement
    await expect(h.accounting.getAdminFinancialSummary(dispatcher, OID(301))).rejects.toThrow(ForbiddenException);
    await expect(h.accounting.getAdminFinancialSummary(accountant, OID(301), OID(999))).rejects.toThrow(ForbiddenException);
    const summary = await h.accounting.getAdminFinancialSummary(accountant, OID(301), h.divisionId);
    expect(summary.customerPayablePaise).toBe(20_000);
    expect(summary.postings).toHaveLength(1);
  });
});
