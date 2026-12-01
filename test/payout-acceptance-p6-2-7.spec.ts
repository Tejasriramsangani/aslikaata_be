import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { PayoutAcceptanceService } from '../src/modules/payment-authorization/payout-acceptance.service.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import {
  disabledBeneficiaryVerificationProvider,
  disabledFundingConnectivityProvider,
  disabledPayoutProvider,
  disabledPayoutStatementReconciliationProvider,
  type PayoutProvider,
} from '../src/modules/payment-authorization/payout-execution.js';
import { RazorpayXPayoutEvidenceAdapter } from '../src/modules/payment-authorization/razorpayx-evidence.adapter.js';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';
import { PayoutStatus, SettlementStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const dispatcher: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.DISPATCHER };
const customerUser: CurrentUserPayload = { userId: OID(14), roles: [UserRole.CUSTOMER] as any };

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 500;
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
      sort() { return chain; },
      limit(n: number) { result = result.slice(0, n); return chain; },
      select() { return chain; },
      session() { return chain; },
      lean() { return chain; },
      async exec() {
        if (single) return result[0] ? wrapDoc(result[0]) : null;
        return result.map(wrapDoc);
      },
    };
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

function createAcceptanceHarness() {
  const retryPolicies = makeStore<any>([]);
  const records = makeStore<any>([]);
  const suspensions = makeStore<any>([]);
  const recoveryEvents = makeStore<any>([]);
  const instructions = makeStore<any>([]);
  const settlements = makeStore<any>([]);
  const inbox = makeStore<any>([]);
  const transactions = {
    runInTransaction: async <T>(fn: (session: any) => Promise<T>): Promise<T> => fn({}),
  } as any;
  const outbox = { createEvent: vi.fn(async () => ({ _id: OID(999) })) } as any;

  const recovery = new PayoutRecoveryService(
    retryPolicies as any,
    records as any,
    suspensions as any,
    recoveryEvents as any,
    instructions as any,
    settlements as any,
    transactions,
    outbox,
    inbox as any,
  );

  const syntheticPayoutProvider: PayoutProvider = {
    ...disabledPayoutProvider,
    id: 'SYNTHETIC_ACCEPTANCE',
    environment: 'SANDBOX',
    configurationReady: true,
    idempotentSubmission: true,
    capabilities: {
      upiPayouts: true,
      bankPayouts: true,
      statusEnquiry: true,
      beneficiaryRegistration: false,
      fundingBalance: true,
      errorNormalization: true,
      idempotency: true,
      partialReversals: false,
    },
  };

  const acceptance = new PayoutAcceptanceService(
    syntheticPayoutProvider,
    disabledBeneficiaryVerificationProvider,
    disabledFundingConnectivityProvider,
    disabledPayoutStatementReconciliationProvider,
    recovery,
  );

  return {
    records,
    instructions,
    settlements,
    inbox,
    transactions,
    recovery,
    acceptance,
    syntheticPayoutProvider,
  };
}

describe('P6.2.7 Provider Acceptance Infrastructure, Sandbox Readiness & Payment Engine Validation', () => {
  it('verifies bounded P6.2.6A entry safety: replacement requires inbox evidence and DR hold clearance requires reconciliation evidence', async () => {
    const h = createAcceptanceHarness();

    // Missing inbox blocks replacement authorization
    const recoveryWithoutInbox = new PayoutRecoveryService(
      makeStore([]) as any,
      h.records as any,
      makeStore([]) as any,
      makeStore([]) as any,
      h.instructions as any,
      h.settlements as any,
      h.transactions,
    );
    const rec = await h.records.create({
      _id: OID(701),
      instructionId: OID(700),
      pickupId: OID(711),
      settlementId: OID(721),
      divisionId: OID(13),
      customerId: OID(14),
      employeeProfileId: OID(15),
      providerId: 'SYNTHETIC_ACCEPTANCE',
      providerEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      originalOperationId: 'op-700',
      method: 'UPI',
      amountPaise: 25_000,
      currency: 'INR',
      failureCategory: 'WORKER_CRASH_OR_STALE_CLAIM',
      submissionMayHaveOccurred: true,
      recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
      disasterRecoveryHold: true,
    });

    const recDefinitive = await h.records.create({
      _id: OID(702),
      instructionId: OID(703),
      pickupId: OID(712),
      settlementId: OID(722),
      divisionId: OID(13),
      customerId: OID(14),
      employeeProfileId: OID(15),
      providerId: 'SYNTHETIC_ACCEPTANCE',
      providerEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      originalOperationId: 'op-703',
      method: 'UPI',
      amountPaise: 25_000,
      currency: 'INR',
      failureCategory: 'DEFINITIVE_REJECTION',
      submissionMayHaveOccurred: false,
      recoveryState: 'REPLACEMENT_REVIEW_REQUIRED',
      disasterRecoveryHold: false,
    });

    await expect(
      recoveryWithoutInbox.requestControlledReplacement(superAdmin, String(recDefinitive._id), 'EV-1', 'Reason over ten chars'),
    ).rejects.toThrow(ServiceUnavailableException);

    // DR hold clearance rejects reason-only without authenticated reconciliation evidence
    await expect(
      h.recovery.clearDisasterRecoveryHold(superAdmin, String(rec._id), 'Admin says it is safe to replay'),
    ).rejects.toThrow(ConflictException);

    // Arbitrary reference not in inbox is rejected
    await expect(
      h.recovery.clearDisasterRecoveryHold(
        superAdmin,
        String(rec._id),
        'Admin says it is safe to replay',
        'NON_EXISTENT_EV_REF',
      ),
    ).rejects.toThrow(ConflictException);

    // Seed authenticated reconciliation evidence -> DR hold clearance succeeds
    await h.inbox.create({
      _id: OID(750),
      instructionId: OID(700),
      providerId: 'SYNTHETIC_ACCEPTANCE',
      environment: 'SANDBOX',
      evidenceReference: 'AUTH_RECON_700',
      outcome: 'DEFINITIVELY_FAILED',
      authenticationResult: 'AUTHENTICATED',
    });

    const cleared = await h.recovery.clearDisasterRecoveryHold(
      superAdmin,
      String(rec._id),
      'Verified definitive non-execution via authenticated status enquiry',
      'AUTH_RECON_700',
    );
    expect(cleared.disasterRecoveryHold).toBe(false);
    expect(cleared.lastEvidenceId).toBe(OID(750));
  });

  it('produces provider capability matrix separating source/isolated readiness from merchant entitlement and external acceptance', () => {
    const h = createAcceptanceHarness();

    expect(() => h.acceptance.inspectCapabilityMatrix(dispatcher)).toThrow(ForbiddenException);

    const matrix = h.acceptance.inspectCapabilityMatrix(superAdmin, {
      PAYOUT_PROVIDER_ID: 'SYNTHETIC_ACCEPTANCE',
      PAYOUT_PROVIDER_ENVIRONMENT: 'SANDBOX',
      PAYOUT_FUNDING_SOURCE_ID: 'SRC-SYNTH-1',
      PAYOUT_CREDENTIAL_REFERENCE: 'CRED-SYNTH-1',
      PAYOUT_MERCHANT_CONTEXT: 'MERCH-TEST',
      PAYOUT_ACCOUNT_MAPPING_APPROVED: 'true',
      PAYOUT_DISBURSEMENT_ACCOUNT_CODE: 'UPI_CLEARING',
    } as any);

    expect(matrix.productionExecutionDisabled).toBe(true);
    expect(matrix.providerIdentity).toBe('SYNTHETIC_ACCEPTANCE');
    expect(matrix.capabilities.upiPayouts.sourceImplemented).toBe(true);
    expect(matrix.capabilities.upiPayouts.merchantEntitled).toBe(false);
    expect(matrix.capabilities.upiPayouts.externallyAccepted).toBe(false);
    expect(matrix.capabilities.partialReversals.unsupported).toBe(true);
  });

  it('returns scrap-trading commercial banking readiness checklist without claiming approval', () => {
    const h = createAcceptanceHarness();
    const checklist = h.acceptance.getCommercialBankingReadinessChecklist(superAdmin);

    expect(checklist.commercialProviderSelected).toBe(false);
    expect(checklist.productionExecutionDisabled).toBe(true);
    expect(checklist.businessModel).toContain('scrap');
    expect(checklist.items.every((item) => item.status === 'PENDING_EXTERNAL_BANK_ONBOARDING')).toBe(true);
  });

  it('enforces configuration and activation fail-closed safeguards', () => {
    const h = createAcceptanceHarness();

    // Production NODE_ENV always blocked
    expect(() =>
      h.acceptance.assertActivationSafeguards({
        env: { NODE_ENV: 'production' } as any,
      }),
    ).toThrow(ServiceUnavailableException);

    // Synthetic adapter cannot target production
    expect(() =>
      h.acceptance.assertActivationSafeguards({
        env: { NODE_ENV: 'test' } as any,
        isSyntheticAdapter: true,
        targetEnvironment: 'PRODUCTION',
      }),
    ).toThrow(ServiceUnavailableException);

    // Sandbox evidence cannot confirm production payments
    expect(() =>
      h.acceptance.assertActivationSafeguards({
        env: { NODE_ENV: 'test' } as any,
        evidenceEnvironment: 'SANDBOX',
        targetEnvironment: 'PRODUCTION',
      }),
    ).toThrow(ServiceUnavailableException);

    // Missing financial account mapping fails closed
    expect(() =>
      h.acceptance.assertActivationSafeguards({
        env: { NODE_ENV: 'test', PAYOUT_FUNDING_SOURCE_ID: 'SRC-1' } as any,
        method: 'UPI',
      }),
    ).toThrow(ServiceUnavailableException);

    // Complete isolated sandbox configuration passes
    expect(() =>
      h.acceptance.assertActivationSafeguards({
        env: {
          NODE_ENV: 'test',
          PAYOUT_ACCOUNT_MAPPING_APPROVED: 'true',
          PAYOUT_FUNDING_SOURCE_ID: 'SRC-1',
        } as any,
        method: 'BANK_TRANSFER',
      }),
    ).not.toThrow();
  });

  it('validates isolated UPI & BANK_TRANSFER acceptance and emits sanitized evidence reports without secrets', async () => {
    const h = createAcceptanceHarness();

    for (const method of ['UPI', 'BANK_TRANSFER'] as const) {
      const idx = method === 'UPI' ? 1 : 2;
      const pickupId = OID(810 + idx);
      const settlementId = OID(820 + idx);
      const instructionId = OID(800 + idx);

      const pickupStore = makeStore([
        { _id: pickupId, customerId: OID(14), status: PickupStatus.COMPLETED, totals: { totalAmount: 45_000 } },
      ]);
      const settlementDoc = {
        _id: settlementId,
        pickupId,
        type: method === 'UPI' ? SettlementType.UPI : SettlementType.BANK_TRANSFER,
        status: SettlementStatus.COMPLETED,
        payoutStatus: PayoutStatus.CONFIRMED,
        payoutConfirmedAt: new Date(),
        upiReference: `UTR_SYNTH_${idx}`,
        amount: 45_000,
        settledAt: new Date(),
      };
      const settlementStore = makeStore([settlementDoc]);
      await h.settlements.create(settlementDoc);
      await h.instructions.create({
        _id: instructionId,
        pickupId,
        settlementId,
        divisionId: OID(13),
        customerId: OID(14),
        employeeProfileId: OID(15),
        providerId: 'SYNTHETIC_ACCEPTANCE',
        payoutProviderId: 'SYNTHETIC_ACCEPTANCE',
        payoutProviderEnvironment: 'SANDBOX',
        fundingSourceReference: 'SRC-SYNTH-1',
        originalOperationId: `op_synth_${idx}_999`,
        method,
        maskedDestination: method === 'UPI' ? '****@upi' : '****4321',
        amountPaise: 45_000,
        currency: 'INR',
        state: 'SUCCESSFUL',
        confirmedAt: new Date(),
      });

      const settlementsService = new SettlementsService(
        settlementStore as any,
        makeStore([]) as any,
        makeStore([]) as any,
        pickupStore as any,
        makeStore([]) as any,
        makeStore([]) as any,
        makeStore([]) as any,
        {} as any,
        {} as any,
        h.transactions,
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
        h.recovery,
      );

      const customerStatus = await settlementsService.getPickupPaymentStatus(pickupId, customerUser, UserRole.CUSTOMER);
      expect((customerStatus as any).truthfulPaymentStatus).toBe('SUCCESSFUL');
      expect((customerStatus as any).maskedDestination).toBe(method === 'UPI' ? '****@upi' : '****4321');

      const fingerprint = createHash('sha256').update(`synth-${method}`).digest('hex');
      const report = h.acceptance.buildSanitizedReportEntry({
        scenarioId: `ACCEPT-${method}-01`,
        acceptanceLevel: 'LEVEL_2_ISOLATED',
        providerId: 'SYNTHETIC_ACCEPTANCE',
        environment: 'SANDBOX',
        capabilityTested: method === 'UPI' ? 'upiPayouts' : 'bankPayouts',
        fixtureIdentity: `fixture-${method.toLowerCase()}`,
        expectedOutcome: 'SUCCESSFUL',
        observedOutcome: (customerStatus as any).truthfulPaymentStatus,
        status: 'PASSED',
        operationReference: `op_synth_secret_${idx}_999`,
        evidenceFingerprint: fingerprint,
        financialInvariantVerified: true,
        remainingDependency: 'LEVEL_3_MONGODB_REPLICA_SET & LEVEL_4_EXTERNAL_SANDBOX',
      });

      expect(report.acceptanceLevel).toBe('LEVEL_2_ISOLATED');
      expect(report.maskedOperationReference).toBe('op_****999');
      expect(JSON.stringify(report)).not.toContain('secret');
    }

    // Negative evidence check: invalid webhook signature fails closed
    const adapter = new RazorpayXPayoutEvidenceAdapter({
      environment: 'SANDBOX',
      webhookSecrets: ['test-secret'],
      fundingContextId: 'ACC-1',
    });
    const rawBody = Buffer.from(JSON.stringify({ event: 'payout.processed' }));
    const badSig = createHmac('sha256', 'wrong-secret').update(rawBody).digest('hex');
    await expect(
      adapter.verifyAndNormalize({
        providerId: 'RAZORPAYX',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody,
        headers: { 'x-razorpay-signature': badSig, 'x-razorpay-event-id': 'ev_bad' },
        receivedAt: new Date(),
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
