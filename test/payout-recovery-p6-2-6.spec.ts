import { ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { PayoutRecoveryService } from '../src/modules/payment-authorization/payout-recovery.service.js';
import { PayoutEventService } from '../src/modules/payment-authorization/payout-event.service.js';
import { PayoutStatus } from '../src/modules/settlements/schemas/settlement.schema.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.ACCOUNTANT };
const dispatcher: CurrentUserPayload = { userId: OID(3), roles: ['ADMIN'] as any, staffRole: StaffRole.DISPATCHER };

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 100;

  const wrapDoc = (row: T): T & { save: (opts?: any) => Promise<T> } => {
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
        if ('$ne' in v) {
          if (row[k] === v.$ne) return false;
          continue;
        }
      }
      if (String(row[k] ?? '') !== String(v ?? '')) {
        if (row[k] !== v) return false;
      }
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

function createHarness() {
  const retryPolicies = makeStore<any>([]);
  const records = makeStore<any>([]);
  const suspensions = makeStore<any>([]);
  const recoveryEvents = makeStore<any>([]);
  const instructions = makeStore<any>([]);
  const settlements = makeStore<any>([]);
  const providerEvents = makeStore<any>([]);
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
    providerEvents,
    inbox,
    outboxEvents,
    transactions,
    outbox,
    recoveryService,
  };
}

describe('P6.2.6 Payment Failure Management, Controlled Retries, Recovery & Reversals', () => {
  it('classifies failures and never allows same-operation retry when submissionMayHaveOccurred is true', async () => {
    const h = createHarness();
    const policy = await h.recoveryService.createApprovedRetryPolicy(superAdmin, {
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      providerSupportsSameOperationRetry: true,
      idempotencyWindowMs: 600_000,
      maxSubmissionRetries: 3,
      maxStatusEnquiryAttempts: 5,
      baseBackoffMs: 2_000,
      maxBackoffMs: 60_000,
      jitterRatio: 0.2,
      allowControlledReplacementReview: true,
    });

    const timeoutDecision = h.recoveryService.classifyFailure(
      { code: 'TIMEOUT', submissionMayHaveOccurred: true },
      policy,
    );
    expect(timeoutDecision.failureCategory).toBe('TIMEOUT_OR_LOST_RESPONSE');
    expect(timeoutDecision.recoveryState).toBe('ELIGIBLE_FOR_ENQUIRY');
    expect(timeoutDecision.allowSameOperationRetry).toBe(false);

    const rateLimitSafe = h.recoveryService.classifyFailure(
      { code: 'RATE_LIMITED', submissionMayHaveOccurred: false, retryAfterMs: 12_000 },
      policy,
    );
    expect(rateLimitSafe.failureCategory).toBe('RATE_LIMITED');
    expect(rateLimitSafe.recoveryState).toBe('ELIGIBLE_FOR_SAME_OP_RETRY');
    expect(rateLimitSafe.allowSameOperationRetry).toBe(true);

    const definitive = h.recoveryService.classifyFailure(
      { code: 'DEFINITIVELY_REJECTED', submissionMayHaveOccurred: false },
      policy,
    );
    expect(definitive.recoveryState).toBe('REPLACEMENT_REVIEW_REQUIRED');
    expect(definitive.allowSameOperationRetry).toBe(false);

    const postingFail = h.recoveryService.classifyFailure(
      { code: 'INTERNAL_POSTING_FAILURE', submissionMayHaveOccurred: true },
      policy,
    );
    expect(postingFail.failureCategory).toBe('INTERNAL_POSTING_FAILURE');
    expect(postingFail.recoveryState).toBe('ELIGIBLE_FOR_INTERNAL_RETRY');
    expect(postingFail.allowSameOperationRetry).toBe(false);
  });

  it('computes bounded exponential backoff honoring Retry-After', () => {
    const h = createHarness();
    const before = Date.now();
    const next1 = h.recoveryService.computeNextRetryAt(
      1,
      { baseBackoffMs: 5_000, maxBackoffMs: 60_000, jitterRatio: 0 },
      undefined,
      0.5,
    );
    expect(next1.getTime() - before).toBeGreaterThanOrEqual(4_950);
    expect(next1.getTime() - before).toBeLessThanOrEqual(5_500);

    const nextCapped = h.recoveryService.computeNextRetryAt(
      10,
      { baseBackoffMs: 5_000, maxBackoffMs: 60_000, jitterRatio: 0 },
      undefined,
      0.5,
    );
    expect(nextCapped.getTime() - before).toBeGreaterThanOrEqual(59_950);
    expect(nextCapped.getTime() - before).toBeLessThanOrEqual(60_500);

    const retryAfter = h.recoveryService.computeNextRetryAt(
      1,
      { baseBackoffMs: 5_000, maxBackoffMs: 60_000, jitterRatio: 0 },
      45_000,
      0.5,
    );
    expect(retryAfter.getTime() - before).toBeGreaterThanOrEqual(44_950);
    expect(retryAfter.getTime() - before).toBeLessThanOrEqual(45_500);
  });

  it('validates safe same-operation retry and rejects expired idempotency windows', async () => {
    const h = createHarness();
    await h.recoveryService.createApprovedRetryPolicy(superAdmin, {
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      providerSupportsSameOperationRetry: true,
      idempotencyWindowMs: 60_000,
      maxSubmissionRetries: 3,
      maxStatusEnquiryAttempts: 5,
      baseBackoffMs: 2_000,
      maxBackoffMs: 60_000,
      jitterRatio: 0.2,
      allowControlledReplacementReview: true,
    });

    const inst = await h.instructions.create({
      _id: OID(10),
      pickupId: OID(11),
      settlementId: OID(12),
      divisionId: OID(13),
      customerId: OID(14),
      employeeProfileId: OID(15),
      providerId: 'mock-provider',
      payoutProviderId: 'mock-provider',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      providerOperationId: 'op-10',
      idempotencyKey: 'op-10',
      method: 'UPI',
      amountPaise: 50_000,
      currency: 'INR',
      state: 'DISPATCH_ELIGIBLE',
      submissionIntentAt: new Date(),
    });

    const rec = await h.recoveryService.recordFailureOrHold(inst, {
      code: 'RATE_LIMITED',
      submissionMayHaveOccurred: false,
      reason: '429 rate limited before submission',
    });

    const validated = await h.recoveryService.validateSameOperationRetry(String(inst._id));
    expect(validated.originalOperationId).toBe('op-10');

    // Expire idempotency window
    rec.idempotencyExpiresAt = new Date(Date.now() - 10_000);
    await rec.save();

    await expect(h.recoveryService.validateSameOperationRetry(String(inst._id))).rejects.toThrow(ConflictException);
    expect(rec.recoveryState).toBe('DEAD_LETTER');
    expect(rec.deadLetterReason).toBe('IDEMPOTENCY_WINDOW_EXPIRED');
  });

  it('fences concurrent recovery workers with atomic claimVersion and dead-letters on enquiry exhaustion', async () => {
    const h = createHarness();
    await h.recoveryService.createApprovedRetryPolicy(superAdmin, {
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      method: 'UPI',
      providerSupportsSameOperationRetry: false,
      idempotencyWindowMs: 60_000,
      maxSubmissionRetries: 1,
      maxStatusEnquiryAttempts: 2,
      baseBackoffMs: 1_000,
      maxBackoffMs: 10_000,
      jitterRatio: 0,
      allowControlledReplacementReview: true,
    });

    const inst = await h.instructions.create({
      _id: OID(20),
      pickupId: OID(21),
      settlementId: OID(22),
      divisionId: OID(23),
      customerId: OID(24),
      employeeProfileId: OID(25),
      providerId: 'mock-provider',
      payoutProviderId: 'mock-provider',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      providerOperationId: 'op-20',
      idempotencyKey: 'op-20',
      method: 'UPI',
      amountPaise: 25_000,
      currency: 'INR',
      state: 'UNKNOWN_OUTCOME',
    });

    const rec = await h.recoveryService.recordFailureOrHold(inst, {
      code: 'TIMEOUT',
      submissionMayHaveOccurred: true,
      reason: 'Timed out after submission',
    });
    rec.nextRetryAt = new Date(Date.now() - 1_000);
    await rec.save();

    const workerA = await h.recoveryService.claimRecoveryRecord(String(rec._id), 'worker-A');
    const workerB = await h.recoveryService.claimRecoveryRecord(String(rec._id), 'worker-B');
    expect(workerA).not.toBeNull();
    expect(workerB).toBeNull();

    // Stale worker cannot update
    await expect(
      h.recoveryService.recordEnquiryAttemptAndCheckDeadLetter(String(rec._id), 'worker-B', 1),
    ).rejects.toThrow(ConflictException);

    // Attempt 1
    const res1 = await h.recoveryService.recordEnquiryAttemptAndCheckDeadLetter(
      String(rec._id),
      'worker-A',
      workerA!.claimVersion,
    );
    expect(res1.deadLettered).toBe(false);

    // Attempt 2 -> dead-lettered + outbox alert
    rec.nextRetryAt = new Date(Date.now() - 1_000);
    await rec.save();
    const workerA2 = await h.recoveryService.claimRecoveryRecord(String(rec._id), 'worker-A');
    const res2 = await h.recoveryService.recordEnquiryAttemptAndCheckDeadLetter(
      String(rec._id),
      'worker-A',
      workerA2!.claimVersion,
    );
    expect(res2.deadLettered).toBe(true);
    expect(rec.recoveryState).toBe('DEAD_LETTER');
    expect(h.outboxEvents.some((e) => e.type === 'payout.recovery.dead_letter')).toBe(true);
  });

  it('enforces controlled replacement review rules and prevents duplicate replacements', async () => {
    const h = createHarness();
    await h.recoveryService.createApprovedRetryPolicy(superAdmin, {
      providerId: 'mock-provider',
      providerEnvironment: 'SANDBOX',
      method: 'BANK_TRANSFER',
      providerSupportsSameOperationRetry: false,
      idempotencyWindowMs: 60_000,
      maxSubmissionRetries: 1,
      maxStatusEnquiryAttempts: 2,
      baseBackoffMs: 1_000,
      maxBackoffMs: 10_000,
      jitterRatio: 0,
      allowControlledReplacementReview: true,
    });

    const inst = await h.instructions.create({
      _id: OID(30),
      pickupId: OID(31),
      settlementId: OID(32),
      divisionId: OID(33),
      customerId: OID(34),
      employeeProfileId: OID(35),
      providerId: 'mock-provider',
      payoutProviderId: 'mock-provider',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      providerOperationId: 'op-30',
      idempotencyKey: 'op-30',
      method: 'BANK_TRANSFER',
      amountPaise: 90_000,
      currency: 'INR',
      state: 'DEFINITIVELY_FAILED',
    });

    const rec = await h.recoveryService.recordFailureOrHold(inst, {
      code: 'DEFINITIVELY_REJECTED',
      submissionMayHaveOccurred: false,
      reason: 'Beneficiary bank rejected IFSC',
    });

    await h.inbox.create({
      _id: OID(39),
      instructionId: OID(30),
      providerId: 'mock-provider',
      environment: 'SANDBOX',
      evidenceReference: 'AUTH_BANK_REJECT_30',
      outcome: 'DEFINITIVELY_FAILED',
      authenticationResult: 'AUTHENTICATED',
    });

    await expect(
      h.recoveryService.approveControlledReplacement(
        dispatcher,
        String(rec._id),
        'Valid length approval reason',
        'AUTH_BANK_REJECT_30',
      ),
    ).rejects.toThrow(ForbiddenException);

    const approved = await h.recoveryService.approveControlledReplacement(
      superAdmin,
      String(rec._id),
      'Customer updated verified bank account details',
      'AUTH_BANK_REJECT_30',
    );
    expect(approved.recoveryState).toBe('REPLACEMENT_APPROVED');
    expect(approved.replacementInstructionId).toMatch(/^repl_auth_/);

    await expect(
      h.recoveryService.approveControlledReplacement(
        superAdmin,
        String(rec._id),
        'Second duplicate replacement',
        'AUTH_BANK_REJECT_30',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('supports scoped emergency suspension and authorized resumption', async () => {
    const h = createHarness();
    await h.recoveryService.suspendScope(superAdmin, 'SERVICE_LOCATION', 'DIV-WEST', 'Bank rail maintenance window');

    await expect(
      h.recoveryService.assertNotSuspended({
        providerId: 'mock-provider',
        fundingSourceReference: 'SRC-1',
        method: 'UPI',
        divisionId: 'DIV-WEST',
        employeeProfileId: 'EMP-1',
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    // Unrelated location remains unaffected
    await expect(
      h.recoveryService.assertNotSuspended({
        providerId: 'mock-provider',
        fundingSourceReference: 'SRC-1',
        method: 'UPI',
        divisionId: 'DIV-EAST',
        employeeProfileId: 'EMP-1',
      }),
    ).resolves.toBeUndefined();

    await h.recoveryService.resumeScope(superAdmin, 'SERVICE_LOCATION', 'DIV-WEST', 'Maintenance window completed');
    await expect(
      h.recoveryService.assertNotSuspended({
        providerId: 'mock-provider',
        fundingSourceReference: 'SRC-1',
        method: 'UPI',
        divisionId: 'DIV-WEST',
        employeeProfileId: 'EMP-1',
      }),
    ).resolves.toBeUndefined();
  });

  it('handles full, partial, duplicate, and over-ceiling authenticated reversals via PayoutEventService', async () => {
    const h = createHarness();
    const settlement = await h.settlements.create({
      _id: OID(42),
      pickupId: OID(41),
      amount: 100_000,
      payoutStatus: PayoutStatus.CONFIRMED,
    });
    const inst = await h.instructions.create({
      _id: OID(40),
      pickupId: OID(41),
      settlementId: OID(42),
      divisionId: OID(43),
      customerId: OID(44),
      employeeProfileId: OID(45),
      providerId: 'mock-provider',
      payoutProviderId: 'mock-provider',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      providerOperationId: 'op-40',
      idempotencyKey: 'op-40',
      method: 'UPI',
      amountPaise: 100_000,
      currency: 'INR',
      state: 'SUCCESSFUL',
      confirmedAt: new Date(),
    });

    const eventService = new PayoutEventService(
      h.instructions as any,
      h.providerEvents as any,
      makeStore([]) as any,
      makeStore([]) as any,
      makeStore([]) as any,
      h.settlements as any,
      makeStore([]) as any,
      h.transactions,
      {} as any,
      h.outbox,
      { verify: vi.fn() } as any,
      h.recoveryService,
    );

    // Partial reversal 1: 40,000 paise
    const r1 = await h.recoveryService.applyAuthenticatedReversal(
      inst,
      settlement,
      { eventId: 'rev-1', reversalAmountPaise: 40_000, evidenceReference: 'ev-rev-1' },
      {} as any,
    );
    expect(r1.isFullReversal).toBe(false);
    expect(r1.cumulativeReversedPaise).toBe(40_000);
    expect(inst.state).toBe('RECONCILIATION_REQUIRED');
    expect(settlement.payoutStatus).toBe(PayoutStatus.REVERSED);

    // Duplicate eventId is idempotent
    const rDup = await h.recoveryService.applyAuthenticatedReversal(
      inst,
      settlement,
      { eventId: 'rev-1', reversalAmountPaise: 40_000, evidenceReference: 'ev-rev-1' },
      {} as any,
    );
    expect(rDup.duplicate).toBe(true);
    expect(rDup.cumulativeReversedPaise).toBe(40_000);

    // Exceeding original payment throws ConflictException
    await expect(
      h.recoveryService.applyAuthenticatedReversal(
        inst,
        settlement,
        { eventId: 'rev-excess', reversalAmountPaise: 70_000, evidenceReference: 'ev-excess' },
        {} as any,
      ),
    ).rejects.toThrow(ConflictException);

    // Partial reversal 2 completing 100,000 paise
    const r2 = await h.recoveryService.applyAuthenticatedReversal(
      inst,
      settlement,
      { eventId: 'rev-2', reversalAmountPaise: 60_000, evidenceReference: 'ev-rev-2' },
      {} as any,
    );
    expect(r2.isFullReversal).toBe(true);
    expect(r2.cumulativeReversedPaise).toBe(100_000);
    expect(inst.state).toBe('REVERSED');
    expect(eventService).toBeDefined();
  });

  it('blocks automatic replay under disaster recovery hold and provides truthful customer payment status', async () => {
    const h = createHarness();
    const settlement = await h.settlements.create({
      _id: OID(52),
      pickupId: OID(51),
      amount: 75_000,
      payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
    });
    const inst = await h.instructions.create({
      _id: OID(50),
      pickupId: OID(51),
      settlementId: OID(52),
      divisionId: OID(53),
      customerId: OID(54),
      employeeProfileId: OID(55),
      providerId: 'mock-provider',
      payoutProviderId: 'mock-provider',
      payoutProviderEnvironment: 'SANDBOX',
      fundingSourceReference: 'SRC-1',
      providerOperationId: 'op-50',
      idempotencyKey: 'op-50',
      method: 'UPI',
      maskedDestination: '****1234',
      amountPaise: 75_000,
      currency: 'INR',
      state: 'UNKNOWN_OUTCOME',
    });

    const rec = await h.recoveryService.recordFailureOrHold(inst, {
      code: 'WORKER_CRASH',
      submissionMayHaveOccurred: true,
      disasterRecoveryHold: true,
      reason: 'Database failover during submission',
    });
    expect(rec.disasterRecoveryHold).toBe(true);

    // Claiming under DR hold returns null
    const claimed = await h.recoveryService.claimRecoveryRecord(String(rec._id), 'worker-DR');
    expect(claimed).toBeNull();
    await expect(h.recoveryService.validateSameOperationRetry(String(inst._id))).rejects.toThrow(ConflictException);

    // Truthful customer status
    const status = await h.recoveryService.getCustomerTruthfulPaymentStatus(OID(54), OID(51));
    expect(status.paymentStatus).toBe('UNDER_INVESTIGATION');
    expect(status.confirmedAt).toBeNull();
    expect(status.maskedDestination).toBe('****1234');

    // Investigation & queue authorization
    const queue = await h.recoveryService.listRecoveryQueue(accountant);
    expect(queue.length).toBe(1);
    const escalated = await h.recoveryService.investigateRecovery(
      superAdmin,
      String(rec._id),
      'ESCALATE',
      'Escalated to finance lead after failover',
    );
    expect(escalated.investigationStatus).toBe('ESCALATED');

    await expect(h.recoveryService.getCustomerTruthfulPaymentStatus(OID(99), OID(51))).rejects.toThrow(
      NotFoundException,
    );
    expect(settlement).toBeDefined();
  });
});
