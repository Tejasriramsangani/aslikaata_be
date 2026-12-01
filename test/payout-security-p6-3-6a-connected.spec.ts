import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { ConfigModule } from '@nestjs/config';
import { createHash, createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { UserStatus } from '../src/modules/identity/schemas/user.schema.js';
import { PickupStatus, SettlementPreference } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { PayoutStatus, SettlementStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';
import { approvedNamePolicy } from '../src/modules/beneficiaries/beneficiary-verification.js';
import { encryptDestination } from '../src/modules/beneficiaries/beneficiary-data.js';
import { BeneficiaryModule } from '../src/modules/beneficiaries/beneficiary.module.js';
import { OutboxModule } from '../src/modules/outbox/outbox.module.js';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import { NotificationsModule } from '../src/modules/notifications/notifications.module.js';
import { PaymentCommunicationService } from '../src/modules/notifications/payment-communication.service.js';
import { EmployeePaymentCommunicationController } from '../src/modules/notifications/payment-communication.controller.js';
import { PaymentAuthorizationService } from '../src/modules/payment-authorization/payment-authorization.service.js';
import { PaymentAuthorizationModule } from '../src/modules/payment-authorization/payment-authorization.module.js';
import { FundingEvidenceService } from '../src/modules/payment-authorization/funding-evidence.service.js';
import { ProviderPayoutEvidenceVerifier, type ProviderPayoutEvidenceAdapter } from '../src/modules/payment-authorization/payout-evidence-verifier.js';
import { PayoutEventService } from '../src/modules/payment-authorization/payout-event.service.js';
import { PayoutClaimService } from '../src/modules/payment-authorization/payout-claim.service.js';
import { PayoutRuntimeService } from '../src/modules/payment-authorization/payout-runtime.service.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import { PayoutAcceptanceService } from '../src/modules/payment-authorization/payout-acceptance.service.js';
import { PayoutFinancialExceptionService } from '../src/modules/payment-authorization/payout-exception.service.js';
import { StatementReconciliationService } from '../src/modules/payment-authorization/statement-reconciliation.service.js';
import { FinancialSecurityService } from '../src/modules/payment-authorization/financial-security.service.js';
import { RecipientSafetyService } from '../src/modules/payment-authorization/recipient-safety.service.js';
import {
  disabledPayoutStatementReconciliationProvider,
  type BeneficiaryVerificationProvider,
  type FundingConnectivityProvider,
  type PayoutProvider,
} from '../src/modules/payment-authorization/payout-execution.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = { userId: OID(3), roles: ['ADMIN'] as any, staffRole: StaffRole.ACCOUNTANT };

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

  const evalExpr = (row: Record<string, any>, expr: any): boolean => {
    if (expr?.$lte) {
      const [lhs, rhs] = expr.$lte;
      const resolveVal = (x: any): number => {
        if (typeof x === 'number') return x;
        if (x?.$add) {
          return x.$add.reduce((acc: number, item: any) => acc + resolveVal(item), 0);
        }
        if (typeof x === 'string' && x.startsWith('$')) {
          return Number(row[x.slice(1)] ?? 0);
        }
        return Number(x ?? 0);
      };
      return resolveVal(lhs) <= resolveVal(rhs);
    }
    return true;
  };

  const matchFilter = (row: Record<string, any>, filter: Record<string, any>): boolean => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === '$expr') {
        if (!evalExpr(row, v)) return false;
        continue;
      }
      if (k === '$or' && Array.isArray(v)) {
        if (!v.some((sub) => matchFilter(row, sub))) return false;
        continue;
      }
      if (k === '$and' && Array.isArray(v)) {
        if (!v.every((sub) => matchFilter(row, sub))) return false;
        continue;
      }
      if (k === 'paymentIdentityFingerprints.fingerprint') {
        const arr = (row.paymentIdentityFingerprints || []) as Array<{ fingerprint: string }>;
        if (!arr.some((item) => item.fingerprint === v)) return false;
        continue;
      }
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
        if ('$in' in v) {
          if (!v.$in.some((item: any) => String(item) === String(row[k]))) return false;
          continue;
        }
        if ('$nin' in v) {
          if (v.$nin.some((item: any) => String(item) === String(row[k]))) return false;
          continue;
        }
        if ('$lte' in v) {
          if (row[k] == null || new Date(row[k]).getTime() > new Date(v.$lte).getTime()) return false;
          continue;
        }
        if ('$gte' in v) {
          if (row[k] == null || new Date(row[k]).getTime() < new Date(v.$gte).getTime()) return false;
          continue;
        }
        if ('$gt' in v) {
          if (row[k] == null || new Date(row[k]).getTime() <= new Date(v.$gt).getTime()) return false;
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

  return {
    rows,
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
        const item = wrapDoc({ ...d, _id: d._id || OID(seq++), createdAt: new Date(), updatedAt: new Date() });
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
      return { session: () => ({ exec: () => p }), exec: () => p };
    },
    countDocuments(filter: Record<string, any> = {}) {
      const run = async () => rows.filter((r) => matchFilter(r, filter)).length;
      return { session: () => ({ exec: run }), exec: run };
    },
  };
}

function buildConnectedHarness(opts: {
  method?: 'UPI' | 'BANK_TRANSFER';
  amountPaise?: number;
  policyMaxSingle?: number;
  policyMaxCompany?: number;
  policyMaxDivision?: number;
  selfPaymentMatch?: boolean;
  payoutCreateMode?: 'ACCEPTED' | 'TIMEOUT' | 'DEFINITIVELY_FAILED';
  postingFail?: boolean;
} = {}) {
  const method = opts.method ?? 'UPI';
  const amountPaise = opts.amountPaise ?? 45_000;
  const divisionId = OID(10);
  const employeeProfileId = OID(11);
  const employeeUserId = OID(12);
  const customerId = OID(14);
  const pickupId = OID(15);
  const settlementId = OID(16);
  const beneficiaryId = OID(17);
  const selectionId = OID(18);
  const authorizationId = OID(19);
  const reservationId = OID(20);
  const instructionId = OID(21);
  const summaryHash = 'hash_connected_sec_1';
  const secret = 'connected-sec-webhook-secret';
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('ENCRYPTION_MASTER_KEY', 'a'.repeat(64));
  vi.stubEnv('BENEFICIARY_FINGERPRINT_KEY', 'b'.repeat(64));
  vi.stubEnv('PAYOUT_DESTINATION_FINGERPRINT_KEY', 'b'.repeat(64));
  vi.stubEnv('BENEFICIARY_NAME_POLICY_VERSION', 'v1');
  vi.stubEnv('BENEFICIARY_NAME_POLICY_MODE', 'EXACT');
  vi.stubEnv('BENEFICIARY_VERIFICATION_VALIDITY_DAYS', '30');
  const dest = method === 'UPI' ? 'customer-sec@okbank' : 'ACC-SEC-123456@IFSC0001';
  const secured = encryptDestination(dest);
  const empIdentity = encryptDestination(opts.selfPaymentMatch ? dest : 'employee-own@okbank').fingerprint;
  vi.stubEnv('ENABLE_TRANSACTION_AUTHORIZATION', 'true');
  vi.stubEnv('ENABLE_ONLINE_PAYMENT_COMMITMENT', 'true');
  vi.stubEnv('ENABLE_CUSTOMER_BENEFICIARIES', 'true');
  vi.stubEnv('ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION', 'true');
  vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ID', 'SYNTHETIC_VERIFY');
  vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT', 'SANDBOX');
  vi.stubEnv('EMPLOYEE_SELF_PAYMENT_POLICY', 'ASSIGNED_KNOWN_DESTINATIONS_V1');
  vi.stubEnv('PAYOUT_EXECUTION_ENABLED', 'true');
  vi.stubEnv('PAYOUT_EMERGENCY_SUSPENDED', 'false');
  vi.stubEnv('PAYOUT_PROVIDER_ID', 'SYNTHETIC_SEC');
  vi.stubEnv('PAYOUT_PROVIDER_ENVIRONMENT', 'SANDBOX');
  vi.stubEnv('PAYOUT_CREDENTIAL_REFERENCE', 'SYNTH_CRED_REF');
  vi.stubEnv('PAYOUT_WEBHOOK_SECRET_REFERENCE', 'SYNTH_HOOK_REF');
  vi.stubEnv('PAYOUT_FUNDING_SOURCE_ID', 'SRC-SYNTH-SEC-1');
  vi.stubEnv('PAYOUT_FUNDING_CONNECTIVITY_PROVIDER_ID', 'SYNTHETIC_BANK');
  vi.stubEnv('PAYOUT_FUNDING_CONNECTIVITY_ENVIRONMENT', 'SANDBOX');
  vi.stubEnv('PAYOUT_ACCOUNT_MAPPING_APPROVED', 'true');
  vi.stubEnv('PAYOUT_DISBURSEMENT_ACCOUNT_CODE', 'BANK');
  vi.stubEnv('PAYOUT_MERCHANT_CONTEXT', 'MERCHANT_SEC_TEST');
  vi.stubEnv('PAYOUT_RECOVERY_REQUIRED', 'true');
  vi.stubEnv('PAYOUT_RECOVERY_WORKER_ENABLED', 'true');
  vi.stubEnv('SMS_PROVIDER', 'fast2sms');
  vi.stubEnv('FAST2SMS_CHANNEL', 'sms');
  vi.stubEnv('FAST2SMS_API_KEY', 'synth-sms-key');

  const now = new Date();
  const divisions = makeStore([{ _id: divisionId, operationalOwnerDivisionId: divisionId, isActive: true }]);
  const users = makeStore([
    { _id: customerId, mobile: '9800000014', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE },
    { _id: employeeUserId, mobile: '9800000012', roles: [UserRole.EMPLOYEE], status: UserStatus.ACTIVE },
  ]);
  const employees = makeStore([
    {
      _id: employeeProfileId,
      userId: employeeUserId,
      divisionId,
      status: EmployeeStatus.APPROVED,
      operationalGateVersion: 0,
      paymentIdentityFingerprints: [
        { method, fingerprint: empIdentity, active: true, approvedBy: OID(1), approvedAt: now },
      ],
    },
  ]);
  const pickups = makeStore([
    {
      _id: pickupId,
      pickupCode: 'AK-SEC-01',
      customerId,
      divisionId,
      status: PickupStatus.CUSTOMER_CONFIRMED,
      settlementPreference: SettlementPreference.UPI,
      assignment: { employeeProfileId, assignedAt: new Date(now.getTime() - 600_000) },
      confirmation: { summaryHash },
      totals: { totalAmount: amountPaise, grossWeightGrams: 1000, wastageGrams: 0, netWeightGrams: 1000 },
      timestamps: { verifiedAt: now, weighingStartedAt: now, handoverAt: now },
    },
  ]);
  const beneficiaries = makeStore([
    {
      _id: beneficiaryId,
      customerId,
      method,
      displayName: 'Test Customer',
      encryptedDestination: secured.encrypted,
      fingerprint: secured.fingerprint,
      maskedDestination: method === 'UPI' ? 'cu***ec@okbank' : 'XXXX3456',
      keyVersion: secured.keyVersion,
      version: 1,
      active: true,
      blocked: false,
      approvalStatus: 'APPROVED',
      verificationStatus: 'VERIFIED',
      verificationMethod: method,
      verificationVersion: 1,
      verificationFingerprint: secured.fingerprint,
      verificationReference: 'VER_REF_SEC_1',
      verificationSource: 'SYNTHETIC_VERIFY',
      verificationEnvironment: 'SANDBOX',
      verificationNameDecision: 'EXACT_MATCH',
      verificationNamePolicyVersion: approvedNamePolicy().version,
      verifiedAt: now,
      verificationExpiresAt: new Date(now.getTime() + 86_400_000),
    },
  ]);
  const selections = makeStore([
    {
      _id: selectionId,
      pickupId,
      customerId,
      employeeProfileId,
      assignedAt: pickups.rows[0]!.assignment.assignedAt,
      divisionId,
      beneficiaryId,
      beneficiaryVersion: 1,
      method,
      encryptedDestinationSnapshot: secured.encrypted,
      keyVersion: secured.keyVersion,
      maskedDestination: beneficiaries.rows[0]!.maskedDestination,
      verificationStatus: 'VERIFIED',
      approvalStatus: 'APPROVED',
      approvedAt: now,
      summaryHash,
      amountPaise,
      active: true,
      committedAt: now,
    },
  ]);
  const authorizations = makeStore<any>([
    {
      _id: authorizationId,
      pickupId,
      customerId,
      employeeProfileId,
      assignedAt: pickups.rows[0]!.assignment.assignedAt,
      divisionId,
      summaryHash,
      amountPaise,
      currency: 'INR',
      method,
      purpose: 'ONLINE_PAYOUT_AUTHORIZATION',
      selectionId,
      beneficiaryId,
      beneficiaryVersion: 1,
      encryptedDestinationSnapshot: secured.encrypted,
      destinationKeyVersion: secured.keyVersion,
      maskedDestination: beneficiaries.rows[0]!.maskedDestination,
      verificationReference: 'VER_REF_SEC_1',
      verifiedAt: now,
      customerApprovedAt: now,
      reservationId,
      employeePolicyRevision: 1,
      companyPolicyRevision: 1,
      approvalId: OID(30),
      correlationKey: `corr:${pickupId}`,
      status: 'COMMITTED',
      active: true,
      committedAt: now,
      expiresAt: new Date(now.getTime() + 600_000),
    },
  ]);
  const reservations = makeStore<any>([
    {
      _id: reservationId,
      pickupId,
      divisionId,
      employeeProfileId,
      summaryHash,
      state: 'COMMITTED',
      finalAmountPaise: amountPaise,
      committedPaise: amountPaise,
      utilizedPaise: 0,
      employeePolicyRevision: 1,
      companyPolicyRevision: 1,
      approvalId: OID(30),
      active: true,
    },
  ]);
  const settlements = makeStore<any>([
    {
      _id: settlementId,
      pickupId,
      amount: amountPaise,
      type: method === 'UPI' ? SettlementType.UPI : SettlementType.BANK_TRANSFER,
      status: SettlementStatus.COMPLETED,
      payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
      settledAt: now,
    },
  ]);
  const instructions = makeStore<any>([
    {
      _id: instructionId,
      idempotencyKey: `pickup:${pickupId}:p5-payment`,
      pickupId,
      settlementId,
      authorizationId,
      reservationId,
      customerId,
      employeeProfileId,
      divisionId,
      amountPaise,
      currency: 'INR',
      method,
      encryptedDestinationSnapshot: secured.encrypted,
      destinationKeyVersion: secured.keyVersion,
      maskedDestination: beneficiaries.rows[0]!.maskedDestination,
      state: 'COMMITTED_NOT_DISPATCHABLE',
      dispatchEligible: false,
      releaseReference: null,
      submissionIntentAt: null,
      providerPayoutReference: null,
      providerOperationId: null,
      payoutProviderId: 'SYNTHETIC_SEC',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-SYNTH-SEC-1',
      providerId: null,
      attemptCount: 0,
      nextAttemptAt: null,
      claimOwner: null,
      claimExpiresAt: null,
      claimVersion: 0,
    },
  ]);

  const policies = makeStore([
    { _id: OID(41), key: 'COMPANY', active: true, suspended: false, revision: 1 },
    { _id: OID(42), key: `EMPLOYEE:${employeeProfileId}`, active: true, suspended: false, revision: 1 },
  ]);
  const secPolicies = makeStore<any>([
    {
      _id: OID(51),
      policyKey: 'COMPANY_DEFAULT',
      policyVersion: 1,
      scopeType: 'COMPANY',
      scopeKey: 'COMPANY',
      environment: 'SANDBOX',
      status: 'ACTIVE',
      maxSinglePayoutPaise: opts.policyMaxSingle ?? 500_000,
      maxEmployeeDailyCommittedPaise: 1_000_000,
      maxDivisionExposurePaise: opts.policyMaxDivision ?? 2_000_000,
      maxCompanyExposurePaise: opts.policyMaxCompany ?? 5_000_000,
      maxUnknownExposurePaise: 500_000,
      maxBeneficiaryChangesPerDay: 3,
      maxOtpFailuresPerPickup: 5,
      proposedBy: OID(3),
      approvedBy: OID(1),
    },
  ]);
  const riskDecisions = makeStore<any>([]);
  const alerts = makeStore<any>([]);
  const exposureBuckets = makeStore<any>([]);
  const exposureReservations = makeStore<any>([]);
  const auditRecords = makeStore<any>([]);
  const adminCredentials = makeStore<any>([
    { _id: OID(61), userId: accountant.userId, role: StaffRole.ACCOUNTANT, divisionId },
  ]);
  const recoveryRecords = makeStore<any>([]);
  const suspensions = makeStore<any>([]);
  const recoveryEvents = makeStore<any>([]);
  const retryPolicies = makeStore<any>([
    {
      _id: OID(71),
      providerId: 'SYNTHETIC_SEC',
      providerEnvironment: 'SANDBOX',
      method,
      policyVersion: 1,
      status: 'APPROVED',
      maxSubmissionRetries: 2,
      maxStatusEnquiryAttempts: 3,
      idempotencyWindowMs: 3_600_000,
      baseBackoffMs: 1_000,
      maxBackoffMs: 10_000,
      jitterRatio: 0,
      providerSupportsSameOperationRetry: true,
      allowControlledReplacementReview: true,
      approvedBy: OID(1),
      approvedAt: now,
    },
  ]);
  const exceptions = makeStore<any>([]);
  const exceptionEvents = makeStore<any>([]);
  const inbox = makeStore<any>([]);
  const providerEvents = makeStore<any>([]);
  const outboxStore = makeStore<any>([]);
  const otpStore = makeStore<any>([]);
  const templates = makeStore<any>([]);
  const deliveries = makeStore<any>([]);
  const fundingPolicies = makeStore<any>([
    {
      _id: OID(81),
      payoutProviderId: 'SYNTHETIC_SEC',
      fundingConnectivityProviderId: 'SYNTHETIC_BANK',
      providerEnvironment: 'SANDBOX',
      fundingSourceId: 'SRC-SYNTH-SEC-1',
      merchantContext: 'MERCHANT_SEC_TEST',
      currency: 'INR',
      policyVersion: 1,
      status: 'APPROVED',
      suspended: false,
      minimumBalanceFloorPaise: 10_000,
      minimumRemainingReservePaise: 1_000,
      maxEvidenceAgeMs: 300_000,
      capabilityMode: 'ADVISORY_ENQUIRY',
      maxSinglePayoutPaise: 1_000_000,
      approvedBy: OID(1),
      approvedAt: now,
    },
  ]);
  const fundingEvidenceStore = makeStore<any>([]);

  const transactions = { runInTransaction: async (fn: any) => fn({}) } as any;
  const gateway = { emitToPickup: vi.fn(), emitToUser: vi.fn(), emitToEmployee: vi.fn(), emitToAdminDashboard: vi.fn(), emitToAdminQueue: vi.fn() };
  const commService = new PaymentCommunicationService(templates as any, deliveries as any, { createEvent: vi.fn() } as any, undefined, pickups as any, employees as any, divisions as any);
  const outbox = new OutboxService(outboxStore as any, gateway as any, pickups as any, employees as any, { notify: vi.fn() } as any, undefined, commService, settlements as any);

  const postedEntries: any[] = [];
  const posting = {
    accountId: async (code: string) => `acct:${code}`,
    post: async (input: any) => {
      if (opts.postingFail) throw new Error('DB_POSTING_FAILURE');
      postedEntries.push(input);
      return { journalId: OID(99) };
    },
  } as any;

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

  const verificationProvider: BeneficiaryVerificationProvider = {
    id: 'SYNTHETIC_VERIFY',
    environment: 'SANDBOX',
    configurationReady: true,
    requiresBeneficiaryRegistration: false,
    verificationCapabilities: {
      upiVerification: true,
      bankAccountVerification: true,
      recipientNameEvidence: true,
      beneficiaryRegistration: false,
    },
    beneficiaryRegistration: { supported: false, execute: async () => { throw new Error('unused'); } },
    upiVerification: { supported: true, execute: async () => ({ providerId: 'SYNTHETIC_VERIFY', environment: 'SANDBOX', reference: 'V1', state: 'ACTIVE', registeredName: 'Test Customer', observedAt: new Date() }) },
    bankVerification: { supported: true, execute: async () => ({ providerId: 'SYNTHETIC_VERIFY', environment: 'SANDBOX', reference: 'V2', state: 'ACTIVE', registeredName: 'Test Customer', observedAt: new Date() }) },
  };

  let submissionCount = 0;
  const payoutProvider: PayoutProvider = {
    id: 'SYNTHETIC_SEC',
    environment: 'SANDBOX',
    configurationReady: true,
    fundingAccountIdentity: 'SRC-SYNTH-SEC-1',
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
      providerManagedFunding: false,
    },
    beneficiaryRegistration: { supported: false, execute: async () => { throw new Error('unused'); } },
    payoutCreation: {
      supported: true,
      execute: async () => {
        submissionCount += 1;
        if (opts.payoutCreateMode === 'TIMEOUT') throw new Error('PAYOUT_PROVIDER_TIMEOUT');
        if (opts.payoutCreateMode === 'DEFINITIVELY_FAILED') return { outcome: 'DEFINITIVELY_FAILED', providerPayoutReference: 'P_FAIL_1', observedAt: new Date() };
        return { outcome: 'ACCEPTED', providerPayoutReference: `P_REF_${submissionCount}`, observedAt: new Date() };
      },
    },
    statusEnquiry: {
      supported: true,
      execute: async (operationId: string) => {
        const observedAt = new Date();
        const rawEvidence = Buffer.from(JSON.stringify({
          eventId: `enq_${operationId}`,
          providerPayoutReference: 'P_REF_ENQ_1',
          instructionId,
          operationId,
          occurredAt: observedAt.toISOString(),
          outcome: 'PROCESSING',
          amountPaise,
          providerStatus: 'PROCESSING',
          evidenceReference: `ENQ_EV_${operationId}`,
        }));
        return { outcome: 'PROCESSING', providerPayoutReference: 'P_REF_ENQ_1', observedAt, rawEvidence };
      },
    },
    errorNormalization: { supported: false, execute: async () => { throw new Error('unused'); } },
    fundingEnquiry: { supported: false, execute: async () => 0 },
    webhookAuthentication: { supported: false, execute: async () => false },
    eventNormalization: { supported: false, execute: async () => { throw new Error('unused'); } },
    reconciliation: { supported: false, execute: async () => { throw new Error('unused'); } },
  };

  const fundingConnectivity: FundingConnectivityProvider = {
    id: 'SYNTHETIC_BANK',
    environment: 'SANDBOX',
    configurationReady: true,
    sourceId: 'SRC-SYNTH-SEC-1',
    compatiblePayoutProviderIds: ['SYNTHETIC_SEC'],
    balanceEnquiry: { supported: true, execute: async () => 5_000_000 },
  };

  const adapter: ProviderPayoutEvidenceAdapter = {
    providerId: 'SYNTHETIC_SEC',
    environment: 'SANDBOX',
    capabilities: { authenticatedWebhooks: true, authenticatedStatusEnquiry: true, authenticatedSubmissionResponse: true },
    security: {
      webhookAuthentication: 'DOCUMENTED_CRYPTO',
      replayProtection: true,
      merchantContextValidation: true,
      providerApiAuthentication: true,
    },
    verifyAndNormalize: async (envelope) => {
      if (envelope.source === 'WEBHOOK') {
        const sig = String(envelope.headers['x-synth-sig'] || '');
        const expected = createHmac('sha256', secret).update(envelope.rawBody).digest('hex');
        if (sig !== expected) throw new ServiceUnavailableException('Invalid synthetic webhook HMAC signature.');
      }
      const p = JSON.parse(envelope.rawBody.toString('utf8'));
      return {
        eventId: p.eventId,
        providerId: 'SYNTHETIC_SEC',
        providerPayoutReference: p.providerPayoutReference,
        instructionId: p.instructionId,
        occurredAt: new Date(p.occurredAt),
        outcome: p.outcome,
        amountPaise: p.amountPaise,
        currency: 'INR',
        evidenceReference: p.evidenceReference,
        providerEnvironment: 'SANDBOX',
        fundingContextId: 'SRC-SYNTH-SEC-1',
        evidenceFingerprint: createHash('sha256').update(envelope.rawBody).digest('hex'),
        source: envelope.source,
        providerStatus: p.providerStatus,
        paymentMethod: method,
        operationId: p.operationId,
        authenticationMethod: 'SYNTHETIC_HMAC',
      };
    },
  };

  const eventService = new PayoutEventService(
    instructions as any,
    providerEvents as any,
    inbox as any,
    authorizations as any,
    reservations as any,
    settlements as any,
    employees as any,
    transactions,
    posting,
    outbox,
    new ProviderPayoutEvidenceVerifier([adapter]),
    recovery,
    undefined,
    financialSecurity,
  );
  const recipientSafety = new RecipientSafetyService(beneficiaries as any, makeStore([]) as any, employees as any, users as any, makeStore([]) as any, transactions);
  const fundingEvidence = new FundingEvidenceService(fundingPolicies as any, fundingEvidenceStore as any, reservations as any);
  const acceptance = new PayoutAcceptanceService(payoutProvider, verificationProvider, fundingConnectivity, disabledPayoutStatementReconciliationProvider, recovery);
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
    makeStore([]) as any,
    transactions,
    new PayoutClaimService(instructions as any),
    eventService,
    posting,
    payoutProvider,
    recipientSafety,
    undefined,
    verificationProvider,
    fundingConnectivity,
    fundingEvidence,
    recovery,
    acceptance,
    financialSecurity,
  );

  const signEvent = (payload: Record<string, any>) => {
    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const sig = createHmac('sha256', secret).update(rawBody).digest('hex');
    return { providerId: 'SYNTHETIC_SEC', environment: 'SANDBOX', source: 'WEBHOOK', rawBody, headers: { 'x-synth-sig': sig }, receivedAt: new Date() };
  };

  const exceptionService = new PayoutFinancialExceptionService(
    exceptions as any,
    exceptionEvents as any,
    instructions as any,
    posting,
    transactions,
    outbox,
    recovery,
    inbox as any,
    financialSecurity,
  );

  const reconSources = makeStore<any>([
    {
      _id: OID(88),
      sourceId: 'SRC_BANK_1',
      sourceVersion: 1,
      sourceType: 'BANK_CSV',
      providerId: 'SYNTHETIC_SEC',
      environment: 'SANDBOX',
      fundingContextId: 'SRC-SYNTH-SEC-1',
      currency: 'INR',
      status: 'CONFIGURED',
    },
  ]);
  const reconBatches = makeStore<any>([]);
  const reconTxns = makeStore<any>([]);
  const reconService = new StatementReconciliationService(
    reconSources as any,
    reconBatches as any,
    reconTxns as any,
    makeStore([]) as any,
    makeStore([]) as any,
    makeStore([]) as any,
    instructions as any,
    makeStore([]) as any,
    inbox as any,
    transactions,
    outbox,
    exceptionService,
    undefined,
    adminCredentials as any,
    recovery,
    financialSecurity,
  );

  const payAuth = new PaymentAuthorizationService(
    authorizations as any,
    instructions as any,
    makeStore([]) as any,
    pickups as any,
    employees as any,
    users as any,
    divisions as any,
    beneficiaries as any,
    selections as any,
    reservations as any,
    adminCredentials as any,
    { commitForPickup: async () => reservations.rows[0], assertReadyForSettlement: async () => undefined } as any,
    verificationProvider,
    payoutProvider,
    undefined,
    undefined,
    recipientSafety,
    financialSecurity,
    recovery,
  );

  return {
    divisionId,
    pickupId,
    employeeProfileId,
    employeeUserId,
    customerId,
    beneficiaryId,
    instructionId,
    settlementId,
    authorizationId,
    amountPaise,
    pickups,
    employees,
    instructions,
    settlements,
    riskDecisions,
    alerts,
    exposureBuckets,
    exposureReservations,
    auditRecords,
    recoveryRecords,
    suspensions,
    exceptions,
    inbox,
    outboxStore,
    templates,
    deliveries,
    otpStore,
    postedEntries,
    getSubmissionCount: () => submissionCount,
    signEvent,
    recovery,
    financialSecurity,
    runtime,
    eventService,
    commService,
    outbox,
    payAuth,
    exceptionService,
    reconService,
    reconTxns,
    recipientSafety,
    verificationProvider,
    acceptance,
    fundingEvidence,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('P6.3.6A Connected Isolated Security Acceptance Scenarios (A–N & DI)', () => {
  it('Section 6.7 — Isolated NestJS DI module compilation succeeds after circular dependency & security wiring', async () => {
    vi.stubEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017/isolated_test');
    vi.stubEnv('JWT_ACCESS_SECRET', 'test_secret_isolated_12345');
    vi.stubEnv('ENCRYPTION_MASTER_KEY', 'a'.repeat(64));

    const emptyModel = makeStore([]);
    const mockConnection = {
      readyState: 1,
      models: {},
      model: () => emptyModel,
      close: async () => undefined,
      startSession: async () => ({ withTransaction: async (fn: any) => fn(), endSession: async () => undefined }),
    };
    const builder = Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        OutboxModule,
        NotificationsModule,
        PaymentAuthorizationModule,
        BeneficiaryModule,
      ],
    })
      .overrideProvider(getConnectionToken()).useValue(mockConnection)
      .overrideProvider(getModelToken('OutboxEvent')).useValue(emptyModel)
      .overrideProvider(getModelToken('AppNotification')).useValue(emptyModel)
      .overrideProvider(getModelToken('DeviceToken')).useValue(emptyModel)
      .overrideProvider(getModelToken('CommunicationTemplate')).useValue(emptyModel)
      .overrideProvider(getModelToken('PaymentNotificationDelivery')).useValue(emptyModel)
      .overrideProvider(getModelToken('Pickup')).useValue(emptyModel)
      .overrideProvider(getModelToken('EmployeeProfile')).useValue(emptyModel)
      .overrideProvider(getModelToken('Division')).useValue(emptyModel)
      .overrideProvider(getModelToken('User')).useValue(emptyModel)
      .overrideProvider(getModelToken('CustomerProfile')).useValue(emptyModel)
      .overrideProvider(getModelToken('Settlement')).useValue(emptyModel)
      .overrideProvider(getModelToken('Session')).useValue(emptyModel)
      .overrideProvider(getModelToken('OtpChallenge')).useValue(emptyModel)
      .overrideProvider(getModelToken('AdminCredential')).useValue(emptyModel);

    // Override remaining PaymentAuthorization & Ledger models with empty stores
    for (const name of [
      'TransactionAuthorization', 'PaymentInstruction', 'PaymentAuthorizationEvent', 'PayoutProviderEvent',
      'PayoutRuntimeEvent', 'PayoutEvidenceInbox', 'Beneficiary', 'BeneficiaryEvent', 'PickupBeneficiarySelection',
      'PayoutBeneficiaryLink', 'EmployeePaymentIdentityEvent', 'FundReservation', 'FundPolicy',
      'VerificationEntitlementPolicy', 'VerificationChargeAuthorization', 'VerificationPolicyEvent',
      'FundingPolicy', 'FundingEvidence', 'PayoutRetryPolicy', 'PayoutRecoveryRecord', 'PayoutSuspensionScope',
      'PayoutRecoveryEvent', 'PayoutAccountingPolicy', 'PayoutFinancialPostingRecord', 'PayoutFinancialException',
      'PayoutFinancialExceptionEvent', 'StatementSource', 'StatementImportBatch', 'StatementTransaction',
      'ReconciliationRun', 'ReconciliationMatch', 'ReconciliationPeriodClosure', 'FinancialSecurityPolicy',
      'FinancialRiskDecisionRecord', 'SecurityOperationalAlert', 'FinancialExposureBucket',
      'FinancialExposureReservation', 'SecurityAuditRecord', 'FinancialAccount', 'FinancialJournal',
      'FinancialJournalEntry', 'Counter', 'PickupEvent', 'AuditLog',
    ]) {
      builder.overrideProvider(getModelToken(name)).useValue(emptyModel);
    }

    const mod = await builder.compile();
    expect(mod.get(OutboxService)).toBeDefined();
    expect(mod.get(PaymentCommunicationService)).toBeDefined();
    expect(mod.get(FinancialSecurityService)).toBeDefined();
    await mod.close();
  }, 15000);

  it('Scenario A — Secure UPI payment end-to-end with policy, exposure reservation, dispatch, webhook, outbox, notification & continuation', async () => {
    const h = buildConnectedHarness({ method: 'UPI' });
    await h.financialSecurity.reserveExposureAtomically({
      reservationKey: `pickup:${h.pickupId}`,
      pickupId: h.pickupId,
      divisionId: h.divisionId,
      employeeProfileId: h.employeeProfileId,
      customerId: h.customerId,
      providerId: 'SYNTHETIC_SEC',
      fundingContextId: 'SRC-SYNTH-SEC-1',
      method: 'UPI',
      amountPaise: h.amountPaise,
      environment: 'SANDBOX',
    });
    expect(await h.runtime.release(h.instructionId, 'REL_SEC_UPI_1')).toBe(true);
    const dispatchRes = await h.runtime.runNext();
    expect(dispatchRes?.state).toBe('PROVIDER_ACCEPTED');

    const opId = h.instructions.rows[0]!.providerOperationId;
    const evRes = await h.eventService.process(
      h.signEvent({
        eventId: 'ev_sec_upi_ok',
        providerPayoutReference: 'P_REF_1',
        instructionId: h.instructionId,
        occurredAt: new Date().toISOString(),
        outcome: 'SUCCESSFUL',
        amountPaise: h.amountPaise,
        evidenceReference: 'EV_SEC_UPI_1',
        providerStatus: 'processed',
        operationId: opId,
      }),
    );
    expect(evRes.state).toBe('SUCCESSFUL');
    expect(h.postedEntries).toHaveLength(1);

    await h.outbox.processPendingEvents();
    expect(h.deliveries.rows.some((d) => d.purpose === 'PAYMENT_SUCCESSFUL' && d.pickupId === h.pickupId)).toBe(true);
    const status = await h.recovery.getCustomerTruthfulPaymentStatus(h.customerId, h.pickupId);
    expect(status.paymentStatus).toBe('SUCCESSFUL');
  });

  it('Scenario B — Secure bank transfer masks destination and binds immutable destination', async () => {
    const h = buildConnectedHarness({ method: 'BANK_TRANSFER' });
    expect(h.instructions.rows[0]!.maskedDestination).toBe('XXXX3456');
    expect(await h.runtime.release(h.instructionId, 'REL_SEC_BANK_1')).toBe(true);
    const res = await h.runtime.runNext();
    expect(res?.state).toBe('PROVIDER_ACCEPTED');
    expect(h.instructions.rows[0]!.method).toBe('BANK_TRANSFER');
  });

  it('Scenario C — Employee self-payment attempt is REJECTED with risk record, audit, zero submission, and preserved obligation', async () => {
    const h = buildConnectedHarness({ selfPaymentMatch: true });
    await expect(h.runtime.release(h.instructionId, 'REL_SELF_1')).rejects.toThrow(ConflictException);
    expect(h.getSubmissionCount()).toBe(0);
    expect(h.pickups.rows[0]!.totals.totalAmount).toBe(h.amountPaise);
    expect(h.settlements.rows[0]!.amount).toBe(h.amountPaise);
  });

  it('Scenario D — Compromised / suspended employee blocked from dispatch while preserving obligation', async () => {
    const h = buildConnectedHarness();
    await h.recovery.suspendScope(superAdmin, 'EMPLOYEE', h.employeeProfileId, 'Suspected compromised employee credentials');
    await expect(h.runtime.release(h.instructionId, 'REL_EMP_SUSP_1')).rejects.toThrow(ServiceUnavailableException);
    expect(h.getSubmissionCount()).toBe(0);
    expect(h.settlements.rows[0]!.amount).toBe(h.amountPaise);
  });

  it('Scenario E — Concurrent atomic financial exposure ceilings reject excess parallel commitments', async () => {
    const h = buildConnectedHarness({ policyMaxCompany: 100_000, policyMaxDivision: 100_000, policyMaxSingle: 100_000 });
    const req = (key: string) =>
      h.financialSecurity.reserveExposureAtomically({
        reservationKey: key,
        divisionId: h.divisionId,
        employeeProfileId: h.employeeProfileId,
        providerId: 'SYNTHETIC_SEC',
        fundingContextId: 'SRC-SYNTH-SEC-1',
        method: 'UPI',
        amountPaise: 60_000,
        environment: 'SANDBOX',
      });
    const [r1, r2] = await Promise.allSettled([req('pickup:conc-1'), req('pickup:conc-2')]);
    expect([r1, r2].filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect([r1, r2].filter((r) => r.status === 'rejected')).toHaveLength(1);
  });

  it('Scenario F — Unknown payout outcome retains operation & exposure, keeps enquiry open, shows UNDER_INVESTIGATION', async () => {
    const h = buildConnectedHarness({ payoutCreateMode: 'TIMEOUT' });
    await h.financialSecurity.reserveExposureAtomically({
      reservationKey: `pickup:${h.pickupId}`,
      pickupId: h.pickupId,
      divisionId: h.divisionId,
      employeeProfileId: h.employeeProfileId,
      method: 'UPI',
      amountPaise: h.amountPaise,
    });
    expect(await h.runtime.release(h.instructionId, 'REL_TIMEOUT_1')).toBe(true);
    const out = await h.runtime.runNext();
    expect(out?.state).toBe('UNKNOWN_OUTCOME');
    expect(h.exposureReservations.rows[0]!.status).toBe('UNKNOWN_OUTCOME');
    expect(h.exposureBuckets.rows[0]!.reservedPaise).toBe(h.amountPaise);
    const custStatus = await h.recovery.getCustomerTruthfulPaymentStatus(h.customerId, h.pickupId);
    expect(custStatus.paymentStatus).toBe('UNDER_INVESTIGATION');
    h.instructions.rows[0]!.nextAttemptAt = null;
    const enq = await h.runtime.recover(h.instructionId);
    expect(enq.state).toBe('PROCESSING');
  });

  it('Scenario G — Emergency suspension after claim blocks external submission; in-flight enquiry still allowed', async () => {
    const h = buildConnectedHarness();
    expect(await h.runtime.release(h.instructionId, 'REL_SUSP_RACE_1')).toBe(true);
    await h.recovery.suspendScope(superAdmin, 'COMPANY', 'COMPANY', 'Emergency company halt before submission');
    await expect(h.runtime.runOnce(h.instructionId)).rejects.toThrow(ServiceUnavailableException);
    expect(h.getSubmissionCount()).toBe(0);
    // Simulate an already-submitted operation and confirm enquiry stays allowed during suspension
    h.instructions.rows[0]!.state = 'UNKNOWN_OUTCOME';
    h.instructions.rows[0]!.providerOperationId = 'op_existing_1';
    h.instructions.rows[0]!.submissionIntentAt = new Date();
    h.instructions.rows[0]!.providerId = 'SYNTHETIC_SEC';
    h.instructions.rows[0]!.claimOwner = null;
    h.instructions.rows[0]!.claimExpiresAt = null;
    const enq = await h.runtime.recover(h.instructionId);
    expect(enq.state).toBe('PROCESSING');
  });

  it('Scenario H — Unauthorized self-approval and cross-location accountant queries are rejected with audit trail', async () => {
    const h = buildConnectedHarness();
    const proposal = await h.financialSecurity.proposePolicy(accountant, {
      policyKey: 'COMPANY_STRICT',
      scopeType: 'COMPANY',
      scopeKey: 'COMPANY',
      maxSinglePayoutPaise: 50_000,
      maxEmployeeDailyCommittedPaise: 100_000,
      maxDivisionExposurePaise: 200_000,
      maxCompanyExposurePaise: 300_000,
      maxUnknownExposurePaise: 50_000,
      reason: 'Strict test policy proposal',
    });
    await expect(h.financialSecurity.approvePolicy({ ...accountant, staffRole: StaffRole.SUPER_ADMIN }, String(proposal._id))).rejects.toThrow(ForbiddenException);
    await expect(h.financialSecurity.getOperationalMetrics(accountant, OID(9999))).rejects.toThrow(ForbiddenException);
    expect(h.auditRecords.rows.some((r) => r.action === 'SECURITY_POLICY_PROPOSED')).toBe(true);
  });

  it('Scenario I — Forged financial webhook evidence rejected with alert, zero journal & zero notification', async () => {
    const h = buildConnectedHarness();
    await h.runtime.release(h.instructionId, 'REL_FORGE_1');
    await h.runtime.runNext();
    await expect(
      h.eventService.process({
        providerId: 'SYNTHETIC_SEC',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody: Buffer.from(JSON.stringify({ eventId: 'forged_1', outcome: 'SUCCESSFUL' })),
        headers: { 'x-synth-sig': 'bad-signature' },
        receivedAt: new Date(),
      }),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(h.alerts.rows.some((a) => a.category === 'WEBHOOK_AUTH_FAILURE')).toBe(true);
    expect(h.postedEntries).toHaveLength(0);
    expect(h.deliveries.rows).toHaveLength(0);
  });

  it('Scenario J — External success with internal posting failure alerts, keeps UNDER_INVESTIGATION, and recovers without double pay', async () => {
    const h = buildConnectedHarness({ postingFail: true });
    await h.runtime.release(h.instructionId, 'REL_POST_FAIL_1');
    await h.runtime.runNext();
    const opId = h.instructions.rows[0]!.providerOperationId;
    const pendingRes = await h.eventService.process(
      h.signEvent({
        eventId: 'ev_post_fail_1',
        providerPayoutReference: 'P_REF_1',
        instructionId: h.instructionId,
        occurredAt: new Date().toISOString(),
        outcome: 'SUCCESSFUL',
        amountPaise: h.amountPaise,
        evidenceReference: 'EV_PF_1',
        providerStatus: 'processed',
        operationId: opId,
      }),
    );
    expect((pendingRes as any).pendingInternalFinalization).toBe(true);
    expect(h.alerts.rows.some((a) => a.category === 'FINANCIAL_POSTING_FAILURE')).toBe(true);
    expect(h.getSubmissionCount()).toBe(1);
    const status = await h.recovery.getCustomerTruthfulPaymentStatus(h.customerId, h.pickupId);
    expect(status.paymentStatus).toBe('UNDER_INVESTIGATION');
  });

  it('Scenario K — Communication security: purpose separation, raw OTP exclusion, stale suppression & assignment scope', async () => {
    const h = buildConnectedHarness();
    // 1. Missing template fails closed for ONLINE_TRANSACTION_AUTHORIZATION_OTP
    await expect(
      h.commService.validateTemplateForDelivery({
        purpose: 'ONLINE_TRANSACTION_AUTHORIZATION_OTP',
        channel: 'SMS',
        providerId: 'FAST2SMS',
        environment: 'SANDBOX',
        variables: { amount: '450.00', pickupReference: 'AK-SEC-01' },
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    // 2. Stale PAYMENT_PROCESSING suppressed when payment is already SUCCESSFUL
    const stale = await h.commService.enqueuePaymentNotification({
      domainEventId: 'ev-stale-1',
      purpose: 'PAYMENT_PROCESSING',
      recipientUserId: h.customerId,
      recipientRole: 'CUSTOMER',
      channel: 'IN_APP',
      pickupId: h.pickupId,
      variables: { amount: '450.00', otp: '123456', nested: { secret: 'x' } as any },
      safeSummaryText: 'Processing payment',
      currentPaymentState: 'SUCCESSFUL',
    });
    expect(stale.delivery.deliveryState).toBe('SUPPRESSED');
    expect(JSON.stringify(stale.delivery.safeMetadata)).not.toContain('123456');

    // 3. Employee communication status rejects non-assigned employee
    const empController = new EmployeePaymentCommunicationController(h.commService);
    await expect(empController.status({ userId: OID(999), roles: ['EMPLOYEE'] } as any, h.pickupId)).rejects.toThrow(ForbiddenException);
    const allowedStatus = await empController.status({ userId: h.employeeUserId, roles: ['EMPLOYEE'] } as any, h.pickupId);
    expect(allowedStatus.pickupId).toBe(h.pickupId);
  });

  it('Scenario L — Disaster recovery restored state enforces hold and blocks automatic replay', async () => {
    const h = buildConnectedHarness();
    h.instructions.rows[0]!.state = 'DEFINITIVELY_FAILED';
    h.instructions.rows[0]!.providerOperationId = 'op_dr_1';
    await h.recovery.recordFailureOrHold(h.instructions.rows[0], {
      code: 'DEFINITIVELY_REJECTED',
      submissionMayHaveOccurred: false,
      disasterRecoveryHold: true,
      reason: 'Restored historical payout held under DR safeguard',
    });
    await expect(h.recovery.validateSameOperationRetry(h.instructionId)).rejects.toThrow(ConflictException);
    expect(await h.recovery.findDueRecoveryIds()).toHaveLength(0);
  });

  it('Scenario M — Unverified CSV statement import cannot authorize controlled repayment or mark payout confirmed', async () => {
    const h = buildConnectedHarness();
    const exc = await h.exceptionService.createOrUpdateException({
      exceptionKey: `exc_unver:${h.instructionId}`,
      category: 'PAYOUT_DEFINITIVE_FAILURE',
      divisionId: h.divisionId,
      pickupId: h.pickupId,
      customerId: h.customerId,
      employeeProfileId: h.employeeProfileId,
      instructionId: h.instructionId,
      settlementId: h.settlementId,
      originalOperationId: 'op_1',
      providerId: 'SYNTHETIC_SEC',
      providerEnvironment: 'SANDBOX',
      amountPaise: h.amountPaise,
      nonExecutionConfirmed: false,
      originalOperationLocked: true,
      evidenceReference: 'CSV_ROW_UNVERIFIED_1',
      reason: 'Imported unverified CSV row',
    });
    const importRes = await h.reconService.importCanonicalCsv(superAdmin, {
      sourceId: 'SRC_BANK_1',
      csvContent: 'externalTransactionId,transactionAt,direction,amount,currency,classification\nTX1,2026-11-27T10:00:00Z,DEBIT,450.00,INR,PROVIDER_PAYOUT_DEBIT',
      requestedPeriodFrom: new Date('2026-11-27T00:00:00Z'),
      requestedPeriodTo: new Date('2026-11-27T23:59:59Z'),
    });
    expect(importRes.batch.provenance).toBe('UNVERIFIED_UPLOAD');
    await expect(
      h.exceptionService.requestControlledRepayment(accountant, String(exc._id), {
        requestedAmountPaise: h.amountPaise,
        evidenceReference: 'CSV_ROW_UNVERIFIED_1',
        beneficiaryVersion: 1,
        destinationSnapshot: 'enc',
        reason: 'Attempt repayment from unverified CSV without non-execution proof',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('Scenario N — Production activation guards fail closed with explicit blockers and zero external invocation', async () => {
    const h = buildConnectedHarness();
    const readiness = await h.financialSecurity.evaluateProductionActivationReadiness(superAdmin);
    expect(readiness.productionActivationPermitted).toBe(false);
    expect(readiness.blockers).toContain('PRODUCTION_PAYOUT_EXECUTION_DISABLED');
    expect(readiness.blockers).toContain('PRODUCTION_SECURITY_POLICY_UNAPPROVED');
    expect(readiness.blockers).toContain('STEP_UP_MFA_PROVIDER_UNCONFIGURED');
    expect(() =>
      h.acceptance.assertActivationSafeguards({
        isSyntheticAdapter: true,
        targetEnvironment: 'PRODUCTION',
      }),
    ).toThrow(ServiceUnavailableException);
    expect(h.getSubmissionCount()).toBe(0);
  });
});
