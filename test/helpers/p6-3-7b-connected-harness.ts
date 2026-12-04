import { ServiceUnavailableException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { createHash, createHmac } from 'node:crypto';
import { vi } from 'vitest';
import { UserRole } from '../../src/common/decorators/roles.decorator.js';
import { StaffRole } from '../../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../src/common/decorators/current-user.decorator.js';
import { GlobalExceptionFilter } from '../../src/common/filters/global-exception.filter.js';
import { ApiResponseInterceptor } from '../../src/common/interceptors/api-response.interceptor.js';
import { PickupStateMachineService } from '../../src/modules/pickups/pickup-state-machine.service.js';
import { PickupStatus, SettlementPreference } from '../../src/modules/pickups/schemas/pickup-status.enum.js';
import { EmployeeStatus } from '../../src/modules/employees/schemas/employee-profile.schema.js';
import { UserStatus } from '../../src/modules/identity/schemas/user.schema.js';
import { type ISmsService, type OtpDeliveryContext } from '../../src/modules/identity/sms/sms.interface.js';
import { encryptDestination } from '../../src/modules/beneficiaries/beneficiary-data.js';
import { BeneficiaryService } from '../../src/modules/beneficiaries/beneficiary.service.js';
import { BeneficiaryValidationService } from '../../src/modules/payment-authorization/beneficiary-validation.service.js';
import { FundAuthorizationService } from '../../src/modules/fund-authorization/fund-authorization.service.js';
import { FinancialPostingService } from '../../src/modules/operations/financial-posting.service.js';
import { PhysicalCashService } from '../../src/modules/operations/physical-cash.service.js';
import { OutboxService } from '../../src/modules/outbox/outbox.service.js';
import { PaymentCommunicationService, type CommunicationChannelAdapter } from '../../src/modules/notifications/payment-communication.service.js';
import { RecipientSafetyService } from '../../src/modules/payment-authorization/recipient-safety.service.js';
import { PayoutClaimService } from '../../src/modules/payment-authorization/payout-claim.service.js';
import { PayoutRecoveryService } from '../../src/modules/payment-authorization/payout-recovery.service.js';
import { FinancialSecurityService } from '../../src/modules/payment-authorization/financial-security.service.js';
import { FundingEvidenceService } from '../../src/modules/payment-authorization/funding-evidence.service.js';
import { PayoutAcceptanceService } from '../../src/modules/payment-authorization/payout-acceptance.service.js';
import { PayoutAccountingService } from '../../src/modules/payment-authorization/payout-accounting.service.js';
import { PayoutFinancialExceptionService } from '../../src/modules/payment-authorization/payout-exception.service.js';
import { StatementReconciliationService } from '../../src/modules/payment-authorization/statement-reconciliation.service.js';
import { ProviderPayoutEvidenceVerifier, type ProviderPayoutEvidenceAdapter } from '../../src/modules/payment-authorization/payout-evidence-verifier.js';
import { PayoutEventService } from '../../src/modules/payment-authorization/payout-event.service.js';
import { PayoutRuntimeService } from '../../src/modules/payment-authorization/payout-runtime.service.js';
import { PaymentAuthorizationService } from '../../src/modules/payment-authorization/payment-authorization.service.js';
import { SettlementsService } from '../../src/modules/settlements/settlements.service.js';
import { PickupsService } from '../../src/modules/pickups/pickups.service.js';
import {
  disabledPayoutStatementReconciliationProvider,
  type BeneficiaryVerificationProvider,
  type FundingConnectivityProvider,
  type PayoutProvider,
} from '../../src/modules/payment-authorization/payout-execution.js';
import { IdentityModule } from '../../src/modules/identity/identity.module.js';
import { FundAuthorizationModule } from '../../src/modules/fund-authorization/fund-authorization.module.js';
import { PaymentAuthorizationModule } from '../../src/modules/payment-authorization/payment-authorization.module.js';
import { BeneficiaryModule } from '../../src/modules/beneficiaries/beneficiary.module.js';
import { NotificationsModule } from '../../src/modules/notifications/notifications.module.js';

export const OID = (n: number) => n.toString(16).padStart(24, '0');

export const synthSuperAdmin: CurrentUserPayload = {
  userId: OID(1),
  roles: [UserRole.ADMIN],
  staffRole: StaffRole.SUPER_ADMIN,
  authenticatedAt: new Date().toISOString(),
  reauthenticatedAt: new Date().toISOString(),
};
export const synthSecondSuperAdmin: CurrentUserPayload = {
  userId: OID(2),
  roles: [UserRole.ADMIN],
  staffRole: StaffRole.SUPER_ADMIN,
  authenticatedAt: new Date().toISOString(),
  reauthenticatedAt: new Date().toISOString(),
};
export const synthAccountant: CurrentUserPayload = {
  userId: OID(3),
  roles: [UserRole.ADMIN],
  staffRole: StaffRole.ACCOUNTANT,
  authenticatedAt: new Date().toISOString(),
  reauthenticatedAt: new Date().toISOString(),
};
export const synthDispatcher: CurrentUserPayload = {
  userId: OID(4),
  roles: [UserRole.ADMIN],
  staffRole: StaffRole.DISPATCHER,
  authenticatedAt: new Date().toISOString(),
};

export function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 10_000;

  const wrapDoc = (row: T): T & { save: () => Promise<T>; toObject: () => T; set: (k: string, v: any) => void } => {
    const doc = row as any;
    if (!doc._id) doc._id = OID(seq++);
    doc.save = async () => row;
    doc.toObject = () => ({ ...row });
    doc.set = (path: string, value: any) => {
      const parts = path.split('.');
      let cur: any = row;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!cur[parts[i]!] || typeof cur[parts[i]!] !== 'object') cur[parts[i]!] = {};
        cur = cur[parts[i]!];
      }
      cur[parts[parts.length - 1]!] = value;
    };
    return doc;
  };

  const getPath = (obj: any, path: string): any => {
    if (!path.includes('.')) return obj?.[path];
    return path.split('.').reduce((acc, p) => {
      if (acc == null) return undefined;
      if (Array.isArray(acc)) return acc.map((el) => el?.[p]).filter((x) => x !== undefined);
      return acc[p];
    }, obj);
  };

  const evalExpr = (row: Record<string, any>, expr: any): boolean => {
    if (expr?.$lte) {
      const [lhs, rhs] = expr.$lte;
      const resolveVal = (x: any): number => {
        if (typeof x === 'number') return x;
        if (x?.$add) return x.$add.reduce((acc: number, item: any) => acc + resolveVal(item), 0);
        if (typeof x === 'string' && x.startsWith('$')) return Number(getPath(row, x.slice(1)) ?? 0);
        return Number(x ?? 0);
      };
      return resolveVal(lhs) <= resolveVal(rhs);
    }
    return true;
  };

  const matchFilter = (row: Record<string, any>, filter: Record<string, any>): boolean => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === '$expr') { if (!evalExpr(row, v)) return false; continue; }
      if (k === '$or' && Array.isArray(v)) { if (!v.some((sub) => matchFilter(row, sub))) return false; continue; }
      if (k === '$and' && Array.isArray(v)) { if (!v.every((sub) => matchFilter(row, sub))) return false; continue; }
      const actual = getPath(row, k);
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
        if ('$in' in v) {
          const matchIn = Array.isArray(actual)
            ? actual.some((a) => v.$in.some((item: any) => String(item) === String(a)))
            : v.$in.some((item: any) => String(item) === String(actual));
          if (!matchIn) return false;
          continue;
        }
        if ('$nin' in v) {
          if (v.$nin.some((item: any) => String(item) === String(actual))) return false;
          continue;
        }
        if ('$lte' in v) {
          const av = actual instanceof Date ? actual.getTime() : typeof actual === 'number' ? actual : new Date(actual).getTime();
          const bv = v.$lte instanceof Date ? v.$lte.getTime() : typeof v.$lte === 'number' ? v.$lte : new Date(v.$lte).getTime();
          if (actual == null || av > bv) return false;
          continue;
        }
        if ('$lt' in v) {
          const av = actual instanceof Date ? actual.getTime() : typeof actual === 'number' ? actual : new Date(actual).getTime();
          const bv = v.$lt instanceof Date ? v.$lt.getTime() : typeof v.$lt === 'number' ? v.$lt : new Date(v.$lt).getTime();
          if (actual == null || av >= bv) return false;
          continue;
        }
        if ('$gte' in v) {
          const av = actual instanceof Date ? actual.getTime() : typeof actual === 'number' ? actual : new Date(actual).getTime();
          const bv = v.$gte instanceof Date ? v.$gte.getTime() : typeof v.$gte === 'number' ? v.$gte : new Date(v.$gte).getTime();
          if (actual == null || av < bv) return false;
          continue;
        }
        if ('$gt' in v) {
          const av = actual instanceof Date ? actual.getTime() : typeof actual === 'number' ? actual : new Date(actual).getTime();
          const bv = v.$gt instanceof Date ? v.$gt.getTime() : typeof v.$gt === 'number' ? v.$gt : new Date(v.$gt).getTime();
          if (actual == null || av <= bv) return false;
          continue;
        }
        if ('$ne' in v) {
          if (String(actual ?? '') === String(v.$ne ?? '')) return false;
          continue;
        }
      }
      if (Array.isArray(actual)) {
        if (!actual.some((a) => String(a) === String(v) || a?.fingerprint === v)) return false;
        continue;
      }
      if (String(actual ?? '') !== String(v ?? '') && actual !== v) return false;
    }
    return true;
  };

  const queryChain = (items: T[], single = false) => {
    let result = [...items];
    const chain: any = {
      sort(spec: Record<string, number>) {
        const entries = Object.entries(spec);
        if (entries.length) {
          const [[field, dir]] = entries;
          result.sort((a, b) => {
            const av = a[field] instanceof Date ? a[field].getTime() : (a[field] ?? 0);
            const bv = b[field] instanceof Date ? b[field].getTime() : (b[field] ?? 0);
            return dir < 0 ? (bv > av ? 1 : bv < av ? -1 : 0) : (av > bv ? 1 : av < bv ? -1 : 0);
          });
        }
        return chain;
      },
      skip(n: number) { result = result.slice(n); return chain; },
      limit(n: number) { result = result.slice(0, n); return chain; },
      select() { return chain; },
      session() { return chain; },
      lean() { return chain; },
      where() { return chain; },
      equals() { return chain; },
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

  const clonePlain = (obj: any): any => {
    if (obj === null || typeof obj !== 'object') return obj;
    if (obj instanceof Date) return new Date(obj.getTime());
    if (Array.isArray(obj)) return obj.map(clonePlain);
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v !== 'function') out[k] = clonePlain(v);
    }
    return out;
  };

  return {
    rows,
    snapshot() { return rows.map((r) => clonePlain(r)); },
    restore(snap: T[]) { rows.splice(0, rows.length, ...snap.map((r) => wrapDoc(clonePlain(r)))); },
    find(filter: Record<string, any> = {}) { return queryChain(rows.filter((r) => matchFilter(r, filter)), false); },
    findOne(filter: Record<string, any> = {}) { return queryChain(rows.filter((r) => matchFilter(r, filter)), true); },
    findById(id: string) { return queryChain(rows.filter((r) => String(r._id) === String(id)), true); },
    exists(filter: Record<string, any>) {
      const p = Promise.resolve(rows.some((r) => matchFilter(r, filter)) ? { _id: OID(1) } : null);
      return { session: () => p, exec: () => p };
    },
    async create(docs: T | T[]) {
      const arr = Array.isArray(docs) ? docs : [docs];
      const created = arr.map((d) => {
        const item = wrapDoc({ ...d, _id: d._id || OID(seq++), createdAt: d.createdAt || new Date(), updatedAt: new Date() });
        rows.push(item);
        return item;
      });
      return Array.isArray(docs) ? created : created[0];
    },
    updateOne(filter: Record<string, any>, update: Record<string, any>, opts?: { upsert?: boolean }) {
      const run = async () => {
        const idx = rows.findIndex((r) => matchFilter(r, filter));
        if (idx === -1) {
          if (opts?.upsert && update.$setOnInsert) {
            rows.push(wrapDoc({ ...update.$setOnInsert, _id: OID(seq++) } as T));
            return { matchedCount: 0, modifiedCount: 1, upsertedCount: 1 };
          }
          return { matchedCount: 0, modifiedCount: 0 };
        }
        const target = rows[idx]!;
        if (update.$set) Object.assign(target, update.$set);
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            (target as any)[k] = Number((target as any)[k] || 0) + Number(v);
          }
        }
        return { matchedCount: 1, modifiedCount: 1 };
      };
      const p = run();
      return { exec: () => p, then: (res: any, rej: any) => p.then(res, rej) };
    },
    async updateMany(filter: Record<string, any>, update: Record<string, any>) {
      let modified = 0;
      for (const r of rows) {
        if (matchFilter(r, filter)) {
          if (update.$set) Object.assign(r, update.$set);
          modified += 1;
        }
      }
      return { matchedCount: modified, modifiedCount: modified };
    },
    findOneAndUpdate(filter: Record<string, any>, update: Record<string, any>, opts?: { upsert?: boolean }) {
      const run = async () => {
        let row = rows.find((r) => matchFilter(r, filter));
        if (!row && opts?.upsert && update.$setOnInsert) {
          row = wrapDoc({ ...update.$setOnInsert, _id: OID(seq++), createdAt: new Date() } as T);
          rows.push(row);
        }
        if (!row) return null;
        if (update.$set) Object.assign(row, update.$set);
        if (update.$inc) {
          for (const [k, delta] of Object.entries(update.$inc)) {
            (row as any)[k] = Number((row as any)[k] ?? 0) + Number(delta);
          }
        }
        return wrapDoc(row);
      };
      const p = run();
      const q: any = { exec: () => p, then: (res: any, rej: any) => p.then(res, rej) };
      return { session: () => q, exec: () => p, then: (res: any, rej: any) => p.then(res, rej) };
    },
    countDocuments(filter: Record<string, any> = {}) {
      const run = async () => rows.filter((r) => matchFilter(r, filter)).length;
      const p = run();
      return { session: () => ({ exec: run }), exec: run, then: (res: any, rej: any) => p.then(res, rej) };
    },
  };
}

export function buildConnectedFinancialEnvironment(opts: {
  method?: 'UPI' | 'BANK_TRANSFER';
  fundingMode?: 'DIRECT_BANK' | 'PREFUNDED_PROVIDER';
  amountPaise?: number;
  feePaise?: number;
  taxPaise?: number;
  payoutCreateMode?: 'ACCEPTED' | 'PROCESSING' | 'TIMEOUT' | 'DEFINITIVELY_FAILED';
  failNextPosting?: boolean;
  failCommitmentWrite?: boolean;
} = {}) {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('ENCRYPTION_MASTER_KEY', 'a'.repeat(64));
  vi.stubEnv('BENEFICIARY_FINGERPRINT_KEY', 'b'.repeat(64));
  vi.stubEnv('PAYOUT_DESTINATION_FINGERPRINT_KEY', 'b'.repeat(64));
  vi.stubEnv('BENEFICIARY_NAME_POLICY_VERSION', 'v1');
  vi.stubEnv('BENEFICIARY_NAME_POLICY_MODE', 'EXACT');
  vi.stubEnv('BENEFICIARY_VERIFICATION_VALIDITY_DAYS', '30');
  vi.stubEnv('ENABLE_TRANSACTION_AUTHORIZATION', 'true');
  vi.stubEnv('ENABLE_ONLINE_PAYMENT_COMMITMENT', 'true');
  vi.stubEnv('ENABLE_CUSTOMER_BENEFICIARIES', 'true');
  vi.stubEnv('ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION', 'true');
  vi.stubEnv('ENABLE_PHYSICAL_CASH_CUSTODY', 'true');
  vi.stubEnv('P7_ACCOUNTING_MAPPING_APPROVED', 'true');
  vi.stubEnv('P7_COMPANY_CASH_ACCOUNT_CODE', 'CASH_COMPANY_637B');
  vi.stubEnv('P7_CASH_TRANSIT_ACCOUNT_CODE', 'CASH_TRANSIT_637B');
  vi.stubEnv('P7_EMPLOYEE_CASH_ACCOUNT_CODE', 'CASH_EMPLOYEE_637B');
  vi.stubEnv('P7_CASH_FUNDING_ACCOUNT_CODE', 'BANK_FUNDING_637B');
  vi.stubEnv('PAYOUT_COMMUNICATION_ENFORCED', 'true');
  vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ID', 'SYNTH_VERIFY_P');
  vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT', 'SANDBOX');
  vi.stubEnv('EMPLOYEE_SELF_PAYMENT_POLICY', 'ASSIGNED_KNOWN_DESTINATIONS_V1');
  vi.stubEnv('PAYOUT_EXECUTION_ENABLED', 'true');
  vi.stubEnv('PAYOUT_EMERGENCY_SUSPENDED', 'false');
  vi.stubEnv('PAYOUT_PROVIDER_ID', opts.fundingMode === 'PREFUNDED_PROVIDER' ? 'SYNTH_PREFUND_P' : 'SYNTH_BANK_P');
  vi.stubEnv('PAYOUT_PROVIDER_ENVIRONMENT', 'SANDBOX');
  vi.stubEnv('PAYOUT_CREDENTIAL_REFERENCE', 'SYNTH_CRED_637B');
  vi.stubEnv('PAYOUT_WEBHOOK_SECRET_REFERENCE', 'SYNTH_HOOK_637B');
  vi.stubEnv('PAYOUT_FUNDING_SOURCE_ID', 'SRC-SYNTH-637B');
  vi.stubEnv('PAYOUT_FUNDING_CONNECTIVITY_PROVIDER_ID', 'SYNTH_FUND_BANK');
  vi.stubEnv('PAYOUT_FUNDING_CONNECTIVITY_ENVIRONMENT', 'SANDBOX');
  vi.stubEnv('PAYOUT_ACCOUNT_MAPPING_APPROVED', 'true');
  vi.stubEnv('PAYOUT_DISBURSEMENT_ACCOUNT_CODE', 'BANK');
  vi.stubEnv('PAYOUT_MERCHANT_CONTEXT', 'MERCHANT_SYNTH_637B');
  vi.stubEnv('PAYOUT_RECOVERY_REQUIRED', 'true');
  vi.stubEnv('PAYOUT_RECOVERY_WORKER_ENABLED', 'true');
  vi.stubEnv('SMS_PROVIDER', 'fast2sms');
  vi.stubEnv('FAST2SMS_CHANNEL', 'sms');
  vi.stubEnv('FAST2SMS_API_KEY', 'synth-key');

  const method = opts.method ?? 'UPI';
  const amountPaise = opts.amountPaise ?? 45_000;
  const divisionId = OID(10);
  const otherDivisionId = OID(11);
  const employeeProfileId = OID(12);
  const employeeUserId = OID(13);
  const suspendedEmployeeProfileId = OID(14);
  const suspendedEmployeeUserId = OID(15);
  const customerId = OID(16);
  const otherCustomerId = OID(17);
  const pickupId = OID(18);
  const now = new Date();

  const empOwnFp = encryptDestination('emp-own-637b@okbank').fingerprint;
  const empRevokedFp = encryptDestination('emp-revoked-637b@okbank').fingerprint;
  const secret = 'synth-webhook-secret-637b';
  const providerId = process.env.PAYOUT_PROVIDER_ID!;

  const divisions = makeStore([
    { _id: divisionId, name: 'Synth Location 1', isActive: true, operationalOwnerDivisionId: null },
    { _id: otherDivisionId, name: 'Synth Location 2', isActive: true, operationalOwnerDivisionId: null },
  ]);
  const users = makeStore([
    { _id: customerId, mobile: '9810000016', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE },
    { _id: otherCustomerId, mobile: '9810000017', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE },
    { _id: employeeUserId, mobile: '9810000013', roles: [UserRole.EMPLOYEE], status: UserStatus.ACTIVE },
    { _id: suspendedEmployeeUserId, mobile: '9810000015', roles: [UserRole.EMPLOYEE], status: UserStatus.SUSPENDED },
  ]);
  const employees = makeStore([
    {
      _id: employeeProfileId,
      userId: employeeUserId,
      fullName: 'Synth Employee',
      divisionId,
      status: EmployeeStatus.APPROVED,
      operationalGateVersion: 0,
      paymentIdentityFingerprints: [
        { method: 'UPI', fingerprint: empOwnFp, active: true, approvedBy: OID(1), approvedAt: now },
        { method: 'UPI', fingerprint: empRevokedFp, active: false, approvedBy: OID(1), approvedAt: now, revokedBy: OID(1), revokedAt: now },
      ],
    },
    {
      _id: suspendedEmployeeProfileId,
      userId: suspendedEmployeeUserId,
      fullName: 'Synth Suspended',
      divisionId,
      status: EmployeeStatus.SUSPENDED,
      operationalGateVersion: 0,
      paymentIdentityFingerprints: [],
    },
  ]);
  const adminCredentials = makeStore([
    { _id: OID(101), userId: OID(1), role: StaffRole.SUPER_ADMIN, divisionId },
    { _id: OID(102), userId: OID(3), role: StaffRole.ACCOUNTANT, divisionId },
  ]);
  const pickups = makeStore<any>([
    {
      _id: pickupId,
      pickupCode: 'AK-637B-01',
      customerId,
      divisionId,
      status: PickupStatus.SUMMARY_READY,
      settlementPreference: SettlementPreference.UPI,
      assignment: { employeeProfileId, assignedAt: new Date(now.getTime() - 600_000) },
      confirmation: { summaryHash: 'sum_637b_v1' },
      totals: { totalAmount: amountPaise, grossWeightGrams: 2000, wastageGrams: 0, netWeightGrams: 2000 },
      items: [{ unit: 'KG', netWeightGrams: 2000, ratePerKgSnapshot: amountPaise / 2, appliedUnitRatePaise: amountPaise / 2, amount: amountPaise }],
      timestamps: { verifiedAt: now, weighingStartedAt: now, handoverAt: now },
      assignmentRevision: 1,
    },
  ]);

  const beneficiaries = makeStore<any>([]);
  const beneficiaryEvents = makeStore<any>([]);
  const selections = makeStore<any>([]);
  const pickupEvents = makeStore<any>([]);
  const authorizations = makeStore<any>([]);
  const authEvents = makeStore<any>([]);
  const instructionsBase = makeStore<any>([]);
  const origInstCreate = instructionsBase.create.bind(instructionsBase);
  const instructions = Object.assign(instructionsBase, {
    async create(docs: any) {
      const addDefaults = (d: any) => ({
        providerId: null,
        attemptCount: 0,
        nextAttemptAt: null,
        submissionIntentAt: null,
        claimOwner: null,
        claimExpiresAt: null,
        claimVersion: 0,
        ...d,
      });
      return origInstCreate(Array.isArray(docs) ? docs.map(addDefaults) : addDefaults(docs));
    },
  });
  const runtimeEvents = makeStore<any>([]);
  const providerEvents = makeStore<any>([]);
  const inbox = makeStore<any>([]);
  const settlements = makeStore<any>([]);
  const invoices = makeStore<any>([]);
  const otpChallenges = makeStore<any>([]);
  const outboxStore = makeStore<any>([]);
  const fundPolicies = makeStore<any>([
    { _id: OID(201), key: 'COMPANY', scope: 'COMPANY', divisionId: null, dailyLimitPaise: 500_000, perPickupLimitPaise: 200_000, provisionalAmountPaise: 50_000, active: true, suspended: false, revision: 1, effectiveAt: now },
    { _id: OID(202), key: `EMPLOYEE:${employeeProfileId}`, scope: 'EMPLOYEE', employeeProfileId, divisionId, dailyLimitPaise: 300_000, perPickupLimitPaise: 150_000, provisionalAmountPaise: 50_000, active: true, suspended: false, revision: 1, effectiveAt: now },
  ]);
  const assignedAtMs = pickups.rows[0]!.assignment.assignedAt.getTime();
  const fundReservations = makeStore<any>([
    { _id: OID(203), key: `pickup:${pickupId}`, assignmentKey: `${pickupId}:${assignedAtMs}`, pickupId, divisionId, employeeProfileId, customerId, state: 'RESERVED', active: true, reservedPaise: amountPaise, committedPaise: 0, utilizedPaise: 0, finalAmountPaise: amountPaise, summaryHash: 'sum_637b_v1', employeePolicyRevision: 1, companyPolicyRevision: 1, approvalId: null },
  ]);
  const fundApprovals = makeStore<any>([]);
  const fundEvents = makeStore<any>([]);
  const secPolicies = makeStore<any>([
    {
      _id: OID(204),
      policyKey: 'SYNTH_SANDBOX_DEFAULT',
      scopeType: 'COMPANY',
      scopeKey: 'COMPANY',
      environment: 'SANDBOX',
      status: 'ACTIVE',
      policyVersion: 1,
      maxSinglePayoutPaise: 150_000,
      maxEmployeeDailyCommittedPaise: 300_000,
      maxDivisionExposurePaise: 500_000,
      maxCompanyExposurePaise: 1_000_000,
      maxProviderExposurePaise: 1_000_000,
      maxFundingContextExposurePaise: 1_000_000,
      maxMethodExposurePaise: 1_000_000,
      maxUnknownExposurePaise: 500_000,
      maxRepaymentCommitmentPaise: 300_000,
      approvedBy: OID(1),
      approvedAt: now,
    },
  ]);
  const riskDecisions = makeStore<any>([]);
  const alerts = makeStore<any>([]);
  const exposureBuckets = makeStore<any>([]);
  const exposureReservations = makeStore<any>([]);
  const auditRecords = makeStore<any>([]);
  const audits = makeStore<any>([]);
  const retryPolicies = makeStore<any>([
    { _id: OID(205), key: 'DEFAULT', environment: 'SANDBOX', status: 'APPROVED', enabled: true, maxAttempts: 3, enquiryDelayMs: 0, backoffMs: 0, policyVersion: 1, approvedBy: OID(1), approvedAt: now },
  ]);
  const recoveryRecords = makeStore<any>([]);
  const suspensions = makeStore<any>([]);
  const recoveryEvents = makeStore<any>([]);
  const accountingPolicies = makeStore<any>([
    {
      _id: OID(206),
      providerId,
      providerEnvironment: 'SANDBOX',
      method,
      fundingModel: opts.fundingMode === 'PREFUNDED_PROVIDER' ? 'PREFUNDED_PROVIDER' : 'DIRECT_BANK',
      principalCreditAccountCode: opts.fundingMode === 'PREFUNDED_PROVIDER' ? 'PROVIDER_HELD_FUNDS' : 'BANK',
      settlementCreditAccountCode: opts.fundingMode === 'PREFUNDED_PROVIDER' ? 'PROVIDER_HELD_FUNDS' : 'BANK',
      feeExpenseAccountCode: 'PAYOUT_FEE_EXPENSE',
      feeCreditAccountCode: opts.fundingMode === 'PREFUNDED_PROVIDER' ? 'PROVIDER_HELD_FUNDS' : 'BANK',
      verificationExpenseAccountCode: 'VERIFICATION_FEE_EXPENSE',
      verificationCreditAccountCode: opts.fundingMode === 'PREFUNDED_PROVIDER' ? 'PROVIDER_HELD_FUNDS' : 'BANK',
      reversalDebitAccountCode: opts.fundingMode === 'PREFUNDED_PROVIDER' ? 'PROVIDER_HELD_FUNDS' : 'BANK',
      taxAccountCode: 'TAX_INPUT_OR_EXPENSE',
      taxTreatmentApproved: true,
      allowPartialReversalAccounting: true,
      status: 'APPROVED',
      policyVersion: 1,
      effectiveFrom: new Date(now.getTime() - 60_000),
      approvedBy: OID(1),
      approvedAt: now,
    },
  ]);
  const postingRecords = makeStore<any>([]);
  const exceptions = makeStore<any>([]);
  const exceptionEvents = makeStore<any>([]);
  const fundingPolicies = makeStore<any>([
    {
      _id: OID(207),
      payoutProviderId: providerId,
      fundingConnectivityProviderId: 'SYNTH_FUND_BANK',
      providerEnvironment: 'SANDBOX',
      fundingSourceId: 'SRC-SYNTH-637B',
      merchantContext: 'MERCHANT_SYNTH_637B',
      currency: 'INR',
      policyVersion: 1,
      status: 'APPROVED',
      suspended: false,
      minimumBalanceFloorPaise: 10_000,
      minimumRemainingReservePaise: 1_000,
      maxEvidenceAgeMs: 300_000,
      capabilityMode: 'ADVISORY_ENQUIRY',
      maxSinglePayoutPaise: 200_000,
      approvedBy: OID(1),
      approvedAt: now,
    },
  ]);
  const fundingEvidenceStore = makeStore<any>([]);
  const accounts = makeStore<any>(
    [
      'PICKUP_ACQUISITION_EXPENSE',
      'PICKUP_PAYABLES',
      'CASH',
      'UPI_CLEARING',
      'REVERSAL_CLEARING',
      'FINANCIAL_SUSPENSE',
      'CUSTOMER_PAYABLE',
      'BANK',
      'PROVIDER_HELD_FUNDS',
      'BANK_CLEARING',
      'PAYMENT_CLEARING',
      'PAYOUT_FEE_EXPENSE',
      'VERIFICATION_FEE_EXPENSE',
      'INPUT_TAX_CREDIT',
      'TAX_INPUT_OR_EXPENSE',
      'BANK_CHARGES_EXPENSE',
      'CASH_IN_HAND',
      'CASH_COMPANY_637B',
      'CASH_TRANSIT_637B',
      'CASH_EMPLOYEE_637B',
      'BANK_FUNDING_637B',
      'PHYSICAL_CASH_CUSTODY',
      'PHYSICAL_CASH_SHORTAGE',
      'PHYSICAL_CASH_EXCESS',
    ].map((code, i) => ({
      _id: OID(300 + i),
      code,
      name: code,
      divisionId,
      active: true,
      normalBalance: code.includes('EXPENSE') || code === 'BANK' || code === 'PROVIDER_HELD_FUNDS' || code === 'CASH_IN_HAND' || code === 'INPUT_TAX_CREDIT' ? 'DEBIT' : 'CREDIT',
    })),
  );
  const journals = makeStore<any>([]);
  const journalLines = makeStore<any>([]);
  const templates = makeStore<any>([
    { _id: OID(401), templateId: 'TPL_OTP_ONLINE_SYNTH', purpose: 'ONLINE_TRANSACTION_AUTHORIZATION_OTP', channel: 'SMS', providerId: 'FAST2SMS', externalTemplateRef: 'DLT_SYNTH_OTP_1', language: 'en', requiredVariables: ['amount', 'pickupReference'], approvalStatus: 'APPROVED', environment: 'SANDBOX', version: 1 },
    { _id: OID(402), templateId: 'TPL_OTP_CASH_SYNTH', purpose: 'CASH_RECEIPT_ACKNOWLEDGMENT_OTP', channel: 'SMS', providerId: 'FAST2SMS', externalTemplateRef: 'DLT_SYNTH_CASH_1', language: 'en', requiredVariables: ['amount', 'pickupReference'], approvalStatus: 'APPROVED', environment: 'SANDBOX', version: 1 },
    { _id: OID(403), templateId: 'TPL_COMM_PROC', purpose: 'PAYMENT_PROCESSING', channel: 'IN_APP', providerId: 'FAST2SMS', language: 'en', requiredVariables: ['amount', 'pickupReference'], approvalStatus: 'APPROVED', environment: 'SANDBOX', version: 1 },
    { _id: OID(404), templateId: 'TPL_COMM_CONF', purpose: 'PAYMENT_CONFIRMED', channel: 'IN_APP', providerId: 'FAST2SMS', language: 'en', requiredVariables: ['amount', 'pickupReference'], approvalStatus: 'APPROVED', environment: 'SANDBOX', version: 1 },
    { _id: OID(405), templateId: 'TPL_COMM_FAIL', purpose: 'PAYMENT_UNSUCCESSFUL', channel: 'IN_APP', providerId: 'FAST2SMS', language: 'en', requiredVariables: ['amount', 'pickupReference'], approvalStatus: 'APPROVED', environment: 'SANDBOX', version: 1 },
    { _id: OID(406), templateId: 'TPL_COMM_INV', purpose: 'PAYMENT_UNDER_INVESTIGATION', channel: 'IN_APP', providerId: 'FAST2SMS', language: 'en', requiredVariables: ['amount', 'pickupReference'], approvalStatus: 'APPROVED', environment: 'SANDBOX', version: 1 },
    { _id: OID(407), templateId: 'TPL_COMM_PART_REV', purpose: 'PAYMENT_PARTIAL_REVERSAL', channel: 'IN_APP', providerId: 'FAST2SMS', language: 'en', requiredVariables: ['originalAmount', 'reversedAmount'], approvalStatus: 'APPROVED', environment: 'SANDBOX', version: 1 },
    { _id: OID(408), templateId: 'TPL_COMM_FULL_REV', purpose: 'PAYMENT_REVERSAL_OR_REPAYMENT_UPDATE', channel: 'IN_APP', providerId: 'FAST2SMS', language: 'en', requiredVariables: ['amount', 'pickupReference'], approvalStatus: 'APPROVED', environment: 'SANDBOX', version: 1 },
  ]);
  const deliveries = makeStore<any>([]);
  const cashPolicies = makeStore<any>([
    { _id: OID(501), divisionId, maxFloatPerEmployeePaise: 200_000, maxPerPickupCashPaise: 100_000, maxLocationDailyCashPaise: 500_000, maxGlobalDailyCashPaise: 1_000_000, active: true, revision: 1 },
  ]);
  const cashMovements = makeStore<any>([]);
  const cashIssuances = makeStore<any>([]);
  const cashControls = makeStore<any>([]);
  const cashReturns = makeStore<any>([]);
  const cashReservations = makeStore<any>([]);
  const cashHandovers = makeStore<any>([]);
  const reconSources = makeStore<any>([
    { _id: OID(601), sourceId: 'SYNTH_CSV_SRC', sourceVersion: 1, origin: 'UNVERIFIED_UPLOAD', providerId, environment: 'SANDBOX', fundingSourceId: 'SRC-SYNTH-637B', fundingContextId: 'SRC-SYNTH-637B', merchantContext: 'MERCHANT_SYNTH_637B', maskedAccountRef: 'XXXX637B', divisionId, currency: 'INR', version: 1, active: true },
    { _id: OID(602), sourceId: 'SYNTH_BANK_API_SRC', sourceVersion: 1, origin: 'PROVIDER_API', providerId, environment: 'SANDBOX', fundingSourceId: 'SRC-SYNTH-637B', fundingContextId: 'SRC-SYNTH-637B', merchantContext: 'MERCHANT_SYNTH_637B', maskedAccountRef: 'XXXX637B', divisionId, currency: 'INR', version: 1, active: true },
  ]);
  const reconBatches = makeStore<any>([]);
  const reconTxns = makeStore<any>([]);
  const reconRuns = makeStore<any>([]);
  const reconMatches = makeStore<any>([]);
  const reconClosures = makeStore<any>([]);

  const allStores = [
    pickups, beneficiaries, beneficiaryEvents, selections, pickupEvents, authorizations, authEvents,
    instructions, runtimeEvents, providerEvents, inbox, settlements, invoices, otpChallenges, outboxStore,
    fundPolicies, fundReservations, fundApprovals, fundEvents, riskDecisions, alerts, exposureBuckets,
    exposureReservations, auditRecords, audits, recoveryRecords, suspensions, recoveryEvents, postingRecords,
    exceptions, exceptionEvents, fundingEvidenceStore, journals, journalLines, deliveries,
    cashMovements, cashIssuances, cashControls, cashReturns, cashReservations, cashHandovers,
    reconBatches, reconTxns, reconRuns, reconMatches, reconClosures,
  ];

  const txControl = { failOnNextTx: Boolean(opts.failCommitmentWrite) };
  const transactions = {
    runInTransaction: async <R>(fn: (s: any) => Promise<R>): Promise<R> => {
      const snaps = allStores.map((st) => st.snapshot());
      try {
        const res = await fn({});
        if (txControl.failOnNextTx) {
          txControl.failOnNextTx = false;
          throw new Error('INJECTED_TX_COMMIT_FAILURE');
        }
        return res;
      } catch (err) {
        allStores.forEach((st, idx) => st.restore(snaps[idx]!));
        throw err;
      }
    },
  } as any;

  const baseFinancialPosting = new FinancialPostingService(
    accounts as any,
    journals as any,
    journalLines as any,
    audits as any,
    transactions,
    divisions as any,
  );
  const postingCtrl = { failNext: Boolean(opts.failNextPosting) };
  const posting = new Proxy(baseFinancialPosting, {
    get(target, prop, receiver) {
      if (prop === 'post') {
        return async (input: any, session?: any) => {
          if (postingCtrl.failNext) {
            postingCtrl.failNext = false;
            throw new Error('INJECTED_POSTING_FAILURE');
          }
          return target.post(input, session);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  const smsDeliveries: Array<{ mobile: string; otp: string; purpose: string; context?: OtpDeliveryContext }> = [];
  const smsService: ISmsService = {
    sendOtp: async (mobile, otp, purpose, context) => {
      smsDeliveries.push({ mobile, otp, purpose, context });
      return true;
    },
    sendText: async () => true,
  };

  const gateway = { emitToPickup: vi.fn(), emitToUser: vi.fn(), emitToEmployee: vi.fn(), emitToAdminDashboard: vi.fn(), emitToAdminQueue: vi.fn() };
  const commAdapter: CommunicationChannelAdapter = {
    providerId: 'FAST2SMS',
    environment: 'SANDBOX',
    supportedChannels: ['SMS', 'WHATSAPP', 'IN_APP'],
    configurationReady: true,
    send: async (req) => ({ outcome: 'DELIVERED', providerMessageRef: `MSG_${req.deliveryId}` }),
  };

  const commOutboxProxy = {
    createEvent: async (type: string, payload: any, session?: any) => outboxStore.create({ eventType: type, payload, status: 'PENDING', retryCount: 0 }, session),
  } as any;
  const commService = new PaymentCommunicationService(templates as any, deliveries as any, commOutboxProxy, commAdapter, pickups as any, employees as any, divisions as any);
  const outbox = new OutboxService(outboxStore as any, gateway as any, pickups as any, employees as any, { notify: vi.fn() } as any, undefined, commService, settlements as any);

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
    alerts as any,
  );

  const financialSecurity = new FinancialSecurityService(
    secPolicies as any,
    riskDecisions as any,
    alerts as any,
    instructions as any,
    exceptions as any,
    outbox,
    recovery,
    exposureBuckets as any,
    exposureReservations as any,
    auditRecords as any,
    adminCredentials as any,
    recoveryRecords as any,
    suspensions as any,
  );

  const fundAuth = new FundAuthorizationService(
    fundPolicies as any,
    fundReservations as any,
    fundApprovals as any,
    fundEvents as any,
    employees as any,
    users as any,
    adminCredentials as any,
    divisions as any,
    pickups as any,
    transactions,
  );

  const recipientSafety = new RecipientSafetyService(employees as any, makeStore([]) as any);
  const verificationProvider: BeneficiaryVerificationProvider = {
    id: 'SYNTH_VERIFY_P',
    environment: 'SANDBOX',
    configurationReady: true,
    requiresBeneficiaryRegistration: false,
    verificationCapabilities: { upiVerification: true, bankAccountVerification: true, recipientNameEvidence: true, beneficiaryRegistration: false },
    beneficiaryRegistration: { supported: false, execute: async () => { throw new Error('unused'); } },
    upiVerification: {
      supported: true,
      execute: async (req) => {
        const b = beneficiaries.rows.find((row) => row.encryptedDestination === req.encryptedDestination);
        return {
          providerId: 'SYNTH_VERIFY_P',
          environment: 'SANDBOX',
          reference: `VER_UPI_${Date.now()}`,
          state: 'ACTIVE',
          registeredName: b?.displayName || 'Verified Seller',
          observedAt: new Date(),
        };
      },
    },
    bankVerification: {
      supported: true,
      execute: async (req) => {
        const b = beneficiaries.rows.find((row) => row.encryptedDestination === req.encryptedDestination);
        return {
          providerId: 'SYNTH_VERIFY_P',
          environment: 'SANDBOX',
          reference: `VER_BANK_${Date.now()}`,
          state: 'ACTIVE',
          registeredName: b?.displayName || 'Verified Bank Seller',
          observedAt: new Date(),
        };
      },
    },
  };
  const customerProfiles = makeStore([{ _id: OID(161), userId: customerId, name: 'Synth Customer' }]);
  const beneficiaryValidation = new BeneficiaryValidationService(
    beneficiaries as any,
    beneficiaryEvents as any,
    makeStore([]) as any,
    users as any,
    transactions,
    verificationProvider,
    {} as any,
    undefined,
    financialSecurity,
  );
  const beneficiaryService = new BeneficiaryService(
    beneficiaries as any,
    selections as any,
    beneficiaryEvents as any,
    pickups as any,
    employees as any,
    users as any,
    adminCredentials as any,
    divisions as any,
    customerProfiles as any,
    transactions,
    financialSecurity,
    recovery,
  );

  const physicalCash = new PhysicalCashService(
    employees as any,
    cashPolicies as any,
    cashMovements as any,
    cashIssuances as any,
    cashControls as any,
    cashReturns as any,
    cashReservations as any,
    adminCredentials as any,
    divisions as any,
    transactions,
    posting as any,
    audits as any,
    cashHandovers as any,
    pickups as any,
    settlements as any,
    outbox,
  );

  const fundingEvidence = new FundingEvidenceService(fundingPolicies as any, fundingEvidenceStore as any, fundReservations as any);
  const accountingService = new PayoutAccountingService(
    accountingPolicies as any,
    postingRecords as any,
    instructions as any,
    settlements as any,
    posting as any,
    transactions,
    outbox,
    recoveryRecords as any,
    inbox as any,
  );
  const exceptionService = new PayoutFinancialExceptionService(
    exceptions as any,
    exceptionEvents as any,
    instructions as any,
    posting as any,
    transactions,
    outbox,
    recovery,
    inbox as any,
    financialSecurity,
  );

  let submissionCount = 0;
  const runtimeMode = { createMode: opts.payoutCreateMode ?? 'ACCEPTED' };
  const payoutProvider: PayoutProvider = {
    id: providerId,
    environment: 'SANDBOX',
    configurationReady: true,
    fundingAccountIdentity: 'SRC-SYNTH-637B',
    idempotentSubmission: true,
    capabilities: {
      upiPayouts: true,
      bankPayouts: true,
      beneficiaryRegistration: false,
      idempotency: true,
      statusEnquiry: true,
      authenticatedWebhooks: true,
      reversalHandling: true,
      statementReconciliation: false,
      providerManagedFunding: opts.fundingMode === 'PREFUNDED_PROVIDER',
    },
    beneficiaryRegistration: { supported: false, execute: async () => { throw new Error('unused'); } },
    payoutCreation: {
      supported: true,
      execute: async () => {
        submissionCount += 1;
        if (runtimeMode.createMode === 'TIMEOUT') throw new Error('PAYOUT_PROVIDER_TIMEOUT');
        if (runtimeMode.createMode === 'DEFINITIVELY_FAILED') return { outcome: 'DEFINITIVELY_FAILED', providerPayoutReference: `P_FAIL_${submissionCount}`, observedAt: new Date() };
        if (runtimeMode.createMode === 'PROCESSING') return { outcome: 'PROCESSING', providerPayoutReference: `P_PROC_${submissionCount}`, observedAt: new Date() };
        return { outcome: 'ACCEPTED', providerPayoutReference: `P_ACC_${submissionCount}`, observedAt: new Date() };
      },
    },
    statusEnquiry: {
      supported: true,
      execute: async (operationId) => {
        const inst = instructions.rows.find((i) => i.providerOperationId === operationId);
        const observedAt = new Date();
        const rawEvidence = Buffer.from(JSON.stringify({
          eventId: `enq_${operationId}_${Date.now()}`,
          providerPayoutReference: inst?.providerPayoutReference || `P_ENQ_${operationId}`,
          instructionId: String(inst?._id || ''),
          operationId,
          occurredAt: observedAt.toISOString(),
          outcome: 'SUCCESSFUL',
          amountPaise: inst?.amountPaise ?? amountPaise,
          providerStatus: 'PROCESSED',
          evidenceReference: `ENQ_UTR_${operationId}`,
          feePaise: opts.feePaise ?? 0,
          taxPaise: opts.taxPaise ?? 0,
        }));
        return { outcome: 'SUCCESSFUL', providerPayoutReference: `P_ENQ_${operationId}`, observedAt, rawEvidence };
      },
    },
    errorNormalization: { supported: false, execute: async () => { throw new Error('unused'); } },
    fundingEnquiry: { supported: false, execute: async () => 0 },
    webhookAuthentication: { supported: false, execute: async () => false },
    eventNormalization: { supported: false, execute: async () => { throw new Error('unused'); } },
    reconciliation: { supported: false, execute: async () => { throw new Error('unused'); } },
  };
  const fundingConnectivity: FundingConnectivityProvider = {
    id: 'SYNTH_FUND_BANK',
    environment: 'SANDBOX',
    configurationReady: true,
    sourceId: 'SRC-SYNTH-637B',
    compatiblePayoutProviderIds: [providerId],
    balanceEnquiry: { supported: true, execute: async () => 5_000_000 },
  };
  const acceptance = new PayoutAcceptanceService(
    verificationProvider,
    payoutProvider,
    fundingConnectivity,
    disabledPayoutStatementReconciliationProvider,
    recovery,
  );
  const evidenceAdapter: ProviderPayoutEvidenceAdapter = {
    providerId,
    environment: 'SANDBOX',
    capabilities: { authenticatedWebhooks: true, authenticatedStatusEnquiry: true, authenticatedSubmissionResponse: true },
    security: { webhookAuthentication: 'DOCUMENTED_CRYPTO', replayProtection: true, merchantContextValidation: true, providerApiAuthentication: true },
    verifyAndNormalize: async (envelope) => {
      if (envelope.source === 'WEBHOOK') {
        const sig = String(envelope.headers['x-synth-sig'] || '');
        const expected = createHmac('sha256', secret).update(envelope.rawBody).digest('hex');
        if (sig !== expected) throw new ServiceUnavailableException('Invalid synthetic webhook HMAC signature.');
      }
      const p = JSON.parse(envelope.rawBody.toString('utf8'));
      return {
        eventId: p.eventId,
        providerId,
        providerPayoutReference: p.providerPayoutReference,
        instructionId: p.instructionId,
        occurredAt: new Date(p.occurredAt),
        outcome: p.outcome,
        amountPaise: p.amountPaise,
        currency: p.currency ?? 'INR',
        evidenceReference: p.evidenceReference,
        providerEnvironment: p.providerEnvironment ?? 'SANDBOX',
        fundingContextId: p.fundingContextId ?? 'SRC-SYNTH-637B',
        evidenceFingerprint: createHash('sha256').update(envelope.rawBody).digest('hex'),
        source: envelope.source,
        providerStatus: p.providerStatus ?? p.outcome,
        paymentMethod: method,
        operationId: p.operationId,
        reversalAmountPaise: p.reversalAmountPaise ?? p.reversedAmountPaise,
        reversedAmountPaise: p.reversedAmountPaise,
        feePaise: p.feePaise,
        taxPaise: p.taxPaise,
        authenticationMethod: 'SYNTHETIC_HMAC',
      };
    },
  };

  const eventService = new PayoutEventService(
    instructions as any,
    providerEvents as any,
    inbox as any,
    authorizations as any,
    fundReservations as any,
    settlements as any,
    employees as any,
    transactions,
    posting as any,
    outbox,
    new ProviderPayoutEvidenceVerifier([evidenceAdapter]),
    recovery,
    accountingService,
    financialSecurity,
  );
  const claimService = new PayoutClaimService(instructions as any);
  const runtime = new PayoutRuntimeService(
    instructions as any,
    authorizations as any,
    pickups as any,
    beneficiaries as any,
    selections as any,
    fundReservations as any,
    fundPolicies as any,
    settlements as any,
    employees as any,
    users as any,
    runtimeEvents as any,
    transactions,
    claimService,
    eventService,
    posting as any,
    payoutProvider,
    recipientSafety,
    makeStore([]) as any,
    verificationProvider,
    fundingConnectivity,
    fundingEvidence,
    recovery,
    acceptance,
    financialSecurity,
  );

  const reconService = new StatementReconciliationService(
    reconSources as any,
    reconBatches as any,
    reconTxns as any,
    reconRuns as any,
    reconMatches as any,
    reconClosures as any,
    instructions as any,
    makeStore([]) as any,
    inbox as any,
    transactions,
    outbox,
    exceptionService,
    disabledPayoutStatementReconciliationProvider,
    adminCredentials as any,
    recovery,
    financialSecurity,
  );

  const payAuth = new PaymentAuthorizationService(
    authorizations as any,
    instructions as any,
    authEvents as any,
    pickups as any,
    employees as any,
    users as any,
    divisions as any,
    beneficiaries as any,
    selections as any,
    fundReservations as any,
    adminCredentials as any,
    fundAuth,
    verificationProvider,
    payoutProvider,
    physicalCash,
    makeStore([]) as any,
    recipientSafety,
    financialSecurity,
    recovery,
  );

  let invoiceSeq = 10001;
  const sequenceService = {
    generateInvoiceNumber: async () => `INV-${invoiceSeq++}`,
    nextPickupCode: async () => `AK-637B-${invoiceSeq}`,
  } as any;

  const stateMachine = new PickupStateMachineService(pickupEvents as any);
  const settlementsService = new SettlementsService(
    settlements as any,
    makeStore([]) as any,
    invoices as any,
    pickups as any,
    otpChallenges as any,
    users as any,
    employees as any,
    stateMachine,
    sequenceService,
    transactions,
    { assertActive: async () => undefined } as any,
    outbox,
    undefined,
    customerProfiles as any,
    makeStore([]) as any,
    posting as any,
    pickupEvents as any,
    fundAuth,
    payAuth,
    smsService,
    physicalCash,
    recovery,
    commService,
    financialSecurity,
  );

  const pickupsService = new PickupsService(
    pickups as any,
    makeStore([]) as any,
    makeStore([]) as any,
    makeStore([]) as any,
    makeStore([]) as any,
    employees as any,
    makeStore([]) as any,
    {} as any,
    stateMachine,
    sequenceService,
    outbox,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    users as any,
    undefined,
    undefined,
    transactions,
    pickupEvents as any,
    undefined,
    makeStore([]) as any,
    posting as any,
    fundAuth,
    instructions as any,
    physicalCash,
  );

  const signWebhook = (payload: Record<string, unknown>) => {
    const rawBody = Buffer.from(JSON.stringify(payload));
    const sig = createHmac('sha256', secret).update(rawBody).digest('hex');
    return { rawBody, headers: { 'x-synth-sig': sig } };
  };

  return {
    divisionId,
    otherDivisionId,
    employeeProfileId,
    employeeUserId,
    suspendedEmployeeProfileId,
    suspendedEmployeeUserId,
    customerId,
    otherCustomerId,
    pickupId,
    amountPaise,
    empOwnFp,
    empRevokedFp,
    providerId,
    now,
    divisions,
    users,
    employees,
    adminCredentials,
    pickups,
    beneficiaries,
    selections,
    authorizations,
    instructions,
    settlements,
    invoices,
    otpChallenges,
    outboxStore,
    fundReservations,
    secPolicies,
    riskDecisions,
    alerts,
    exposureBuckets,
    exposureReservations,
    auditRecords,
    audits,
    accountingPolicies,
    postingRecords,
    exceptions,
    inbox,
    journals,
    journalLines,
    templates,
    deliveries,
    cashIssuances,
    cashMovements,
    cashReservations,
    cashHandovers,
    cashControls,
    cashReturns,
    reconBatches,
    reconTxns,
    reconMatches,
    recoveryRecords,
    suspensions,
    smsDeliveries,
    txControl,
    postingCtrl,
    runtimeMode,
    getSubmissionCount: () => submissionCount,
    signWebhook,
    fundAuth,
    recipientSafety,
    beneficiaryValidation,
    beneficiaryService,
    physicalCash,
    payAuth,
    runtime,
    eventService,
    accountingService,
    exceptionService,
    financialSecurity,
    recovery,
    reconService,
    commService,
    outbox,
    settlementsService,
    pickupsService,
    fundingEvidence,
    transactions,
  };
}

export async function createIsolatedNestHttpApp(): Promise<{
  app: INestApplication;
  tokenFor: (userId: string, roles: UserRole[], staffRole?: StaffRole, recentReauth?: boolean) => Promise<string>;
  stores: { users: ReturnType<typeof makeStore>; sessions: ReturnType<typeof makeStore>; adminCreds: ReturnType<typeof makeStore>; secPolicies: ReturnType<typeof makeStore>; riskDecisions: ReturnType<typeof makeStore>; alerts: ReturnType<typeof makeStore> };
}> {
  vi.stubEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017/isolated_http_p637b');
  vi.stubEnv('JWT_ACCESS_SECRET', 'isolated_http_secret_637b_key_123');
  vi.stubEnv('ENCRYPTION_MASTER_KEY', 'a'.repeat(64));
  vi.stubEnv('BENEFICIARY_FINGERPRINT_KEY', 'b'.repeat(64));
  vi.stubEnv('PAYOUT_DESTINATION_FINGERPRINT_KEY', 'b'.repeat(64));
  vi.stubEnv('NODE_ENV', 'test');

  const empty = makeStore([]);
  const users = makeStore([
    { _id: OID(1), roles: [UserRole.ADMIN], status: UserStatus.ACTIVE },
    { _id: OID(3), roles: [UserRole.ADMIN], status: UserStatus.ACTIVE },
    { _id: OID(4), roles: [UserRole.ADMIN], status: UserStatus.ACTIVE },
  ]);
  const adminCreds = makeStore([
    { _id: OID(101), userId: OID(1), role: StaffRole.SUPER_ADMIN, divisionId: OID(10) },
    { _id: OID(102), userId: OID(3), role: StaffRole.ACCOUNTANT, divisionId: OID(10) },
    { _id: OID(103), userId: OID(4), role: StaffRole.DISPATCHER, divisionId: OID(10) },
  ]);
  const sessions = makeStore<any>([]);
  const secPolicies = makeStore<any>([]);
  const riskDecisions = makeStore<any>([]);
  const alerts = makeStore<any>([]);

  const mockConnection = {
    readyState: 1,
    models: {},
    model: () => empty,
    close: async () => undefined,
    startSession: async () => ({ withTransaction: async (fn: any) => fn({}), endSession: async () => undefined }),
  };

  const builder = Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      IdentityModule,
      FundAuthorizationModule,
      PaymentAuthorizationModule,
      BeneficiaryModule,
      NotificationsModule,
    ],
    providers: [
      { provide: APP_INTERCEPTOR, useClass: ApiResponseInterceptor },
      { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    ],
  })
    .overrideProvider('OUTBOX_SERVICE').useValue({ createEvent: vi.fn(), processPendingEvents: vi.fn() })
    .overrideProvider(getConnectionToken()).useValue(mockConnection)
    .overrideProvider(getModelToken('User')).useValue(users)
    .overrideProvider(getModelToken('AdminCredential')).useValue(adminCreds)
    .overrideProvider(getModelToken('Session')).useValue(sessions)
    .overrideProvider(getModelToken('FinancialSecurityPolicy')).useValue(secPolicies)
    .overrideProvider(getModelToken('FinancialRiskDecisionRecord')).useValue(riskDecisions)
    .overrideProvider(getModelToken('SecurityOperationalAlert')).useValue(alerts);

  for (const name of [
    'OtpChallenge', 'CustomerProfile', 'EmployeeProfile', 'Division', 'AuditLog',
    'FundPolicy', 'FundReservation', 'FundApproval', 'FundEvent',
    'Pickup', 'PickupEvent', 'Settlement', 'OutboxEvent',
    'AppNotification', 'DeviceToken', 'CommunicationTemplate', 'PaymentNotificationDelivery',
    'Beneficiary', 'BeneficiaryEvent', 'PickupBeneficiarySelection',
    'TransactionAuthorization', 'PaymentInstruction', 'PaymentAuthorizationEvent',
    'PayoutProviderEvent', 'PayoutRuntimeEvent', 'PayoutEvidenceInbox', 'PayoutBeneficiaryLink',
    'EmployeePaymentIdentityEvent', 'VerificationEntitlementPolicy', 'VerificationChargeAuthorization',
    'VerificationPolicyEvent', 'FundingPolicy', 'FundingEvidence', 'PayoutRetryPolicy',
    'PayoutRecoveryRecord', 'PayoutSuspensionScope', 'PayoutRecoveryEvent', 'PayoutAccountingPolicy',
    'PayoutFinancialPostingRecord', 'PayoutFinancialException', 'PayoutFinancialExceptionEvent',
    'StatementSource', 'StatementImportBatch', 'StatementTransaction', 'ReconciliationRun',
    'ReconciliationMatch', 'ReconciliationPeriodClosure', 'FinancialExposureBucket',
    'FinancialExposureReservation', 'SecurityAuditRecord', 'FinancialAccount',
    'FinancialJournal', 'FinancialJournalLine', 'FinancialJournalEntry', 'Counter',
  ]) {
    builder.overrideProvider(getModelToken(name)).useValue(empty);
  }

  const mod = await builder.compile();
  const app = mod.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();

  const jwtService = mod.get(JwtService);
  const tokenFor = async (userId: string, roles: UserRole[], staffRole?: StaffRole, recentReauth = true) => {
    const sid = OID(Math.floor(Math.random() * 50_000) + 100);
    await sessions.create({
      _id: sid,
      userId,
      revoked: false,
      expiresAt: new Date(Date.now() + 3_600_000),
      reauthenticatedAt: recentReauth ? new Date() : null,
      createdAt: new Date(),
    });
    return jwtService.sign(
      { sub: userId, sessionId: sid, roles, staffRole },
      { secret: 'isolated_http_secret_637b_key_123', expiresIn: '15m' },
    );
  };

  return { app, tokenFor, stores: { users, sessions, adminCreds, secPolicies, riskDecisions, alerts } };
}
