import { ConflictException, ForbiddenException } from '@nestjs/common';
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
import { AdminPayoutEnquiryController } from '../src/modules/payment-authorization/payout-evidence.controller.js';
import { PayoutFinancialExceptionService } from '../src/modules/payment-authorization/payout-exception.service.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import { PayoutRuntimeService } from '../src/modules/payment-authorization/payout-runtime.service.js';
import { PayoutStatus, SettlementStatus } from '../src/modules/settlements/schemas/settlement.schema.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.ACCOUNTANT };
const dispatcher: CurrentUserPayload = { userId: OID(3), roles: ['ADMIN'] as any, staffRole: StaffRole.DISPATCHER };

const ENV_KEYS = [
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
for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);

afterEach(() => {
  for (const key of ENV_KEYS) {
    const prev = savedEnv.get(key);
    if (prev === undefined) delete process.env[key];
    else process.env[key] = prev;
  }
});

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 7000;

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
      skip(n: number) { result = result.slice(n); return chain; },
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

async function createAppIntegrationHarness(opts?: { outcome?: 'ACCEPTED' | 'UNKNOWN' }) {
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
    { verify: vi.fn(async (raw: any) => raw) } as any,
    recovery,
    accounting,
  );

  const submitOutcome = opts?.outcome ?? 'ACCEPTED';
  const submitPayout = vi.fn(async (req: any) => ({
    providerId: 'SYNTH',
    providerEnvironment: 'SANDBOX' as const,
    operationId: req.idempotencyKey,
    providerPayoutReference: `PROV-REF-${req.instructionId}`,
    evidenceReference: `SUB-EV-${req.instructionId}`,
    evidenceFingerprint: sha256(`SUB-EV-${req.instructionId}`),
    outcome: submitOutcome,
    providerStatus: submitOutcome,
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
    statusEnquiry: { supported: true, execute: vi.fn(async () => ({ outcome: 'UNKNOWN' as const, observedAt: new Date() })) },
    fundingEnquiry: { supported: true, execute: async () => 500_000 },
    errorNormalization: { supported: false },
    idempotentSubmission: true,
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
    { check: async () => ({ safe: true, evidenceReference: 'SAFE-1' }) },
    undefined,
    undefined,
    undefined,
    undefined,
    recovery,
  );

  const adminController = new AdminPayoutEnquiryController(
    runtime,
    instructions as any,
    inbox as any,
    undefined,
    provider as any,
    undefined,
    undefined,
    undefined,
    recovery,
    undefined,
    accounting,
    exceptionService,
  );

  return {
    divisionId,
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
    exceptions,
    recovery,
    accounting,
    exceptionService,
    payoutEvents,
    runtime,
    adminController,
    submitPayout,
  };
}

async function seedPickupPayout(
  h: Awaited<ReturnType<typeof createAppIntegrationHarness>>,
  opts: { method: 'UPI' | 'BANK_TRANSFER'; amountPaise: number; instId: string; pickupId: string; settlementId: string; seedBase?: number },
) {
  const b = opts.seedBase ?? 800;
  const customerId = OID(b + 1);
  const empProfileId = OID(b + 2);
  const empUserId = OID(b + 3);
  const beneficiaryId = OID(b + 4);
  const selectionId = OID(b + 5);
  const authId = OID(b + 6);
  const resId = OID(b + 7);
  const summaryHash = sha256(`summary:${opts.pickupId}:${opts.amountPaise}`);

  await h.users.create([
    { _id: customerId, status: UserStatus.ACTIVE },
    { _id: empUserId, status: UserStatus.ACTIVE },
  ]);
  await h.employees.create({ _id: empProfileId, userId: empUserId, status: EmployeeStatus.APPROVED, paymentIdentityFingerprints: ['fp-1'] });
  await h.beneficiaries.create({
    _id: beneficiaryId,
    customerId,
    active: true,
    blocked: false,
    approvalStatus: 'APPROVED',
    method: opts.method,
    verificationMethod: opts.method,
    verificationStatus: 'VERIFIED',
    verificationVersion: 1,
    verificationFingerprint: 'fp-1',
    verificationSource: 'SYNTH_VERIFY',
    verificationEnvironment: 'SANDBOX',
    verificationReference: 'ver-1',
    verificationNameDecision: 'EXACT_MATCH',
    verificationNamePolicyVersion: 'v1',
    verifiedAt: new Date(),
    verificationExpiresAt: new Date(Date.now() + 86_400_000),
    version: 1,
    fingerprint: 'fp-1',
  });
  await h.selections.create({
    _id: selectionId,
    beneficiaryId,
    beneficiaryVersion: 1,
    customerId,
    employeeProfileId: empProfileId,
    divisionId: h.divisionId,
    method: opts.method,
    maskedDestination: opts.method === 'UPI' ? 'cust@upi' : 'XXXX1234',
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
    _id: resId,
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
    _id: authId,
    status: 'COMMITTED',
    purpose: 'ONLINE_PAYOUT_AUTHORIZATION',
    committedAt: new Date(),
    amountPaise: opts.amountPaise,
    currency: 'INR',
    pickupId: opts.pickupId,
    reservationId: resId,
    divisionId: h.divisionId,
    customerId,
    employeeProfileId: empProfileId,
    method: opts.method,
    maskedDestination: opts.method === 'UPI' ? 'cust@upi' : 'XXXX1234',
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
    type: opts.method,
  });
  await h.instructions.create({
    _id: opts.instId,
    idempotencyKey: `idem:${opts.instId}`,
    pickupId: opts.pickupId,
    settlementId: opts.settlementId,
    authorizationId: authId,
    reservationId: resId,
    customerId,
    employeeProfileId: empProfileId,
    divisionId: h.divisionId,
    amountPaise: opts.amountPaise,
    currency: 'INR',
    method: opts.method,
    maskedDestination: opts.method === 'UPI' ? 'cust@upi' : 'XXXX1234',
    encryptedDestinationSnapshot: 'enc:v1:dest',
    destinationKeyVersion: 1,
    payoutProviderId: 'SYNTH',
    payoutProviderEnvironment: 'SANDBOX',
    fundingSourceReference: 'SRC-1',
    providerId: null,
    state: 'DISPATCH_ELIGIBLE',
    dispatchEligible: true,
    claimVersion: 0,
    attemptCount: 0,
    submissionIntentAt: null,
  });
  return customerId;
}

describe('P6.3.3 Admin, Employee & Customer Cross-Application Payment Integration', () => {
  it('Scenarios A & B — Complete UPI and BANK_TRANSFER automatic payout journeys visible truthfully in Customer & Admin APIs', async () => {
    process.env.PAYOUT_EXECUTION_ENABLED = 'true';
    process.env.PAYOUT_PROVIDER_ID = 'SYNTH';
    process.env.PAYOUT_PROVIDER_ENVIRONMENT = 'SANDBOX';
    process.env.PAYOUT_FUNDING_SOURCE_ID = 'SRC-1';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID = 'SYNTH_VERIFY';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT = 'SANDBOX';
    process.env.PAYOUT_KILL_SWITCH = 'false';
    process.env.PAYOUT_MERCHANT_CONTEXT = 'DEFAULT';
    process.env.PAYOUT_CREDENTIAL_REFERENCE = 'cred-ref-1';
    process.env.PAYOUT_EMERGENCY_SUSPENDED = 'false';
    process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = 'true';
    process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = 'BANK';
    process.env.BENEFICIARY_NAME_POLICY_VERSION = 'v1';
    process.env.BENEFICIARY_NAME_POLICY_MODE = 'EXACT';
    process.env.BENEFICIARY_VERIFICATION_VALIDITY_DAYS = '90';

    const h = await createAppIntegrationHarness();
    // Admin proposes & Super Admin approves accounting policy via controller (no bypass!)
    const upiProposal = await h.adminController.createAccountingPolicy(accountant, {
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      fundingModel: 'DIRECT_BANK',
      principalCreditAccountCode: 'BANK',
    });
    expect(upiProposal.status).toBe('PENDING_APPROVAL');
    await h.adminController.approveAccountingPolicy(superAdmin, String(upiProposal._id));

    const bankProposal = await h.adminController.proposeAccountingPolicy(accountant, {
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      method: 'BANK_TRANSFER',
      fundingModel: 'DIRECT_BANK',
      principalCreditAccountCode: 'BANK',
    });
    await h.adminController.approveAccountingPolicy(superAdmin, String(bankProposal._id));

    // Scenario A: UPI
    const custA = await seedPickupPayout(h, { method: 'UPI', amountPaise: 42_000, instId: OID(501), pickupId: OID(511), settlementId: OID(521) });
    const runA = await h.runtime.runOnce(OID(501));
    expect(runA?.state).toBe('PROVIDER_ACCEPTED');
    // Provider accepted != Customer success
    const beforeConfirm = await h.recovery.getCustomerTruthfulPaymentStatus(custA, OID(511));
    expect(beforeConfirm.paymentStatus).toBe('PENDING');

    await h.payoutEvents.process({
      eventId: 'wh-upi-ok',
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      evidenceFingerprint: sha256('wh-upi-ok'),
      source: 'WEBHOOK',
      fundingContextId: 'SRC-1',
      operationId: sha256(`aslikaata:payout:${OID(501)}`).slice(0, 32),
      authenticationMethod: 'HMAC_SHA256',
      paymentMethod: 'UPI',
      providerStatus: 'PROCESSED',
      outcome: 'SUCCESSFUL',
      instructionId: OID(501),
      providerPayoutReference: `PROV-REF-${OID(501)}`,
      evidenceReference: 'WH-UPI-1',
      amountPaise: 42_000,
      currency: 'INR',
      occurredAt: new Date(),
    });
    const afterConfirm = await h.recovery.getCustomerTruthfulPaymentStatus(custA, OID(511));
    expect(afterConfirm.paymentStatus).toBe('SUCCESSFUL');

    // Scenario B: BANK_TRANSFER
    const custB = await seedPickupPayout(h, { method: 'BANK_TRANSFER', amountPaise: 85_000, instId: OID(601), pickupId: OID(611), settlementId: OID(621), seedBase: 820 });
    const runB = await h.runtime.runOnce(OID(601));
    expect(runB?.state).toBe('PROVIDER_ACCEPTED');
    await h.payoutEvents.process({
      eventId: 'wh-bank-ok',
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      evidenceFingerprint: sha256('wh-bank-ok'),
      source: 'WEBHOOK',
      fundingContextId: 'SRC-1',
      operationId: sha256(`aslikaata:payout:${OID(601)}`).slice(0, 32),
      authenticationMethod: 'HMAC_SHA256',
      paymentMethod: 'BANK_TRANSFER',
      providerStatus: 'PROCESSED',
      outcome: 'SUCCESSFUL',
      instructionId: OID(601),
      providerPayoutReference: `PROV-REF-${OID(601)}`,
      evidenceReference: 'WH-BANK-1',
      amountPaise: 85_000,
      currency: 'INR',
      occurredAt: new Date(),
    });
    expect((await h.recovery.getCustomerTruthfulPaymentStatus(custB, OID(611))).paymentStatus).toBe('SUCCESSFUL');

    // Admin overview & transaction details reflect authoritative counts & null bank balance
    const ov = await h.adminController.overview(accountant, h.divisionId);
    expect(ov.counts.confirmedCount).toBe(2);
    expect(ov.totalsPaise.confirmedPaise).toBe(127_000);
    expect(ov.companyBankBalanceAvailable).toBe(false);
    expect(ov.companyBankBalancePaise).toBeNull();
  });

  it('Scenarios D, F & H — Unknown outcome stays blocked, exception repayment enforces maker-checker, and unauthorized roles are rejected', async () => {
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

    const h = await createAppIntegrationHarness({ outcome: 'UNKNOWN' });
    const custD = await seedPickupPayout(h, { method: 'UPI', amountPaise: 25_000, instId: OID(701), pickupId: OID(711), settlementId: OID(721) });
    const runD = await h.runtime.runOnce(OID(701));
    expect(runD?.state).toBe('UNKNOWN_OUTCOME');
    expect((await h.recovery.getCustomerTruthfulPaymentStatus(custD, OID(711))).paymentStatus).toBe('UNDER_INVESTIGATION');

    // Scenario H: Dispatcher rejected from Admin Overview & Accounting Policies; Accountant rejected without divisionId
    await expect(h.adminController.overview(dispatcher, h.divisionId)).rejects.toThrow(ForbiddenException);
    await expect(h.adminController.overview(accountant, undefined)).rejects.toThrow(ForbiddenException);

    // Scenario F: Controlled repayment cannot exceed eligible amount, and requester cannot self-approve or self-reject
    const exc = await h.exceptionService.createOrUpdateException({
      exceptionKey: 'p633-scn-f:1',
      category: 'EXTERNAL_PAYMENT_DEFINITIVELY_FAILED',
      divisionId: h.divisionId,
      providerId: 'SYNTH',
      providerEnvironment: 'SANDBOX',
      amountPaise: 30_000,
      effectivePaidPaise: 0,
      nonExecutionConfirmed: true,
      originalOperationLocked: true,
      evidenceReference: 'EV-F-1',
      reason: 'Bank rejected payout',
    });
    const detail = await h.adminController.getExceptionDetails(accountant, String(exc._id), h.divisionId);
    expect(detail.obligationSummary.maxRepaymentEligiblePaise).toBe(30_000);
    expect(detail.allowedActions.canRequestRepayment).toBe(true);

    await expect(
      h.adminController.requestControlledRepayment(accountant, String(exc._id), {
        requestedAmountPaise: 35_000,
        evidenceReference: 'EV-F-1',
        beneficiaryVersion: 1,
        destinationSnapshot: 'enc:v1:dest',
        reason: 'Excess repayment request',
      }),
    ).rejects.toThrow(ConflictException);

    await h.adminController.requestControlledRepayment(superAdmin, String(exc._id), {
      requestedAmountPaise: 30_000,
      evidenceReference: 'EV-F-1',
      beneficiaryVersion: 1,
      destinationSnapshot: 'enc:v1:dest',
      reason: 'Valid repayment request',
    });
    // Requester cannot self-approve or self-reject
    await expect(
      h.adminController.approveControlledRepayment(superAdmin, String(exc._id), { reason: 'Self approval attempt' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      h.adminController.rejectControlledRepayment(superAdmin, String(exc._id), { reason: 'Self rejection attempt' }),
    ).rejects.toThrow(ForbiddenException);
  });
});
