import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { UserStatus } from '../src/modules/identity/schemas/user.schema.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { PayoutStatus, SettlementStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';
import { approvedNamePolicy } from '../src/modules/beneficiaries/beneficiary-verification.js';
import { FundingEvidenceService } from '../src/modules/payment-authorization/funding-evidence.service.js';
import { ProviderPayoutEvidenceVerifier, type ProviderPayoutEvidenceAdapter } from '../src/modules/payment-authorization/payout-evidence-verifier.js';
import { PayoutEventService } from '../src/modules/payment-authorization/payout-event.service.js';
import { PayoutClaimService } from '../src/modules/payment-authorization/payout-claim.service.js';
import { PayoutRuntimeService } from '../src/modules/payment-authorization/payout-runtime.service.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import { PayoutAcceptanceService } from '../src/modules/payment-authorization/payout-acceptance.service.js';
import {
  disabledBeneficiaryVerificationProvider,
  disabledPayoutStatementReconciliationProvider,
  type BeneficiaryVerificationProvider,
  type FundingConnectivityProvider,
  type PayoutProvider,
} from '../src/modules/payment-authorization/payout-execution.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const customerUser: CurrentUserPayload = { userId: OID(14), roles: [UserRole.CUSTOMER] as any };

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 700;

  const wrapDoc = (row: T): T & { save: () => Promise<T> } => {
    const doc = row as any;
    if (!doc._id) doc._id = OID(seq++);
    doc.save = async () => row;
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
          if (!v.$in.includes(row[k])) return false;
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
        if ('$ne' in v) {
          if (row[k] === v.$ne) return false;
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
      limit(n: number) {
        result = result.slice(0, n);
        return chain;
      },
      select() { return chain; },
      session() { return chain; },
      lean() { return chain; },
      async exec() {
        if (single) return result[0] ? wrapDoc(result[0]) : null;
        return result.map(wrapDoc);
      },
      then(resolve: any, reject: any) {
        return chain.exec().then(resolve, reject);
      },
    };
    return chain;
  };

  return {
    rows,
    find(filter: Record<string, any> = {}) { return queryChain(rows.filter((r) => matchFilter(r, filter)), false); },
    findOne(filter: Record<string, any> = {}) { return queryChain(rows.filter((r) => matchFilter(r, filter)), true); },
    findById(id: string) { return queryChain(rows.filter((r) => String(r._id) === String(id)), true); },
    exists(filter: Record<string, any>) {
      const p = Promise.resolve(rows.some((r) => matchFilter(r, filter)) ? { _id: OID(1) } : null);
      return {
        session: () => p,
        exec: () => p,
        then: (onFulfilled: any, onRejected: any) => p.then(onFulfilled, onRejected),
      };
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
    updateOne(filter: Record<string, any>, update: Record<string, any>) {
      const run = async () => {
        const idx = rows.findIndex((r) => matchFilter(r, filter));
        if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
        const target = rows[idx];
        if (update.$set) Object.assign(target, update.$set);
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            (target as any)[k] = Number((target as any)[k] || 0) + Number(v);
          }
        }
        return { matchedCount: 1, modifiedCount: 1 };
      };
      const p = run();
      return {
        exec: () => p,
        then: (onFulfilled: any, onRejected: any) => p.then(onFulfilled, onRejected),
      };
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

const savedEnv: Record<string, string | undefined> = {};
function setTestEnv(vars: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(vars)) {
    if (!(k in savedEnv)) savedEnv[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

afterEach(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('P6.2.7A Connected Application-Service Isolated Acceptance Scenarios', () => {
  it.each(['UPI', 'BANK_TRANSFER'] as const)(
    'executes complete connected %s payout journey from committed instruction to financial finalization & customer status',
    async (method) => {
      const idx = method === 'UPI' ? 1 : 2;
      const divisionId = OID(13);
      const customerId = OID(14);
      const employeeProfileId = OID(15);
      const employeeUserId = OID(16);
      const pickupId = OID(110 + idx);
      const settlementId = OID(120 + idx);
      const beneficiaryId = OID(130 + idx);
      const selectionId = OID(140 + idx);
      const reservationId = OID(150 + idx);
      const authorizationId = OID(160 + idx);
      const instructionId = OID(170 + idx);
      const summaryHash = createHash('sha256').update(`summary-${method}`).digest('hex');
      const amountPaise = 45_000;
      const maskedDestination = method === 'UPI' ? '****@okaxis' : '****9876';
      const destFingerprint = createHash('sha256').update(`dest-${method}`).digest('hex');
      const secret = 'synthetic-hmac-secret-1';

      setTestEnv({
        NODE_ENV: 'test',
        PAYOUT_EXECUTION_ENABLED: 'true',
        PAYOUT_PROVIDER_ID: 'SYNTHETIC_ACCEPTANCE',
        PAYOUT_PROVIDER_ENVIRONMENT: 'SANDBOX',
        PAYOUT_FUNDING_CONNECTIVITY_PROVIDER_ID: 'SYNTHETIC_FUNDING',
        PAYOUT_FUNDING_CONNECTIVITY_ENVIRONMENT: 'SANDBOX',
        PAYOUT_FUNDING_SOURCE_ID: 'SRC-SYNTH-1',
        PAYOUT_CREDENTIAL_REFERENCE: 'CRED-SYNTH-1',
        PAYOUT_MERCHANT_CONTEXT: 'MERCH-SYNTH-1',
        PAYOUT_ACCOUNT_MAPPING_APPROVED: 'true',
        PAYOUT_DISBURSEMENT_ACCOUNT_CODE: 'UPI_CLEARING',
        BENEFICIARY_VERIFICATION_PROVIDER_ID: 'SYNTHETIC_VERIFY',
        BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT: 'SANDBOX',
        BENEFICIARY_NAME_POLICY_VERSION: '1',
        BENEFICIARY_NAME_POLICY_MODE: 'EXACT',
        BENEFICIARY_VERIFICATION_VALIDITY_DAYS: '30',
        PAYOUT_EMERGENCY_SUSPENDED: 'false',
        PAYOUT_RECOVERY_REQUIRED: 'true',
      });

      const instructions = makeStore([
        {
          _id: instructionId,
          idempotencyKey: `idem-${method}-${idx}`,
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
          encryptedDestinationSnapshot: 'enc:v1:synthetic',
          destinationKeyVersion: 1,
          maskedDestination,
          payoutProviderId: 'SYNTHETIC_ACCEPTANCE',
          payoutProviderEnvironment: 'SANDBOX',
          fundingSourceReference: 'SRC-SYNTH-1',
          fundingSourceFingerprint: createHash('sha256').update('SRC-SYNTH-1').digest('hex'),
          state: 'COMMITTED_NOT_DISPATCHABLE',
          dispatchEligible: false,
          attemptCount: 0,
          claimVersion: 0,
        },
      ]);
      const authorizations = makeStore([
        {
          _id: authorizationId,
          status: 'COMMITTED',
          purpose: 'ONLINE_PAYOUT_AUTHORIZATION',
          committedAt: new Date(),
          amountPaise,
          currency: 'INR',
          pickupId,
          reservationId,
          divisionId,
          customerId,
          employeeProfileId,
          method,
          maskedDestination,
          beneficiaryId,
          selectionId,
          beneficiaryVersion: 1,
          summaryHash,
          customerApprovedAt: new Date(),
          verifiedAt: new Date(),
        },
      ]);
      const reservations = makeStore([
        {
          _id: reservationId,
          state: 'COMMITTED',
          committedPaise: amountPaise,
          utilizedPaise: 0,
          summaryHash,
          pickupId,
          divisionId,
          employeeProfileId,
          companyPolicyRevision: 1,
          employeePolicyRevision: 1,
        },
      ]);
      // Pre-confirmation settlement (NOT pre-confirmed!)
      const settlements = makeStore([
        {
          _id: settlementId,
          pickupId,
          type: method === 'UPI' ? SettlementType.UPI : SettlementType.BANK_TRANSFER,
          status: SettlementStatus.COMPLETED,
          payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
          amount: amountPaise,
          settledAt: new Date(),
        },
      ]);
      const pickups = makeStore([
        {
          _id: pickupId,
          customerId,
          status: PickupStatus.COMPLETED,
          assignment: { employeeProfileId },
          confirmation: { summaryHash },
          totals: { totalAmount: amountPaise },
        },
      ]);
      const beneficiaries = makeStore([
        {
          _id: beneficiaryId,
          version: 1,
          customerId,
          method,
          fingerprint: destFingerprint,
          active: true,
          blocked: false,
          approvalStatus: 'APPROVED',
          verificationStatus: 'VERIFIED',
          verificationMethod: method,
          verificationVersion: 1,
          verificationFingerprint: destFingerprint,
          verificationReference: `ver_ref_${method}`,
          verificationSource: 'SYNTHETIC_VERIFY',
          verificationEnvironment: 'SANDBOX',
          verificationNameDecision: 'EXACT_MATCH',
          verificationNamePolicyVersion: approvedNamePolicy().version,
          verifiedAt: new Date(),
          verificationExpiresAt: new Date(Date.now() + 86_400_000),
        },
      ]);
      const selections = makeStore([
        {
          _id: selectionId,
          active: true,
          committedAt: new Date(),
          approvalStatus: 'APPROVED',
          verificationStatus: 'VERIFIED',
          summaryHash,
          amountPaise,
          customerId,
          employeeProfileId,
          divisionId,
          method,
          maskedDestination,
          beneficiaryId,
          beneficiaryVersion: 1,
        },
      ]);
      const policies = makeStore([
        { _id: OID(190), key: 'COMPANY', active: true, suspended: false, revision: 1 },
        { _id: OID(191), key: `EMPLOYEE:${employeeProfileId}`, active: true, suspended: false, revision: 1 },
      ]);
      const employees = makeStore([
        {
          _id: employeeProfileId,
          userId: employeeUserId,
          status: EmployeeStatus.APPROVED,
          operationalGateVersion: 1,
          paymentIdentityFingerprints: ['different-emp-fingerprint'],
        },
      ]);
      const users = makeStore([
        { _id: customerId, status: UserStatus.ACTIVE },
        { _id: employeeUserId, status: UserStatus.ACTIVE },
      ]);

      const fundingPolicies = makeStore([
        {
          _id: OID(195),
          policyVersion: 1,
          status: 'APPROVED',
          suspended: false,
          fundingConnectivityProviderId: 'SYNTHETIC_FUNDING',
          payoutProviderId: 'SYNTHETIC_ACCEPTANCE',
          providerEnvironment: 'SANDBOX',
          fundingSourceId: 'SRC-SYNTH-1',
          merchantContext: 'MERCH-SYNTH-1',
          currency: 'INR',
          minimumBalanceReservePaise: 10_000,
          maxEvidenceAgeMs: 600_000,
          capabilityMode: 'READ_ONLY_BALANCE',
          supportsExternalReservation: false,
        },
      ]);
      const fundingEvidenceStore = makeStore<any>([]);
      const inbox = makeStore<any>([]);
      const providerEvents = makeStore<any>([]);
      const runtimeEvents = makeStore<any>([]);
      const recoveryRecords = makeStore<any>([]);
      const recoveryEvents = makeStore<any>([]);
      const retryPolicies = makeStore<any>([]);
      const suspensions = makeStore<any>([]);
      const postedJournals: Array<any> = [];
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
      const posting = {
        accountId: vi.fn(async (code: string) => `acct:${code}`),
        post: vi.fn(async (entry: any) => {
          if (postedJournals.some((j) => j.idempotencyKey === entry.idempotencyKey)) {
            return { duplicate: true };
          }
          postedJournals.push(entry);
          return { duplicate: false };
        }),
      } as any;

      const verificationProvider: BeneficiaryVerificationProvider = {
        ...disabledBeneficiaryVerificationProvider,
        id: 'SYNTHETIC_VERIFY',
        environment: 'SANDBOX',
        configurationReady: true,
        verificationCapabilities: {
          upiVerification: true,
          bankAccountVerification: true,
          recipientNameEvidence: true,
          beneficiaryRegistration: false,
        },
      };

      const fundingConnectivity: FundingConnectivityProvider = {
        id: 'SYNTHETIC_FUNDING',
        environment: 'SANDBOX',
        configurationReady: true,
        sourceId: 'SRC-SYNTH-1',
        compatiblePayoutProviderIds: ['SYNTHETIC_ACCEPTANCE'],
        balanceEnquiry: {
          supported: true,
          execute: async () => 500_000,
        },
      };

      const payoutCreationExecute = vi.fn(async (sub: any) => ({
        providerId: 'SYNTHETIC_ACCEPTANCE',
        environment: 'SANDBOX' as const,
        providerPayoutReference: `pout_synth_${idx}`,
        operationId: sub.idempotencyKey,
        outcome: 'ACCEPTED' as const,
        amountPaise: sub.amountPaise,
        currency: 'INR' as const,
        observedAt: new Date(),
      }));

      const payoutProvider: PayoutProvider = {
        id: 'SYNTHETIC_ACCEPTANCE',
        environment: 'SANDBOX',
        configurationReady: true,
        idempotentSubmission: true,
        requiresBeneficiaryRegistration: false,
        capabilities: {
          upiPayouts: true,
          bankPayouts: true,
          beneficiaryRegistration: false,
          idempotency: true,
          statusEnquiry: true,
          authenticatedWebhooks: true,
          reversalHandling: true,
          partialReversals: false,
          statementReconciliation: false,
          providerManagedFunding: false,
        },
        payoutCreation: { supported: true, execute: payoutCreationExecute },
        statusEnquiry: { supported: true, execute: vi.fn() },
        fundingBalance: { supported: false, execute: vi.fn() },
        errorNormalization: { supported: false, execute: vi.fn() },
      };

      const syntheticAdapter: ProviderPayoutEvidenceAdapter = {
        providerId: 'SYNTHETIC_ACCEPTANCE',
        environment: 'SANDBOX',
        capabilities: {
          authenticatedWebhooks: true,
          authenticatedStatusEnquiry: true,
          authenticatedSubmissionResponse: false,
        },
        security: {
          webhookAuthentication: 'DOCUMENTED_CRYPTO',
          replayProtection: true,
          merchantContextValidation: true,
          providerApiAuthentication: true,
        },
        verifyAndNormalize(envelope) {
          const sig = String(envelope.headers['x-synth-sig'] || '');
          const expected = createHmac('sha256', secret).update(envelope.rawBody).digest('hex');
          if (sig !== expected) throw new ServiceUnavailableException('Invalid synthetic signature');
          const parsed = JSON.parse(envelope.rawBody.toString('utf8'));
          return {
            eventId: parsed.eventId,
            providerId: 'SYNTHETIC_ACCEPTANCE',
            providerPayoutReference: parsed.providerPayoutReference,
            instructionId: parsed.instructionId,
            occurredAt: new Date(parsed.occurredAt),
            outcome: parsed.outcome,
            amountPaise: parsed.amountPaise,
            currency: 'INR',
            evidenceReference: parsed.evidenceReference,
            providerEnvironment: 'SANDBOX',
            fundingContextId: 'SRC-SYNTH-1',
            evidenceFingerprint: createHash('sha256').update(envelope.rawBody).digest('hex'),
            source: envelope.source,
            providerStatus: parsed.providerStatus,
            paymentMethod: method,
            operationId: parsed.operationId,
            authenticationMethod: 'SYNTHETIC_HMAC_SHA256',
          };
        },
      };

      const recoveryService = new PayoutRecoveryService(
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

      const acceptanceService = new PayoutAcceptanceService(
        payoutProvider,
        verificationProvider,
        fundingConnectivity,
        disabledPayoutStatementReconciliationProvider,
        recoveryService,
      );

      const verifier = new ProviderPayoutEvidenceVerifier([syntheticAdapter]);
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
        verifier,
        recoveryService,
      );

      const fundingEvidenceService = new FundingEvidenceService(
        fundingPolicies as any,
        fundingEvidenceStore as any,
        reservations as any,
      );

      const claimService = new PayoutClaimService(instructions as any);
      const runtimeService = new PayoutRuntimeService(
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
        runtimeEvents as any,
        transactions,
        claimService,
        eventService,
        posting,
        payoutProvider,
        { check: async () => ({ safe: true, evidenceReference: 'emp_safety_ok' }) },
        undefined,
        verificationProvider,
        fundingConnectivity,
        fundingEvidenceService,
        recoveryService,
        acceptanceService,
      );

      const settlementsService = new SettlementsService(
        settlements as any,
        makeStore([]) as any,
        makeStore([]) as any,
        pickups as any,
        makeStore([]) as any,
        makeStore([]) as any,
        users as any,
        {} as any,
        {} as any,
        transactions,
        {} as any,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        makeStore([]) as any,
        undefined,
        undefined,
        undefined,
        undefined,
        recoveryService,
      );

      // Step 1: Run automatic worker path (COMMITTED_NOT_DISPATCHABLE -> DISPATCH_ELIGIBLE -> SUBMITTED -> PROVIDER_ACCEPTED)
      const dispatched = await runtimeService.runNext();
      expect(dispatched).not.toBeNull();
      expect(dispatched!.state).toBe('PROVIDER_ACCEPTED');
      expect(payoutCreationExecute).toHaveBeenCalledTimes(1);
      expect(instructions.rows[0]!.providerOperationId).toBeTruthy();

      // Before confirmation, customer status MUST NOT be SUCCESSFUL
      const pendingStatus = await settlementsService.getPickupPaymentStatus(pickupId, customerUser, UserRole.CUSTOMER);
      expect((pendingStatus as any).truthfulPaymentStatus).toBe('PENDING');

      // Step 2: Authenticated webhook confirmation arrives -> financial finalization
      const rawBody = Buffer.from(
        JSON.stringify({
          eventId: `ev_${method}_${idx}`,
          providerPayoutReference: `pout_synth_${idx}`,
          instructionId,
          occurredAt: new Date().toISOString(),
          outcome: 'SUCCESSFUL',
          amountPaise,
          evidenceReference: `UTR_SYNTH_${method}_${idx}`,
          providerStatus: 'processed',
          operationId: instructions.rows[0]!.providerOperationId,
        }),
      );
      const sig = createHmac('sha256', secret).update(rawBody).digest('hex');

      const processed = await eventService.process({
        providerId: 'SYNTHETIC_ACCEPTANCE',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody,
        headers: { 'x-synth-sig': sig },
        receivedAt: new Date(),
      });
      expect(processed.state).toBe('SUCCESSFUL');
      expect(processed.duplicate).toBe(false);

      // Duplicate webhook must NOT post a second journal
      const dupProcessed = await eventService.process({
        providerId: 'SYNTHETIC_ACCEPTANCE',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody,
        headers: { 'x-synth-sig': sig },
        receivedAt: new Date(),
      });
      expect(dupProcessed.duplicate).toBe(true);
      expect(postedJournals).toHaveLength(1);
      expect(reservations.rows[0]!.state).toBe('UTILIZED');
      expect(settlements.rows[0]!.payoutStatus).toBe(PayoutStatus.CONFIRMED);
      expect(employees.rows[0]!.operationalGateVersion).toBe(2);
      expect(outboxEvents.some((e) => e.type === 'payment.payout.confirmed')).toBe(true);

      // Customer truthful payment status is now SUCCESSFUL
      const confirmedStatus = await settlementsService.getPickupPaymentStatus(pickupId, customerUser, UserRole.CUSTOMER);
      expect((confirmedStatus as any).truthfulPaymentStatus).toBe('SUCCESSFUL');
      expect((confirmedStatus as any).maskedDestination).toBe(maskedDestination);

      const report = acceptanceService.buildSanitizedReportEntry({
        scenarioId: `CONNECTED-${method}-01`,
        acceptanceLevel: 'LEVEL_2_ISOLATED',
        providerId: 'SYNTHETIC_ACCEPTANCE',
        environment: 'SANDBOX',
        capabilityTested: method === 'UPI' ? 'upiPayouts' : 'bankPayouts',
        fixtureIdentity: `connected-fixture-${method.toLowerCase()}`,
        expectedOutcome: 'SUCCESSFUL',
        observedOutcome: processed.state,
        status: 'PASSED',
        operationReference: instructions.rows[0]!.providerOperationId,
        evidenceFingerprint: createHash('sha256').update(rawBody).digest('hex'),
        financialInvariantVerified: true,
        remainingDependency: 'LEVEL_3_MONGODB_REPLICA_SET & LEVEL_4_EXTERNAL_SANDBOX',
      });
      expect(report.status).toBe('PASSED');
    },
  );

  it('enforces Section 14 negative replacement & DR evidence correlation checks', async () => {
    const inbox = makeStore<any>([
      {
        _id: OID(901),
        instructionId: OID(900),
        providerId: 'SYNTHETIC_ACCEPTANCE',
        environment: 'SANDBOX',
        evidenceReference: 'FAIL_EV_900',
        outcome: 'DEFINITIVELY_FAILED',
        amountPaise: 20_000,
        currency: 'INR',
        operationId: 'op-900',
        authenticationResult: 'AUTHENTICATED',
        processingStatus: 'PROCESSED',
      },
      {
        _id: OID(902),
        instructionId: OID(900),
        providerId: 'SYNTHETIC_ACCEPTANCE',
        environment: 'SANDBOX',
        evidenceReference: 'SUCC_EV_900',
        outcome: 'SUCCESSFUL',
        amountPaise: 20_000,
        currency: 'INR',
        operationId: 'op-900',
        authenticationResult: 'AUTHENTICATED',
        processingStatus: 'PROCESSED',
      },
    ]);
    const records = makeStore<any>([
      {
        _id: OID(910),
        instructionId: OID(900),
        pickupId: OID(911),
        settlementId: OID(912),
        divisionId: OID(13),
        customerId: OID(14),
        employeeProfileId: OID(15),
        providerId: 'SYNTHETIC_ACCEPTANCE',
        providerEnvironment: 'SANDBOX',
        fundingSourceReference: 'SRC-1',
        originalOperationId: 'op-900',
        method: 'UPI',
        amountPaise: 20_000,
        currency: 'INR',
        failureCategory: 'DEFINITIVE_REJECTION',
        submissionMayHaveOccurred: false,
        recoveryState: 'REPLACEMENT_REVIEW_REQUIRED',
        disasterRecoveryHold: true,
      },
    ]);
    const recovery = new PayoutRecoveryService(
      makeStore([]) as any,
      records as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      { runInTransaction: async <T>(fn: (s: any) => Promise<T>) => fn({}) } as any,
      undefined,
      inbox as any,
    );

    // Conflicting SUCCESSFUL evidence blocks replacement even if DEFINITIVELY_FAILED exists
    await expect(
      recovery.requestControlledReplacement(superAdmin, OID(910), 'FAIL_EV_900', 'Attempt replacement despite success conflict'),
    ).rejects.toThrow(ConflictException);
  });
});
