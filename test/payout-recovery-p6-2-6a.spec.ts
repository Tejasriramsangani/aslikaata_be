import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import { PayoutRuntimeService } from '../src/modules/payment-authorization/payout-runtime.service.js';
import { RazorpayXPayoutEvidenceAdapter } from '../src/modules/payment-authorization/razorpayx-evidence.adapter.js';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';
import { PayoutStatus, SettlementStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const superAdmin2: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = {
  userId: OID(3),
  roles: ['ADMIN'] as any,
  staffRole: StaffRole.ACCOUNTANT,
};
const customerUser: CurrentUserPayload = { userId: OID(14), roles: [UserRole.CUSTOMER] as any };

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 200;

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
      select() {
        return chain;
      },
      session() {
        return chain;
      },
      lean() {
        return chain;
      },
      async exec() {
        if (single) return result[0] ? wrapDoc(result[0]) : null;
        return result.map(wrapDoc);
      },
    };
    return chain;
  };

  return {
    rows,
    find(filter: Record<string, any> = {}) {
      return queryChain(rows.filter((r) => matchFilter(r, filter)), false);
    },
    findOne(filter: Record<string, any> = {}) {
      return queryChain(rows.filter((r) => matchFilter(r, filter)), true);
    },
    findById(id: string) {
      return queryChain(rows.filter((r) => String(r._id) === String(id)), true);
    },
    async create(docs: T | T[]) {
      const arr = Array.isArray(docs) ? docs : [docs];
      const created = arr.map((d) => {
        const item = wrapDoc({
          ...d,
          _id: d._id || OID(seq++),
          createdAt: d.createdAt || new Date(),
          updatedAt: d.updatedAt || new Date(),
        });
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
      target.updatedAt = new Date();
      return queryChain([target], true);
    },
  };
}

function createRecoveryHarness() {
  const retryPolicies = makeStore<any>([]);
  const records = makeStore<any>([]);
  const suspensions = makeStore<any>([]);
  const recoveryEvents = makeStore<any>([]);
  const instructions = makeStore<any>([]);
  const settlements = makeStore<any>([]);
  const inbox = makeStore<any>([]);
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

  const recoveryService = new PayoutRecoveryService(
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

  return {
    retryPolicies,
    records,
    suspensions,
    recoveryEvents,
    instructions,
    settlements,
    inbox,
    outboxEvents,
    transactions,
    outbox,
    recoveryService,
  };
}

describe('P6.2.6A Corrective Implementation — Recovery Execution, Reversals & Safeguards', () => {
  it('discovers due records, excludes future/DR records, and keeps automatic recovery worker disabled by default', async () => {
    const h = createRecoveryHarness();
    const now = new Date('2026-11-27T12:00:00.000Z');
    await h.records.create([
      {
        _id: OID(301),
        instructionId: OID(101),
        pickupId: OID(111),
        settlementId: OID(121),
        divisionId: OID(13),
        customerId: OID(14),
        employeeProfileId: OID(15),
        providerId: 'mock-provider',
        providerEnvironment: 'SANDBOX',
        fundingSourceReference: 'SRC-1',
        originalOperationId: 'op-due',
        method: 'UPI',
        amountPaise: 10_000,
        currency: 'INR',
        failureCategory: 'TIMEOUT_OR_LOST_RESPONSE',
        submissionMayHaveOccurred: true,
        recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
        nextRetryAt: new Date(now.getTime() - 5_000),
        disasterRecoveryHold: false,
      },
      {
        _id: OID(302),
        instructionId: OID(102),
        pickupId: OID(112),
        settlementId: OID(122),
        divisionId: OID(13),
        customerId: OID(14),
        employeeProfileId: OID(15),
        providerId: 'mock-provider',
        providerEnvironment: 'SANDBOX',
        fundingSourceReference: 'SRC-1',
        originalOperationId: 'op-future',
        method: 'UPI',
        amountPaise: 10_000,
        currency: 'INR',
        failureCategory: 'TIMEOUT_OR_LOST_RESPONSE',
        submissionMayHaveOccurred: true,
        recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
        nextRetryAt: new Date(now.getTime() + 60_000),
        disasterRecoveryHold: false,
      },
      {
        _id: OID(303),
        instructionId: OID(103),
        pickupId: OID(113),
        settlementId: OID(123),
        divisionId: OID(13),
        customerId: OID(14),
        employeeProfileId: OID(15),
        providerId: 'mock-provider',
        providerEnvironment: 'SANDBOX',
        fundingSourceReference: 'SRC-1',
        originalOperationId: 'op-dr',
        method: 'UPI',
        amountPaise: 10_000,
        currency: 'INR',
        failureCategory: 'WORKER_CRASH_OR_STALE_CLAIM',
        submissionMayHaveOccurred: true,
        recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
        nextRetryAt: new Date(now.getTime() - 5_000),
        disasterRecoveryHold: true,
      },
    ]);

    const due = await h.recoveryService.findDueRecoveryIds(now, 10);
    expect(due).toEqual([OID(301)]);

    const runtime = new PayoutRuntimeService(
      h.instructions as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      h.settlements as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      h.transactions,
      {} as any,
      {} as any,
      {} as any,
      { capabilities: { upiPayouts: false, bankPayouts: false, statusEnquiry: false, beneficiaryRegistration: false, fundingBalance: false, errorNormalization: false }, configurationReady: false } as any,
      { check: async () => ({ safe: false }) } as any,
      undefined,
      undefined,
      undefined,
      undefined,
      h.recoveryService,
    );

    // Disabled by default returns []
    const prevFlag = process.env.PAYOUT_RECOVERY_WORKER_ENABLED;
    delete process.env.PAYOUT_RECOVERY_WORKER_ENABLED;
    await expect(runtime.runRecoveryBatch(now)).resolves.toEqual([]);
    if (prevFlag !== undefined) process.env.PAYOUT_RECOVERY_WORKER_ENABLED = prevFlag;
  });

  it('executes internal-only retry via PayoutEventService without ever invoking external provider payoutCreation', async () => {
    const h = createRecoveryHarness();
    const rec = await h.records.create({
      _id: OID(401),
      instructionId: OID(400),
      pickupId: OID(411),
      settlementId: OID(421),
      divisionId: OID(13),
      customerId: OID(14),
      employeeProfileId: OID(15),
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      originalOperationId: 'op-internal',
      method: 'UPI',
      amountPaise: 15_000,
      currency: 'INR',
      failureCategory: 'INTERNAL_POSTING_FAILURE',
      submissionMayHaveOccurred: true,
      recoveryState: 'ELIGIBLE_FOR_INTERNAL_RETRY',
      lastEvidenceId: OID(450),
      nextRetryAt: new Date(Date.now() - 1_000),
      disasterRecoveryHold: false,
    });

    const payoutCreationExecute = vi.fn();
    const retryPendingEvidence = vi.fn(async () => ({ instructionId: OID(400), state: 'SUCCESSFUL', duplicate: false }));

    const runtime = new PayoutRuntimeService(
      h.instructions as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      h.settlements as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      h.transactions,
      {} as any,
      { retryPendingEvidence } as any,
      {} as any,
      {
        id: 'mock-provider',
        environment: 'SANDBOX',
        configurationReady: true,
        capabilities: {
          upiPayouts: true,
          bankPayouts: true,
          statusEnquiry: true,
          beneficiaryRegistration: false,
          fundingBalance: false,
          errorNormalization: false,
        },
        payoutCreation: { supported: true, execute: payoutCreationExecute },
        statusEnquiry: { supported: true, execute: vi.fn() },
        fundingBalance: { supported: false, execute: vi.fn() },
        errorNormalization: { supported: false, execute: vi.fn() },
      } as any,
      { check: async () => ({ safe: true, evidenceReference: 'safe' }) } as any,
      undefined,
      undefined,
      undefined,
      undefined,
      h.recoveryService,
    );

    const results = await runtime.runRecoveryBatch(new Date(), { forceEnableInTest: true });
    expect(results).toHaveLength(1);
    expect(results[0]!.action).toBe('ELIGIBLE_FOR_INTERNAL_RETRY');
    expect(results[0]!.resultingState).toBe('RESOLVED_SUCCESSFUL');
    expect(retryPendingEvidence).toHaveBeenCalledWith(OID(450));
    expect(payoutCreationExecute).not.toHaveBeenCalled();
    expect(rec.recoveryState).toBe('RESOLVED_SUCCESSFUL');
  });

  it('honors Retry-After exceeding maxBackoffMs and enforces maker-checker & policy revocation', async () => {
    const h = createRecoveryHarness();
    const next = h.recoveryService.computeNextRetryAt(
      1,
      { baseBackoffMs: 2_000, maxBackoffMs: 30_000, jitterRatio: 0 },
      120_000,
    );
    // Must honor 120,000ms rather than truncating to maxBackoffMs=30,000ms
    expect(next.getTime() - Date.now()).toBeGreaterThan(110_000);

    // Maker-checker rejects creator approving own policy
    await expect(
      h.recoveryService.createApprovedRetryPolicy(superAdmin, {
        providerId: 'mock-provider',
        providerEnvironment: 'SANDBOX',
        method: 'UPI',
        createdBy: superAdmin.userId,
        providerSupportsSameOperationRetry: true,
        idempotencyWindowMs: 600_000,
        maxSubmissionRetries: 3,
        maxStatusEnquiryAttempts: 5,
        baseBackoffMs: 2_000,
        maxBackoffMs: 30_000,
        jitterRatio: 0.1,
        allowControlledReplacementReview: true,
      }),
    ).rejects.toThrow(ForbiddenException);

    const policy = await h.recoveryService.createApprovedRetryPolicy(superAdmin2, {
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      createdBy: superAdmin.userId,
      providerSupportsSameOperationRetry: true,
      idempotencyWindowMs: 600_000,
      maxSubmissionRetries: 3,
      maxStatusEnquiryAttempts: 5,
      baseBackoffMs: 2_000,
      maxBackoffMs: 30_000,
      jitterRatio: 0.1,
      allowControlledReplacementReview: true,
    });
    expect(policy.status).toBe('APPROVED');

    await h.recoveryService.revokeRetryPolicy(superAdmin, String(policy._id), 'Provider changed idempotency policy');
    const active = await h.recoveryService.getActiveRetryPolicy('mock-provider', 'SANDBOX', 'UPI');
    expect(active).toBeNull();
  });

  it('requires authoritative non-execution evidence for replacement approval and atomically consumes replacement lineage', async () => {
    const h = createRecoveryHarness();
    await h.recoveryService.createApprovedRetryPolicy(superAdmin, {
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      providerSupportsSameOperationRetry: false,
      idempotencyWindowMs: 600_000,
      maxSubmissionRetries: 1,
      maxStatusEnquiryAttempts: 2,
      baseBackoffMs: 1_000,
      maxBackoffMs: 10_000,
      jitterRatio: 0,
      allowControlledReplacementReview: true,
    });

    const rec = await h.records.create({
      _id: OID(501),
      instructionId: OID(500),
      pickupId: OID(511),
      settlementId: OID(521),
      divisionId: OID(13),
      customerId: OID(14),
      employeeProfileId: OID(15),
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      originalOperationId: 'op-500',
      method: 'UPI',
      amountPaise: 40_000,
      currency: 'INR',
      failureCategory: 'DEFINITIVE_REJECTION',
      submissionMayHaveOccurred: false,
      recoveryState: 'REPLACEMENT_REVIEW_REQUIRED',
      disasterRecoveryHold: false,
    });

    // Arbitrary reference without trusted inbox evidence is rejected
    await expect(
      h.recoveryService.requestControlledReplacement(
        accountant,
        String(rec._id),
        'FAKE_REF_123',
        'Customer requested replacement',
      ),
    ).rejects.toThrow(ConflictException);

    // Seed authoritative DEFINITIVELY_FAILED inbox evidence
    await h.inbox.create({
      _id: OID(550),
      instructionId: OID(500),
      providerId: 'mock-provider',
      environment: 'SANDBOX',
      evidenceReference: 'AUTH_FAIL_REF_500',
      outcome: 'DEFINITIVELY_FAILED',
      authenticationResult: 'AUTHENTICATED',
    });

    const verified = await h.recoveryService.requestControlledReplacement(
      accountant,
      String(rec._id),
      'AUTH_FAIL_REF_500',
      'Verified bank rejection evidence',
    );
    expect(verified.replacementStatus).toBe('EVIDENCE_VERIFIED');

    const approved = await h.recoveryService.approveControlledReplacement(
      superAdmin,
      String(rec._id),
      'Approved after verified bank rejection',
    );
    expect(approved.replacementStatus).toBe('APPROVED');

    // Atomic consumption preserves lineage and prevents double consumption
    const consumed = await h.recoveryService.consumeReplacementApproval(String(rec._id), OID(599));
    expect(consumed.replacementStatus).toBe('CONSUMED');
    expect(consumed.replacedByInstructionId).toBe(OID(599));

    await expect(h.recoveryService.consumeReplacementApproval(String(rec._id), OID(600))).rejects.toThrow(
      ConflictException,
    );
    await expect(
      h.recoveryService.rejectControlledReplacement(superAdmin, String(rec._id), 'Cannot reject after consumption'),
    ).rejects.toThrow(ConflictException);
  });

  it('enforces authoritative reversal amount, partial reversal capability, providerReversalId deduplication, and RazorpayX reversal mapping', async () => {
    const h = createRecoveryHarness();
    const settlement = await h.settlements.create({
      _id: OID(621),
      pickupId: OID(611),
      amount: 50_000,
      payoutStatus: PayoutStatus.CONFIRMED,
    });
    const inst = await h.instructions.create({
      _id: OID(600),
      pickupId: OID(611),
      settlementId: OID(621),
      divisionId: OID(13),
      customerId: OID(14),
      employeeProfileId: OID(15),
      providerId: 'mock-provider',
      payoutProviderId: 'mock-provider',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      providerOperationId: 'op-600',
      idempotencyKey: 'op-600',
      method: 'UPI',
      amountPaise: 50_000,
      currency: 'INR',
      state: 'SUCCESSFUL',
    });

    // Missing reversalAmountPaise without FULL mode fails closed
    await expect(
      h.recoveryService.applyAuthenticatedReversal(
        inst,
        settlement,
        { eventId: 'evt-missing-amt', evidenceReference: 'ev-1' },
        {} as any,
      ),
    ).rejects.toThrow(ConflictException);

    // Partial reversal when provider does not support partial reversals fails closed
    await expect(
      h.recoveryService.applyAuthenticatedReversal(
        inst,
        settlement,
        {
          eventId: 'evt-unsupported-partial',
          reversalAmountPaise: 20_000,
          reversalMode: 'PARTIAL',
          supportsPartialReversals: false,
          evidenceReference: 'ev-2',
        },
        {} as any,
      ),
    ).rejects.toThrow(ConflictException);

    // Supported partial reversal with providerReversalId
    const res1 = await h.recoveryService.applyAuthenticatedReversal(
      inst,
      settlement,
      {
        eventId: 'evt-part-1',
        providerReversalId: 'prov-rev-1',
        reversalAmountPaise: 20_000,
        reversalMode: 'PARTIAL',
        supportsPartialReversals: true,
        evidenceReference: 'ev-part-1',
      },
      {} as any,
    );
    expect(res1.isFullReversal).toBe(false);
    expect(res1.cumulativeReversedPaise).toBe(20_000);
    expect(h.outboxEvents.some((e) => e.type === 'payout.reversal.recorded')).toBe(true);

    // Different eventId with SAME providerReversalId is deduplicated!
    const resDupProv = await h.recoveryService.applyAuthenticatedReversal(
      inst,
      settlement,
      {
        eventId: 'evt-part-1-redelivered',
        providerReversalId: 'prov-rev-1',
        reversalAmountPaise: 20_000,
        reversalMode: 'PARTIAL',
        supportsPartialReversals: true,
        evidenceReference: 'ev-part-1',
      },
      {} as any,
    );
    expect(resDupProv.duplicate).toBe(true);
    expect(resDupProv.cumulativeReversedPaise).toBe(20_000);

    // RazorpayX adapter explicitly sets reversalMode: 'FULL', providerReversalId, supportsPartialReversals: false
    const secret = 'rpx-test-secret';
    const adapter = new RazorpayXPayoutEvidenceAdapter({
      environment: 'SANDBOX',
      webhookSecrets: [secret],
      fundingContextId: 'ACC-1',
    });
    const rawBody = Buffer.from(
      JSON.stringify({
        event: 'payout.reversed',
        created_at: 1700000000,
        payload: {
          payout: {
            entity: {
              id: 'pout_ABC123',
              entity: 'payout',
              amount: 50000,
              currency: 'INR',
              status: 'reversed',
              mode: 'UPI',
              reference_id: 'op-600',
              utr: 'UTR999',
              notes: { instructionId: OID(600) },
            },
          },
        },
      }),
    );
    const sig = createHmac('sha256', secret).update(rawBody).digest('hex');
    const normalized = await adapter.verifyAndNormalize({
      providerId: 'RAZORPAYX',
      environment: 'SANDBOX',
      source: 'WEBHOOK',
      rawBody,
      headers: { 'x-razorpay-signature': sig, 'x-razorpay-event-id': 'ev_rpx_1' },
      receivedAt: new Date(),
    });
    expect(normalized.outcome).toBe('REVERSED');
    expect(normalized.reversalAmountPaise).toBe(50_000);
    expect(normalized.reversalMode).toBe('FULL');
    expect(normalized.providerReversalId).toBe('pout_ABC123');
    expect(normalized.supportsPartialReversals).toBe(false);
  });

  it('fails closed when mandatory PayoutRecoveryService is missing on enabled runtime, deduplicates dead-letter alerts, and integrates customer payment status API', async () => {
    const h = createRecoveryHarness();

    // Missing recovery fails closed when PAYOUT_RECOVERY_REQUIRED=true
    const prevExec = process.env.PAYOUT_EXECUTION_ENABLED;
    const prevEnv = process.env.PAYOUT_PROVIDER_ENVIRONMENT;
    const prevReq = process.env.PAYOUT_RECOVERY_REQUIRED;
    process.env.PAYOUT_EXECUTION_ENABLED = 'true';
    process.env.PAYOUT_PROVIDER_ENVIRONMENT = 'SANDBOX';
    process.env.PAYOUT_RECOVERY_REQUIRED = 'true';
    const runtimeWithoutRecovery = new PayoutRuntimeService(
      h.instructions as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      h.settlements as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      h.transactions,
      {} as any,
      {} as any,
      {} as any,
      {
        id: 'mock',
        environment: 'SANDBOX',
        configurationReady: true,
        capabilities: { upiPayouts: true, bankPayouts: true, statusEnquiry: true, beneficiaryRegistration: false, fundingBalance: true, errorNormalization: false },
        payoutCreation: { supported: true, execute: vi.fn() },
        statusEnquiry: { supported: true, execute: vi.fn() },
        fundingBalance: { supported: true, execute: vi.fn() },
        errorNormalization: { supported: false, execute: vi.fn() },
      } as any,
      { check: async () => ({ safe: true, evidenceReference: 'ok' }) } as any,
    );
    await expect(runtimeWithoutRecovery.runBatch()).rejects.toThrow(ServiceUnavailableException);
    if (prevExec === undefined) delete process.env.PAYOUT_EXECUTION_ENABLED;
    else process.env.PAYOUT_EXECUTION_ENABLED = prevExec;
    if (prevEnv === undefined) delete process.env.PAYOUT_PROVIDER_ENVIRONMENT;
    else process.env.PAYOUT_PROVIDER_ENVIRONMENT = prevEnv;
    if (prevReq === undefined) delete process.env.PAYOUT_RECOVERY_REQUIRED;
    else process.env.PAYOUT_RECOVERY_REQUIRED = prevReq;

    // Dead-letter alert deduplication
    await h.recoveryService.createApprovedRetryPolicy(superAdmin, {
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      providerSupportsSameOperationRetry: false,
      idempotencyWindowMs: 60_000,
      maxSubmissionRetries: 1,
      maxStatusEnquiryAttempts: 1,
      baseBackoffMs: 1_000,
      maxBackoffMs: 10_000,
      jitterRatio: 0,
      allowControlledReplacementReview: false,
    });
    const rec = await h.records.create({
      _id: OID(701),
      instructionId: OID(700),
      pickupId: OID(711),
      settlementId: OID(721),
      divisionId: OID(13),
      customerId: OID(14),
      employeeProfileId: OID(15),
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      originalOperationId: 'op-700',
      method: 'UPI',
      amountPaise: 30_000,
      currency: 'INR',
      failureCategory: 'TIMEOUT_OR_LOST_RESPONSE',
      submissionMayHaveOccurred: true,
      recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
      enquiryAttemptCount: 0,
      claimOwner: 'w1',
      claimVersion: 1,
      disasterRecoveryHold: false,
    });
    await h.recoveryService.recordEnquiryAttemptAndCheckDeadLetter(String(rec._id), 'w1', 1);
    rec.claimOwner = 'w1';
    rec.claimVersion = 2;
    await h.recoveryService.recordEnquiryAttemptAndCheckDeadLetter(String(rec._id), 'w1', 2);
    const dlAlerts = h.outboxEvents.filter((e) => e.type === 'payout.recovery.dead_letter');
    expect(dlAlerts).toHaveLength(1);

    // Customer payment API integration via SettlementsService
    const pickupStore = makeStore([
      { _id: OID(811), customerId: OID(14), status: PickupStatus.COMPLETED, totals: { totalAmount: 50_000 } },
    ]);
    const settlementStore = makeStore([
      {
        _id: OID(821),
        pickupId: OID(811),
        type: SettlementType.UPI,
        status: SettlementStatus.COMPLETED,
        payoutStatus: PayoutStatus.REVERSED,
        amount: 50_000,
        settledAt: new Date(),
      },
    ]);
    await h.instructions.create({
      _id: OID(800),
      pickupId: OID(811),
      settlementId: OID(821),
      divisionId: OID(13),
      customerId: OID(14),
      employeeProfileId: OID(15),
      providerId: 'mock-provider',
      payoutProviderId: 'mock-provider',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      originalOperationId: 'op-800',
      method: 'UPI',
      maskedDestination: '****9876',
      amountPaise: 50_000,
      currency: 'INR',
      state: 'RECONCILIATION_REQUIRED',
    });
    await h.records.create({
      _id: OID(801),
      instructionId: OID(800),
      pickupId: OID(811),
      settlementId: OID(821),
      divisionId: OID(13),
      customerId: OID(14),
      employeeProfileId: OID(15),
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      originalOperationId: 'op-800',
      method: 'UPI',
      amountPaise: 50_000,
      currency: 'INR',
      failureCategory: 'REVERSED_PARTIAL',
      submissionMayHaveOccurred: true,
      recoveryState: 'RECONCILIATION_REQUIRED',
      confirmedReversalPaise: 20_000,
      disasterRecoveryHold: false,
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
      h.recoveryService,
    );

    const status = await settlementsService.getPickupPaymentStatus(OID(811), customerUser, UserRole.CUSTOMER);
    expect((status as any).truthfulPaymentStatus).toBe('PARTIALLY_REVERSED');
    expect((status as any).confirmedReversalPaise).toBe(20_000);
    expect((status as any).maskedDestination).toBe('****9876');

    // Service location scoping for Accountant on recovery queue
    const scopedQueue = await h.recoveryService.listRecoveryQueue(accountant, undefined, OID(13));
    expect(scopedQueue.every((r: any) => String(r.divisionId) === OID(13))).toBe(true);
    const otherQueue = await h.recoveryService.listRecoveryQueue(accountant, undefined, OID(999));
    expect(otherQueue).toHaveLength(0);
  });
});
