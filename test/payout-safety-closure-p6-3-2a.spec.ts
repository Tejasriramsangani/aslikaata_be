import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { UserStatus } from '../src/modules/identity/schemas/user.schema.js';
import { FinancialPostingService } from '../src/modules/operations/financial-posting.service.js';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import { PayoutAccountingService } from '../src/modules/payment-authorization/payout-accounting.service.js';
import { PayoutClaimService } from '../src/modules/payment-authorization/payout-claim.service.js';
import { PayoutEventService } from '../src/modules/payment-authorization/payout-event.service.js';
import { PayoutFinancialExceptionService } from '../src/modules/payment-authorization/payout-exception.service.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import { PayoutRuntimeService } from '../src/modules/payment-authorization/payout-runtime.service.js';
import { PayoutStatus, SettlementStatus } from '../src/modules/settlements/schemas/settlement.schema.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.ACCOUNTANT };

const ENV_KEYS = [
  'NODE_ENV',
  'PAYOUT_STRICT_EVIDENCE',
  'PAYOUT_EXECUTION_ENABLED',
  'PAYOUT_PROVIDER_ID',
  'PAYOUT_PROVIDER_ENVIRONMENT',
  'PAYOUT_FUNDING_SOURCE_ID',
  'BENEFICIARY_VERIFICATION_PROVIDER_ID',
  'BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT',
  'PAYOUT_KILL_SWITCH',
  'PAYOUT_MERCHANT_CONTEXT',
  'PAYOUT_CREDENTIAL_REFERENCE',
  'PAYOUT_EMERGENCY_SUSPENDED',
  'PAYOUT_ACCOUNT_MAPPING_APPROVED',
  'PAYOUT_DISBURSEMENT_ACCOUNT_CODE',
  'BENEFICIARY_NAME_POLICY_VERSION',
  'BENEFICIARY_NAME_POLICY_MODE',
  'BENEFICIARY_VERIFICATION_VALIDITY_DAYS',
] as const;

const savedEnv = new Map<string, string | undefined>();
for (const key of ENV_KEYS) {
  savedEnv.set(key, process.env[key]);
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    const prev = savedEnv.get(key);
    if (prev === undefined) delete process.env[key];
    else process.env[key] = prev;
  }
});

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 5000;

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

  const applyUpdate = (row: Record<string, any>, update: Record<string, any>) => {
    if (update.$set) Object.assign(row, update.$set);
    if (update.$inc) {
      for (const [k, delta] of Object.entries(update.$inc)) {
        row[k] = Number(row[k] ?? 0) + Number(delta);
      }
    }
    if (!update.$set && !update.$inc) Object.assign(row, update);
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
      applyUpdate(row, update);
      return queryChain([row], true);
    },
    findByIdAndUpdate(id: any, update: Record<string, any>) {
      const row = rows.find((r) => String(r._id) === String(id));
      if (!row) return queryChain([], true);
      applyUpdate(row, update);
      return queryChain([row], true);
    },
    updateOne(filter: Record<string, any>, update: Record<string, any>) {
      const row = rows.find((r) => matchFilter(r, filter));
      if (!row) return { exec: async () => ({ modifiedCount: 0 }), modifiedCount: 0 };
      applyUpdate(row, update);
      return { exec: async () => ({ modifiedCount: 1 }), modifiedCount: 1 };
    },
    async countDocuments(filter: Record<string, any> = {}) {
      return rows.filter((r) => matchFilter(r, filter)).length;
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

async function createClosureHarness(options?: { failFirstPosting?: boolean }) {
  const divisionId = OID(10);
  const accounts = makeStore<any>([]);
  const journals = makeStore<any>([]);
  const journalLines = makeStore<any>([]);
  const audits = makeStore<any>([]);
  const outboxStore = makeStore<any>([]);
  const accountingPolicies = makeStore<any>([]);
  const postingRecords = makeStore<any>([]);
  const instructions = makeStore<any>([]);
  const authorizations = makeStore<any>([]);
  const reservations = makeStore<any>([]);
  const settlements = makeStore<any>([]);
  const pickups = makeStore<any>([]);
  const beneficiaries = makeStore<any>([]);
  const selections = makeStore<any>([]);
  const policies = makeStore<any>([]);
  const employees = makeStore<any>([]);
  const users = makeStore<any>([]);
  const auditEvents = makeStore<any>([]);
  const inbox = makeStore<any>([]);
  const providerEvents = makeStore<any>([]);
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

  const financialPosting = new FinancialPostingService(
    accounts as any,
    journals as any,
    journalLines as any,
    audits as any,
    transactions,
  );
  await financialPosting.initializeLocationAccounts(divisionId, { userId: superAdmin.userId, staffRole: 'SUPER_ADMIN' }, {} as any);

  if (options?.failFirstPosting) {
    const orig = financialPosting.post.bind(financialPosting);
    let failedOnce = false;
    vi.spyOn(financialPosting, 'post').mockImplementation(async (...args) => {
      if (!failedOnce) {
        failedOnce = true;
        throw new Error('Transient ledger deadlock during internal posting');
      }
      return orig(...args);
    });
  }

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

  const claims = new PayoutClaimService(instructions as any);
  const verifier = {
    verify: vi.fn(async (raw: any) => raw),
  };
  const payoutEvents = new PayoutEventService(
    instructions as any,
    providerEvents as any,
    inbox as any,
    authorizations as any,
    reservations as any,
    settlements as any,
    employees as any,
    transactions,
    financialPosting,
    outbox,
    verifier as any,
    recovery,
    accounting,
  );

  const submitPayout = vi.fn(async (req: any) => ({
    providerId: 'SYNTH',
    providerEnvironment: 'SANDBOX' as const,
    operationId: req.idempotencyKey,
    providerPayoutReference: `PROV-REF-${req.instructionId}`,
    evidenceReference: `SUB-EV-${req.instructionId}`,
    evidenceFingerprint: sha256(`SUB-EV-${req.instructionId}`),
    outcome: 'ACCEPTED' as const,
    providerStatus: 'ACCEPTED',
    amountPaise: req.amountPaise,
    currency: 'INR' as const,
    observedAt: new Date(),
  }));

  const provider = {
    id: 'SYNTH',
    environment: 'SANDBOX' as const,
    configurationReady: true,
    fundingAccountIdentity: 'SRC-1',
    capabilities: { upiPayouts: true, bankPayouts: true, idempotency: true, statusEnquiry: true, providerManagedFunding: true },
    payoutCreation: { supported: true, execute: submitPayout },
    statusEnquiry: { supported: true },
    fundingEnquiry: { supported: true, execute: async () => 500_000 },
    errorNormalization: { supported: false },
    idempotentSubmission: true,
    submitPayout,
  };

  const runtime = new PayoutRuntimeService(
    instructions as any,
    authorizations as any,
    pickups as any,
    beneficiaries as any,
    selections as any,
    reservations as any,
    policies as any,
    settlements as any,
    employees as any,
    users as any,
    auditEvents as any,
    transactions,
    claims,
    payoutEvents,
    financialPosting,
    provider as any,
    { check: async () => ({ safe: true, evidenceReference: 'SAFE-CHK-1' }) },
    undefined,
    undefined,
    { checkAvailableFundingPaise: async () => 500_000 } as any,
    undefined,
    recovery,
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
    authorizations,
    reservations,
    settlements,
    pickups,
    beneficiaries,
    selections,
    policies,
    employees,
    users,
    inbox,
    providerEvents,
    exceptions,
    exceptionEvents,
    financialPosting,
    recovery,
    accounting,
    exceptionService,
    payoutEvents,
    runtime,
    provider,
  };
}

async function seedDispatchableReplacementContext(
  h: Awaited<ReturnType<typeof createClosureHarness>>,
  opts: { instructionId: string; pickupId: string; settlementId: string; authorizationId: string; reservationId: string; amountPaise: number },
) {
  const customerId = OID(801);
  const empProfileId = OID(802);
  const empUserId = OID(803);
  const beneficiaryId = OID(804);
  const selectionId = OID(805);
  const summaryHash = sha256(`summary:${opts.pickupId}:${opts.amountPaise}`);

  await h.users.create([
    { _id: customerId, status: UserStatus.ACTIVE },
    { _id: empUserId, status: UserStatus.ACTIVE },
  ]);
  await h.employees.create({
    _id: empProfileId,
    userId: empUserId,
    status: EmployeeStatus.APPROVED,
    paymentIdentityFingerprints: ['fp-customer-1'],
  });
  await h.beneficiaries.create({
    _id: beneficiaryId,
    customerId,
    active: true,
    blocked: false,
    approvalStatus: 'APPROVED',
    method: 'UPI',
    verificationMethod: 'UPI',
    verificationStatus: 'VERIFIED',
    verificationVersion: 1,
    verificationFingerprint: 'fp-customer-1',
    verificationSource: 'SYNTH_VERIFY',
    verificationEnvironment: 'SANDBOX',
    verificationReference: 'ver-ref-1',
    verificationNameDecision: 'EXACT_MATCH',
    verificationNamePolicyVersion: 'v1',
    verifiedAt: new Date(),
    verificationExpiresAt: new Date(Date.now() + 86_400_000),
    version: 1,
    fingerprint: 'fp-customer-1',
  });
  await h.selections.create({
    _id: selectionId,
    beneficiaryId,
    beneficiaryVersion: 1,
    customerId,
    employeeProfileId: empProfileId,
    divisionId: h.divisionId,
    method: 'UPI',
    maskedDestination: '****@upi',
    summaryHash,
    amountPaise: opts.amountPaise,
    active: true,
    committedAt: new Date(),
    approvalStatus: 'APPROVED',
    verificationStatus: 'VERIFIED',
  });
  await h.policies.create([
    { key: 'COMPANY', active: true, suspended: false, revision: 1 },
    { key: `EMPLOYEE:${empProfileId}`, active: true, suspended: false, revision: 1 },
  ]);
  await h.reservations.create({
    _id: opts.reservationId,
    state: 'COMMITTED',
    committedPaise: opts.amountPaise,
    summaryHash,
    pickupId: opts.pickupId,
    divisionId: h.divisionId,
    employeeProfileId: empProfileId,
    companyPolicyRevision: 1,
    employeePolicyRevision: 1,
  });
  await h.authorizations.create({
    _id: opts.authorizationId,
    status: 'COMMITTED',
    purpose: 'ONLINE_PAYOUT_AUTHORIZATION',
    committedAt: new Date(),
    amountPaise: opts.amountPaise,
    currency: 'INR',
    pickupId: opts.pickupId,
    reservationId: opts.reservationId,
    divisionId: h.divisionId,
    customerId,
    employeeProfileId: empProfileId,
    method: 'UPI',
    maskedDestination: '****@upi',
    beneficiaryId,
    selectionId,
    beneficiaryVersion: 1,
    customerApprovedAt: new Date(),
    verifiedAt: new Date(),
    summaryHash,
  });
  await h.pickups.create({
    _id: opts.pickupId,
    customerId,
    assignment: { employeeProfileId: empProfileId },
    confirmation: { summaryHash },
    totals: { totalAmount: opts.amountPaise },
  });
  await h.settlements.create({
    _id: opts.settlementId,
    pickupId: opts.pickupId,
    status: SettlementStatus.COMPLETED,
    payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
    amount: opts.amountPaise,
    type: 'UPI',
  });

  // Release replacement instruction to DISPATCH_ELIGIBLE for sandbox execution
  await h.instructions.updateOne(
    { _id: opts.instructionId },
    {
      $set: {
        customerId,
        employeeProfileId: empProfileId,
        payoutProviderId: 'SYNTH',
        payoutProviderEnvironment: 'SANDBOX',
        fundingSourceReference: 'SRC-1',
        providerId: null,
        state: 'DISPATCH_ELIGIBLE',
        dispatchEligible: true,
        claimVersion: 0,
        attemptCount: 0,
        submissionIntentAt: null,
      },
    },
  );
}

describe('P6.3.2A Financial Safety Closure Before Application Integration', () => {
  it('enforces mandatory PayoutEvidenceInbox even in development without PAYOUT_STRICT_EVIDENCE', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.PAYOUT_STRICT_EVIDENCE;

    const h = await createClosureHarness();
    const policy = await h.accounting.proposePolicy(accountant, {
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      fundingModel: 'PREFUNDED_PROVIDER',
      principalCreditAccountCode: 'PROVIDER_HELD_FUNDS',
      feeCreditAccountCode: 'PROVIDER_HELD_FUNDS',
      verificationCreditAccountCode: 'PROVIDER_HELD_FUNDS',
      allowPartialReversalAccounting: true,
    });
    await h.accounting.approveProposedPolicy(superAdmin, String(policy._id));

    await expect(
      h.accounting.postFundingTransfer(accountant, {
        divisionId: h.divisionId,
        providerId: 'SYNTH',
        providerEnvironment: 'SANDBOX',
        method: 'UPI',
        amountPaise: 100_000,
        transferReference: 'FT-NO-EVIDENCE',
        evidenceReference: 'MISSING-EV-1',
      }),
    ).rejects.toThrow(ConflictException);

    await h.inbox.create({
      providerId: 'SYNTH',
      environment: 'SANDBOX',
      evidenceReference: 'AUTH-FT-1',
      authenticationResult: 'AUTHENTICATED',
      amountPaise: 100_000,
    });
    const ft = await h.accounting.postFundingTransfer(accountant, {
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      amountPaise: 100_000,
      transferReference: 'FT-OK-1',
      evidenceReference: 'AUTH-FT-1',
    });
    expect(ft.postingCategory).toBe('FUNDING_TRANSFER');
  });

  it('enforces persisted 2-step accounting policy maker-checker lifecycle (propose -> approve)', async () => {
    const h = await createClosureHarness();
    const proposed = await h.accounting.proposePolicy(accountant, {
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'BANK_TRANSFER',
      fundingModel: 'DIRECT_BANK',
      principalCreditAccountCode: 'BANK',
    });
    expect(proposed.status).toBe('PENDING_APPROVAL');
    expect(proposed.proposedBy).toBe(accountant.userId);

    // Self-approval blocked
    await expect(h.accounting.approveProposedPolicy(accountant, String(proposed._id))).rejects.toThrow(ForbiddenException);

    // Independent approval succeeds atomically
    const approved = await h.accounting.approveProposedPolicy(superAdmin, String(proposed._id));
    expect(approved.status).toBe('APPROVED');
    expect(approved.approvedBy).toBe(superAdmin.userId);

    // Duplicate approval rejected
    await expect(h.accounting.approveProposedPolicy(superAdmin, String(proposed._id))).rejects.toThrow(ConflictException);
  });

  it('enforces exact canonical integer-paise customer obligation & repayment commitment accounting (Section 7)', async () => {
    const h = await createClosureHarness();
    const summary = h.exceptionService.computeObligationSummary({
      approvedPurchasePaise: 100_000,
      originalConfirmedPaise: 100_000,
      confirmedReversedPaise: 40_000,
      confirmedReplacementPaise: 15_000,
      activeRepaymentCommitmentPaise: 10_000,
    });
    expect(summary.effectivePaidPaise).toBe(75_000);
    expect(summary.outstandingObligationPaise).toBe(25_000);
    expect(summary.availableAdditionalRepaymentPaise).toBe(15_000);

    // Rejects replacement without nonExecutionConfirmed or originalOperationLocked
    const unlocked = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'locked-check:1',
      category: 'EXTERNAL_PAYMENT_DEFINITIVELY_FAILED',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 50_000,
      nonExecutionConfirmed: false,
      originalOperationLocked: false,
      evidenceReference: 'EV-LOCK-1',
      reason: 'Missing lock & non-execution proof',
    });
    await expect(
      h.exceptionService.requestControlledRepayment(accountant, String(unlocked._id), {
        requestedAmountPaise: 50_000,
        evidenceReference: 'EV-LOCK-1',
        beneficiaryVersion: 1,
        destinationSnapshot: 'enc:v1:dest',
        reason: 'Unsafe repayment without lock',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('Scenario A — Definitive failure -> replacement instruction -> REAL PayoutRuntimeService & PayoutEventService -> OutboxService -> closure', async () => {
    process.env.PAYOUT_EXECUTION_ENABLED = 'true';
    process.env.PAYOUT_PROVIDER_ID = 'SYNTH';
    process.env.PAYOUT_PROVIDER_ENVIRONMENT = 'SANDBOX';
    process.env.PAYOUT_FUNDING_SOURCE_ID = 'SRC-1';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID = 'SYNTH_VERIFY';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT = 'SANDBOX';
    process.env.PAYOUT_KILL_SWITCH = 'false';
    process.env.PAYOUT_CREDENTIAL_REFERENCE = 'cred-ref-1';
    process.env.PAYOUT_EMERGENCY_SUSPENDED = 'false';
    process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = 'true';
    process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = 'BANK';
    process.env.BENEFICIARY_NAME_POLICY_VERSION = 'v1';
    process.env.BENEFICIARY_NAME_POLICY_MODE = 'EXACT';
    process.env.BENEFICIARY_VERIFICATION_VALIDITY_DAYS = '90';
    process.env.PAYOUT_MERCHANT_CONTEXT = 'DEFAULT';
    process.env.PAYOUT_CREDENTIAL_REFERENCE = 'cred-ref-1';
    process.env.PAYOUT_EMERGENCY_SUSPENDED = 'false';
    process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = 'true';
    process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = 'BANK';
    process.env.BENEFICIARY_NAME_POLICY_VERSION = 'v1';
    process.env.BENEFICIARY_NAME_POLICY_MODE = 'EXACT';
    process.env.BENEFICIARY_VERIFICATION_VALIDITY_DAYS = '90';

    const h = await createClosureHarness();
    const policy = await h.accounting.proposePolicy(accountant, {
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      fundingModel: 'DIRECT_BANK',
      principalCreditAccountCode: 'BANK',
    });
    await h.accounting.approveProposedPolicy(superAdmin, String(policy._id));

    const exc = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'scn-a:def-fail',
      category: 'EXTERNAL_PAYMENT_DEFINITIVELY_FAILED',
      severity: 'HIGH_PRIORITY',
      divisionId: h.divisionId,
      pickupId: OID(701),
      customerId: OID(801),
      employeeProfileId: OID(802),
      instructionId: OID(700),
      settlementId: OID(704),
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 50_000,
      effectivePaidPaise: 0,
      nonExecutionConfirmed: true,
      originalOperationLocked: true,
      evidenceReference: 'AUTH-NON-EXEC-700',
      reason: 'Definitive bank rejection',
    });

    await h.exceptionService.investigateException(accountant, String(exc._id), 'Verified non-execution', h.divisionId);
    await h.exceptionService.requestControlledRepayment(accountant, String(exc._id), {
      requestedAmountPaise: 50_000,
      evidenceReference: 'AUTH-NON-EXEC-700',
      beneficiaryVersion: 1,
      destinationSnapshot: 'enc:v1:dest-700',
      reason: 'Controlled replacement for 50,000 paise',
    });
    await h.exceptionService.approveControlledRepayment(superAdmin, String(exc._id), 'Approved independent replacement');

    const { replacementInstruction } = await h.exceptionService.consumeRepaymentApprovalAndCreateInstruction(String(exc._id), {
      authorizationId: OID(750),
      reservationId: OID(751),
      settlementId: OID(704),
      pickupId: OID(701),
      method: 'UPI',
      maskedDestination: '****@upi',
      encryptedDestinationSnapshot: 'enc:v1:dest-700',
      destinationKeyVersion: 1,
    });

    await seedDispatchableReplacementContext(h, {
      instructionId: String(replacementInstruction._id),
      pickupId: OID(701),
      settlementId: OID(704),
      authorizationId: OID(750),
      reservationId: OID(751),
      amountPaise: 50_000,
    });

    // Execute replacement instruction through REAL PayoutRuntimeService
    const runResult = await h.runtime.runOnce(String(replacementInstruction._id));
    expect(runResult?.state).toBe('PROVIDER_ACCEPTED');
    expect(h.provider.submitPayout).toHaveBeenCalledTimes(1);

    // Finalize through REAL PayoutEventService webhook -> FinancialPostingService + PayoutAccountingService
    await h.payoutEvents.process({
      eventId: 'wh-scn-a-success',
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      evidenceFingerprint: sha256('wh-scn-a-success'),
      source: 'WEBHOOK',
      fundingContextId: 'SRC-1',
      operationId: sha256(`aslikaata:payout:${String(replacementInstruction._id)}`).slice(0, 32),
      authenticationMethod: 'HMAC_SHA256',
      paymentMethod: 'UPI',
      providerStatus: 'PROCESSED',
      outcome: 'SUCCESSFUL',
      instructionId: String(replacementInstruction._id),
      providerPayoutReference: `PROV-REF-${String(replacementInstruction._id)}`,
      evidenceReference: 'WH-EV-A-1',
      amountPaise: 50_000,
      currency: 'INR',
      occurredAt: new Date(),
    });

    const settled = await h.settlements.findById(OID(704)).exec();
    expect(settled?.payoutStatus).toBe(PayoutStatus.CONFIRMED);

    const closed = await h.exceptionService.closeException(
      superAdmin,
      String(exc._id),
      'Replacement payout confirmed via runtime & webhook',
      { effectivePaidAfterReplacementPaise: 50_000 },
    );
    expect(closed.status).toBe('RESOLVED');
    expect(closed.outstandingObligationPaise).toBe(0);
    expect(h.outboxStore.rows.some((r) => r.eventType === 'payout.exception.closed')).toBe(true);
  });

  it('Scenario B — External success with internal posting failure retries posting without creating a second external payout', async () => {
    process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = 'true';
    process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = 'BANK';
    process.env.BENEFICIARY_NAME_POLICY_VERSION = 'v1';
    process.env.BENEFICIARY_NAME_POLICY_MODE = 'EXACT';
    process.env.BENEFICIARY_VERIFICATION_VALIDITY_DAYS = '90';
    const h = await createClosureHarness({ failFirstPosting: true });
    const instId = OID(900);
    const pickupId = OID(901);
    const settlementId = OID(904);
    const authId = OID(950);
    const resId = OID(951);
    const summaryHash = sha256(`summary:${pickupId}:30000`);

    await h.accounting.createApprovedPolicy(accountant, {
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      fundingModel: 'DIRECT_BANK',
      principalCreditAccountCode: 'BANK',
    });
    await h.reservations.create({
      _id: resId,
      state: 'COMMITTED',
      committedPaise: 30_000,
      summaryHash,
      pickupId,
      divisionId: h.divisionId,
      employeeProfileId: OID(802),
    });
    await h.authorizations.create({
      _id: authId,
      status: 'COMMITTED',
      committedAt: new Date(),
      customerApprovedAt: new Date(),
      verifiedAt: new Date(),
      method: 'UPI',
      customerId: OID(801),
      employeeProfileId: OID(802),
      divisionId: h.divisionId,
      pickupId,
      amountPaise: 30_000,
      currency: 'INR',
      reservationId: resId,
      summaryHash,
    });
    await h.instructions.create({
      _id: instId,
      pickupId,
      settlementId,
      authorizationId: authId,
      reservationId: resId,
      divisionId: h.divisionId,
      customerId: OID(801),
      employeeProfileId: OID(802),
      method: 'UPI',
      amountPaise: 30_000,
      currency: 'INR',
      state: 'PROVIDER_ACCEPTED',
      dispatchEligible: true,
      submissionIntentAt: new Date(),
      fundingSourceReference: 'SRC-1',
      payoutProviderId: 'SYNTH',
      payoutProviderEnvironment: 'SANDBOX',
      providerId: 'SYNTH',
      providerOperationId: 'op-scn-b',
      providerPayoutReference: 'PROV-B-1',
    });
    await h.settlements.create({
      _id: settlementId,
      pickupId,
      status: SettlementStatus.COMPLETED,
      payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
      amount: 30_000,
      type: 'UPI',
    });

    // First webhook fails during internal FinancialPostingService; PayoutEventService retains evidence for retry
    const evResult = await h.payoutEvents.process({
      eventId: 'wh-scn-b-1',
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      evidenceFingerprint: sha256('wh-scn-b-1'),
      source: 'WEBHOOK',
      fundingContextId: 'SRC-1',
      operationId: 'op-scn-b',
      authenticationMethod: 'HMAC_SHA256',
      paymentMethod: 'UPI',
      providerStatus: 'PROCESSED',
      outcome: 'SUCCESSFUL',
      instructionId: instId,
      providerPayoutReference: 'PROV-B-1',
      evidenceReference: 'WH-EV-B-1',
      amountPaise: 30_000,
      currency: 'INR',
      occurredAt: new Date(),
    });
    expect((evResult as any).pendingInternalFinalization).toBe(true);
    expect(evResult.state).toBe('PENDING_CONFIRMATION');

    const exc = await h.exceptionService.createOrUpdateException({
      exceptionKey: `internal-post:${instId}`,
      category: 'EXTERNAL_SUCCESS_INTERNAL_POSTING_PENDING',
      severity: 'CRITICAL',
      divisionId: h.divisionId,
      pickupId,
      instructionId: instId,
      settlementId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 30_000,
      effectivePaidPaise: 30_000,
      evidenceReference: 'WH-EV-B-1',
      reason: 'External payout succeeded but internal ledger posting failed',
    });

    // Cannot close without journalId
    await expect(
      h.exceptionService.closeException(superAdmin, String(exc._id), 'Premature close without journal'),
    ).rejects.toThrow(ConflictException);

    // Retry internal posting cleanly without creating any second payout
    const payable = await h.financialPosting.accountId('PICKUP_PAYABLES', h.divisionId, {} as any);
    const bank = await h.financialPosting.accountId('BANK', h.divisionId, {} as any);
    const journal = await h.financialPosting.post(
      {
        currency: 'INR',
        sourceType: 'PAYOUT_INSTRUCTION',
        sourceId: instId,
        postingType: 'PICKUP_ONLINE_PAYOUT',
        idempotencyKey: `payout:${instId}:confirmed`,
        divisionId: h.divisionId,
        actorId: superAdmin.userId,
        actorRole: 'SUPER_ADMIN',
        effectiveAt: new Date(),
        lines: [
          { accountId: payable, debitPaise: 30_000, creditPaise: 0, serviceLocationId: h.divisionId, memo: 'Retry confirmed payout' },
          { accountId: bank, debitPaise: 0, creditPaise: 30_000, serviceLocationId: h.divisionId, memo: 'Retry confirmed payout bank' },
        ],
      },
      {} as any,
    );
    exc.journalId = String(journal._id);
    await exc.save();

    const closed = await h.exceptionService.closeException(
      superAdmin,
      String(exc._id),
      'Internal posting retried and linked cleanly',
    );
    expect(closed.status).toBe('RESOLVED');
    expect(h.provider.submitPayout).not.toHaveBeenCalled();
  });

  it('Scenario C, D & E — Partial reversal runtime closure, material conflict hold, fee refund ceilings & suspense reclassification', async () => {
    process.env.PAYOUT_EXECUTION_ENABLED = 'true';
    process.env.PAYOUT_PROVIDER_ID = 'SYNTH';
    process.env.PAYOUT_PROVIDER_ENVIRONMENT = 'SANDBOX';
    process.env.PAYOUT_FUNDING_SOURCE_ID = 'SRC-1';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID = 'SYNTH_VERIFY';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT = 'SANDBOX';
    process.env.PAYOUT_KILL_SWITCH = 'false';
    process.env.PAYOUT_CREDENTIAL_REFERENCE = 'cred-ref-1';
    process.env.PAYOUT_EMERGENCY_SUSPENDED = 'false';
    process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = 'true';
    process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = 'BANK';
    process.env.BENEFICIARY_NAME_POLICY_VERSION = 'v1';
    process.env.BENEFICIARY_NAME_POLICY_MODE = 'EXACT';
    process.env.BENEFICIARY_VERIFICATION_VALIDITY_DAYS = '90';

    const h = await createClosureHarness();
    const policy = await h.accounting.proposePolicy(accountant, {
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      fundingModel: 'PREFUNDED_PROVIDER',
      principalCreditAccountCode: 'PROVIDER_HELD_FUNDS',
      feeCreditAccountCode: 'PROVIDER_HELD_FUNDS',
      verificationCreditAccountCode: 'PROVIDER_HELD_FUNDS',
      allowPartialReversalAccounting: true,
    });
    await h.accounting.approveProposedPolicy(superAdmin, String(policy._id));

    // Scenario C: Partial reversal (50,000 paid, 20,000 reversed)
    const revExc = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'scn-c:part-rev',
      category: 'PARTIAL_REVERSAL',
      divisionId: h.divisionId,
      pickupId: OID(1101),
      customerId: OID(801),
      employeeProfileId: OID(802),
      settlementId: OID(1104),
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 50_000,
      effectivePaidPaise: 30_000,
      confirmedReversedPaise: 20_000,
      originalOperationLocked: true,
      evidenceReference: 'REV-20K',
      reason: 'Partial reversal 20,000 paise',
    });

    await h.inbox.create({
      providerId: 'SYNTH',
      environment: 'SANDBOX',
      evidenceReference: 'REV-20K',
      authenticationResult: 'AUTHENTICATED',
      amountPaise: 20_000,
    });
    await h.exceptionService.proposeCompensation(accountant, String(revExc._id), {
      compensationType: 'REVERSAL_COMPENSATION',
      amountPaise: 20_000,
      debitAccountCode: 'REVERSAL_CLEARING',
      creditAccountCode: 'PICKUP_PAYABLES',
      evidenceReference: 'REV-20K',
      reason: 'Restore 20,000 paise customer payable',
    });
    await h.exceptionService.approveAndPostCompensation(superAdmin, String(revExc._id), 'Approved reversal compensation');

    await h.inbox.create({
      providerId: 'SYNTH',
      environment: 'SANDBOX',
      evidenceReference: 'STMT-RET-20K',
      authenticationResult: 'AUTHENTICATED',
      amountPaise: 20_000,
    });
    await h.exceptionService.recordFundsReturn(accountant, String(revExc._id), {
      returnAmountPaise: 20_000,
      returnReference: 'RET-20K',
      evidenceReference: 'STMT-RET-20K',
      creditTargetAccountCode: 'PROVIDER_HELD_FUNDS',
    });

    await h.exceptionService.requestControlledRepayment(accountant, String(revExc._id), {
      requestedAmountPaise: 20_000,
      evidenceReference: 'REV-20K',
      beneficiaryVersion: 1,
      destinationSnapshot: 'enc:v1:dest-rev',
      reason: 'Repay restored 20,000 obligation',
    });
    await h.exceptionService.approveControlledRepayment(superAdmin, String(revExc._id), 'Approved partial reversal repayment');
    const { replacementInstruction } = await h.exceptionService.consumeRepaymentApprovalAndCreateInstruction(String(revExc._id), {
      authorizationId: OID(1150),
      reservationId: OID(1151),
      settlementId: OID(1104),
      pickupId: OID(1101),
      method: 'UPI',
      maskedDestination: '****@upi',
      encryptedDestinationSnapshot: 'enc:v1:dest-rev',
      destinationKeyVersion: 1,
    });
    await seedDispatchableReplacementContext(h, {
      instructionId: String(replacementInstruction._id),
      pickupId: OID(1101),
      settlementId: OID(1104),
      authorizationId: OID(1150),
      reservationId: OID(1151),
      amountPaise: 20_000,
    });
    const runC = await h.runtime.runOnce(String(replacementInstruction._id));
    expect(runC?.state).toBe('PROVIDER_ACCEPTED');

    const closedC = await h.exceptionService.closeException(
      superAdmin,
      String(revExc._id),
      'Partial reversal compensated, funds returned, replacement confirmed',
      { effectivePaidAfterReplacementPaise: 20_000 },
    );
    expect(closedC.status).toBe('RESOLVED');
    expect(closedC.outstandingObligationPaise).toBe(0);

    // Scenario D: Conflicting material evidence blocks closure
    const conflictExc = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'scn-d:conflict',
      category: 'CONFLICTING_PROVIDER_EVIDENCE',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 25_000,
      evidenceReference: 'EV-D-1',
      reason: 'Initial timeout',
    });
    await h.exceptionService.createOrUpdateException({
      exceptionKey: 'scn-d:conflict',
      category: 'CONFLICTING_PROVIDER_EVIDENCE',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 25_000,
      evidenceReference: 'EV-D-2',
      isMaterialConflict: true,
      reason: 'Second conflicting provider event',
    });
    await expect(
      h.exceptionService.requestControlledRepayment(accountant, String(conflictExc._id), {
        requestedAmountPaise: 25_000,
        evidenceReference: 'EV-D-2',
        beneficiaryVersion: 1,
        destinationSnapshot: 'enc:v1:dest',
        reason: 'Unsafe repayment during conflict',
      }),
    ).rejects.toThrow(ConflictException);

    // Scenario E: Verification fee refund ceiling + suspense reclassification closes without customer repayment
    await h.inbox.create([
      { providerId: 'SYNTH', environment: 'SANDBOX', evidenceReference: 'VC-CHG-1', authenticationResult: 'AUTHENTICATED', amountPaise: 100 },
      { providerId: 'SYNTH', environment: 'SANDBOX', evidenceReference: 'VC-REF-1', authenticationResult: 'AUTHENTICATED', amountPaise: 60 },
      { providerId: 'SYNTH', environment: 'SANDBOX', evidenceReference: 'VC-REF-2', authenticationResult: 'AUTHENTICATED', amountPaise: 50 },
      { providerId: 'SYNTH', environment: 'SANDBOX', evidenceReference: 'SUSP-EV-1', authenticationResult: 'AUTHENTICATED', amountPaise: 1_500 },
    ]);
    await h.accounting.postVerificationChargeOrRefund(accountant, {
      chargeAuthorizationId: 'vc-auth-e1',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      chargeOutcome: 'CONFIRMED',
      amountPaise: 100,
      evidenceReference: 'VC-CHG-1',
    });
    await h.accounting.postVerificationChargeOrRefund(accountant, {
      chargeAuthorizationId: 'vc-auth-e1',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      chargeOutcome: 'REFUNDED',
      amountPaise: 60,
      refundReference: 'vc-ref-1',
      evidenceReference: 'VC-REF-1',
    });
    await expect(
      h.accounting.postVerificationChargeOrRefund(accountant, {
        chargeAuthorizationId: 'vc-auth-e1',
        divisionId: h.divisionId,
        providerId: 'SYNTH',
        providerEnvironment: 'SANDBOX',
        method: 'UPI',
        chargeOutcome: 'REFUNDED',
        amountPaise: 50,
        refundReference: 'vc-ref-2',
        evidenceReference: 'VC-REF-2',
      }),
    ).rejects.toThrow(ConflictException);

    const feeExc = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'scn-e:suspense',
      category: 'UNMATCHED_PROVIDER_TRANSACTION',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 1_500,
      evidenceReference: 'SUSP-EV-1',
      reason: 'Unmatched provider debit reclassified to fee expense',
    });
    // Disallowed account rejected
    await expect(
      h.exceptionService.proposeCompensation(accountant, String(feeExc._id), {
        compensationType: 'SUSPENSE_RECLASSIFICATION',
        amountPaise: 1_500,
        debitAccountCode: 'REVENUE',
        creditAccountCode: 'BANK',
        evidenceReference: 'SUSP-EV-1',
        reason: 'Invalid account attempt',
      }),
    ).rejects.toThrow(BadRequestException);

    await h.exceptionService.proposeCompensation(accountant, String(feeExc._id), {
      compensationType: 'SUSPENSE_RECLASSIFICATION',
      amountPaise: 1_500,
      debitAccountCode: 'PAYOUT_FEE_EXPENSE',
      creditAccountCode: 'PROVIDER_HELD_FUNDS',
      evidenceReference: 'SUSP-EV-1',
      reason: 'Reclassify unmatched debit to payout fee expense',
    });
    await h.exceptionService.approveAndPostCompensation(superAdmin, String(feeExc._id), 'Approved suspense reclassification');
    const closedE = await h.exceptionService.closeException(
      superAdmin,
      String(feeExc._id),
      'Fee/suspense exception resolved without customer repayment',
    );
    expect(closedE.status).toBe('RESOLVED');
  });
});
