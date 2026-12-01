import { describe, expect, it, vi } from 'vitest';
import { PayoutEventService } from '../src/modules/payment-authorization/payout-event.service.js';
import { PayoutStatus, SettlementStatus } from '../src/modules/settlements/schemas/settlement.schema.js';
import type { AuthenticatedPayoutEvent } from '../src/modules/payment-authorization/payout-execution.js';

const query = (value: unknown) => ({ session: () => ({ lean: () => ({ exec: async () => value }), exec: async () => value }) });
const documentQuery = (value: unknown) => ({ session: async () => value });
const event: AuthenticatedPayoutEvent = {
  eventId: 'event-1', providerId: 'test-provider', providerPayoutReference: 'reference-1',
  instructionId: 'instruction-1', occurredAt: new Date('2026-01-02T03:04:05Z'),
  outcome: 'SUCCESSFUL', amountPaise: 5000, currency: 'INR', evidenceReference: 'evidence-1',
  providerEnvironment: 'SANDBOX', fundingContextId: 'funding-context', evidenceFingerprint: 'a'.repeat(64),
  source: 'WEBHOOK', providerStatus: 'COMPLETED',
  paymentMethod: 'UPI', authenticationMethod: 'TEST_VERIFIER', operationId: 'operation-1',
};

function harness(overrides: { prior?: object | null; inboxPrior?: object | null; state?: string; postingFailure?: boolean; otherUnresolved?: boolean; normalizedEvent?: AuthenticatedPayoutEvent } = {}) {
  const instruction = { _id: 'instruction-1', pickupId: 'pickup-1', settlementId: 'settlement-1', authorizationId: 'authorization-1',
    reservationId: 'reservation-1', customerId: 'customer-1', employeeProfileId: 'employee-1', divisionId: 'division-1',
    amountPaise: 5000, currency: 'INR', method: 'UPI', state: overrides.state ?? 'PROCESSING', providerId: 'test-provider',
    payoutProviderEnvironment: 'SANDBOX', fundingSourceReference: 'funding-context',
    providerOperationId: 'operation-1',
    providerPayoutReference: null as string | null, submissionIntentAt: new Date(), dispatchEligible: true,
    dispatchBlockReason: '', confirmedAt: null as Date | null, save: vi.fn().mockResolvedValue(undefined) };
  const authorization = { status: 'COMMITTED', committedAt: new Date(), customerApprovedAt: new Date(), verifiedAt: new Date(),
    method: 'UPI', customerId: 'customer-1', employeeProfileId: 'employee-1', divisionId: 'division-1', summaryHash: 'summary',
    pickupId: 'pickup-1', amountPaise: 5000, currency: 'INR', reservationId: 'reservation-1' };
  const reservation = { state: 'COMMITTED', committedPaise: 5000, utilizedPaise: 0, pickupId: 'pickup-1', employeeProfileId: 'employee-1', divisionId: 'division-1', summaryHash: 'summary', save: vi.fn().mockResolvedValue(undefined) };
  const settlement = { status: SettlementStatus.COMPLETED, type: 'UPI', payoutStatus: PayoutStatus.PENDING_CONFIRMATION, amount: 5000, pickupId: 'pickup-1', save: vi.fn().mockResolvedValue(undefined) };
  const create = vi.fn().mockResolvedValue([]);
  const inboxRecord = { _id: 'evidence-row', processingStatus: 'RECEIVED' };
  const inboxFind = vi.fn().mockReturnValue({ exec: async () => overrides.inboxPrior ?? null });
  const inboxCreate = vi.fn().mockImplementation(async () => [inboxRecord]);
  const inboxUpdate = vi.fn().mockReturnValue({ exec: async () => ({ modifiedCount: 1 }) });
  const post = overrides.postingFailure ? vi.fn().mockRejectedValue(new Error('journal unavailable')) : vi.fn().mockResolvedValue({});
  const outbox = vi.fn().mockResolvedValue({});
  const employeeUpdate = vi.fn().mockResolvedValue({ modifiedCount: 1 });
  const service = new PayoutEventService(
    { findById: () => documentQuery(instruction), exists: () => documentQuery(overrides.otherUnresolved ? { _id: 'other' } : null) } as never,
    { findOne: () => query(overrides.prior ?? null), create } as never,
    { findOne: inboxFind, create: inboxCreate, updateOne: inboxUpdate } as never,
    { findById: () => documentQuery(authorization) } as never,
    { findById: () => documentQuery(reservation) } as never,
    { findById: () => documentQuery(settlement) } as never,
    { updateOne: employeeUpdate } as never,
    { runInTransaction: async (work: (session: object) => Promise<unknown>) => work({}) } as never,
    { accountId: vi.fn().mockResolvedValueOnce('payable-account').mockResolvedValueOnce('funding-account'), post } as never,
    { createEvent: outbox } as never,
    { verify: async () => overrides.normalizedEvent ?? event },
  );
  return { service, instruction, authorization, reservation, settlement, create, inboxCreate, inboxUpdate, post, outbox, employeeUpdate };
}

describe('P6.1 internal payout event finalization', () => {
  it('deduplicates an already processed provider event', async () => {
    const h = harness({ prior: { instructionId: event.instructionId, outcome: event.outcome, evidenceReference: event.evidenceReference,
      amountPaise: event.amountPaise, currency: event.currency, providerPayoutReference: event.providerPayoutReference, resultingState: 'SUCCESSFUL' } });
    expect(await h.service.process({})).toMatchObject({ duplicate: true, state: 'SUCCESSFUL' });
    expect(h.post).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
  });

  it('does not create another inbox record for a repeated authenticated webhook delivery', async () => {
    const h = harness({ inboxPrior: { _id: 'evidence-existing', evidenceFingerprint: event.evidenceFingerprint, processingStatus: 'RETRYABLE' } });
    const priorEvent = { instructionId: event.instructionId, outcome: event.outcome, evidenceReference: event.evidenceReference,
      amountPaise: event.amountPaise, currency: event.currency, providerPayoutReference: event.providerPayoutReference, resultingState: 'SUCCESSFUL' };
    const service = h.service as unknown as { events: { findOne: () => ReturnType<typeof query> } };
    service.events.findOne = () => query(priorEvent);
    expect(await h.service.process({})).toMatchObject({ state: 'SUCCESSFUL', duplicate: true });
    expect(h.inboxCreate).not.toHaveBeenCalled();
  });

  it('stores altered content under a reused provider event id as reconciliation evidence and never processes it', async () => {
    const h = harness({ inboxPrior: { _id: 'evidence-existing', evidenceFingerprint: 'd'.repeat(64), processingStatus: 'PROCESSED' } });
    expect(await h.service.process({})).toMatchObject({ state: 'RECONCILIATION_REQUIRED' });
    expect(h.inboxUpdate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      $set: expect.objectContaining({ lastErrorCode: 'CONFLICTING_PROVIDER_EVENT_IDENTITY' }),
      $push: expect.objectContaining({ conflictingEvidence: expect.objectContaining({ $each: [expect.objectContaining({ evidenceFingerprint: event.evidenceFingerprint })] }) }),
      $addToSet: { conflictingEvidenceFingerprints: event.evidenceFingerprint },
    }));
    expect(h.post).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
  });

  it('rejects conflicting evidence under the same provider event identity', async () => {
    const h = harness({ prior: { instructionId: event.instructionId, outcome: 'PROCESSING', evidenceReference: event.evidenceReference } });
    await expect(h.service.process({})).resolves.toMatchObject({ state: 'RECONCILIATION_REQUIRED' });
    expect(h.inboxUpdate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ $set: expect.objectContaining({ processingStatus: 'RECONCILIATION_REQUIRED' }) }));
  });

  it('fails closed without an approved accounting mapping', async () => {
    const prior = process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE;
    delete process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE;
    try { const h = harness(); await expect(h.service.process({})).resolves.toMatchObject({ pendingInternalFinalization: true }); expect(h.post).not.toHaveBeenCalled(); expect(h.inboxCreate).toHaveBeenCalledOnce(); }
    finally { if (prior === undefined) delete process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE; else process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = prior; }
  });

  it('posts balanced disbursement and utilizes the exact committed reservation', async () => {
    const prior = process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE;
    const priorApproval = process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED;
    process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = 'PAYMENT_CLEARING';
    process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = 'true';
    try {
      const h = harness();
      expect(await h.service.process({})).toMatchObject({ duplicate: false, state: 'SUCCESSFUL' });
      expect(h.post).toHaveBeenCalledOnce();
      const posting = h.post.mock.calls[0][0];
      expect(posting.lines).toEqual([
        expect.objectContaining({ debitPaise: 5000, creditPaise: 0 }),
        expect.objectContaining({ debitPaise: 0, creditPaise: 5000 }),
      ]);
      expect(h.settlement.payoutStatus).toBe(PayoutStatus.CONFIRMED);
      expect(h.reservation).toMatchObject({ state: 'UTILIZED', utilizedPaise: 5000, committedPaise: 0 });
      expect(h.employeeUpdate).toHaveBeenCalledOnce();
      expect(h.outbox).toHaveBeenCalledOnce();
      expect(h.create).toHaveBeenCalledOnce();
    } finally { if (prior === undefined) delete process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE; else process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = prior;
      if (priorApproval === undefined) delete process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED; else process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = priorApproval; }
  });

  it('keeps settlement and reservation pending when journal posting fails', async () => {
    const prior = process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE;
    const priorApproval = process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED;
    process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = 'PAYMENT_CLEARING';
    process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = 'true';
    try {
      const h = harness({ postingFailure: true });
      await expect(h.service.process({})).resolves.toMatchObject({ pendingInternalFinalization: true });
      expect(h.settlement.save).not.toHaveBeenCalled();
      expect(h.reservation.save).not.toHaveBeenCalled();
      expect(h.create).not.toHaveBeenCalled();
      expect(h.inboxUpdate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ $set: expect.objectContaining({ processingStatus: 'RETRYABLE', lastErrorCode: 'INTERNAL_FINALIZATION_PENDING' }) }));
    } finally { if (prior === undefined) delete process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE; else process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = prior;
      if (priorApproval === undefined) delete process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED; else process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = priorApproval; }
  });

  it('does not release an employee if another instruction is unresolved', async () => {
    const prior = process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE;
    const priorApproval = process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED;
    process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = 'PAYMENT_CLEARING';
    process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = 'true';
    try { const h = harness({ otherUnresolved: true }); await h.service.process({}); expect(h.employeeUpdate).not.toHaveBeenCalled(); }
    finally { if (prior === undefined) delete process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE; else process.env.PAYOUT_DISBURSEMENT_ACCOUNT_CODE = prior;
      if (priorApproval === undefined) delete process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED; else process.env.PAYOUT_ACCOUNT_MAPPING_APPROVED = priorApproval; }
  });

  it('preserves a confirmed payout on a delayed processing event', async () => {
    const delayed = { ...event, outcome: 'PROCESSING' as const };
    const h = harness({ state: 'SUCCESSFUL', normalizedEvent: delayed });
    expect(await h.service.process({})).toMatchObject({ state: 'SUCCESSFUL' });
    expect(h.post).not.toHaveBeenCalled();
  });

  it('preserves delayed terminal failure evidence for reconciliation without downgrading confirmed success', async () => {
    const delayedFailure = { ...event, eventId: 'event-failed-late', evidenceFingerprint: 'c'.repeat(64), outcome: 'DEFINITIVELY_FAILED' as const };
    const h = harness({ state: 'SUCCESSFUL', normalizedEvent: delayedFailure });
    expect(await h.service.process({})).toMatchObject({ state: 'RECONCILIATION_REQUIRED' });
    expect(h.instruction.state).toBe('SUCCESSFUL');
    expect(h.post).not.toHaveBeenCalled();
    expect(h.inboxUpdate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      $set: expect.objectContaining({ processingStatus: 'RECONCILIATION_REQUIRED' }),
    }));
  });

  it('does not post again for a distinct authenticated success event after confirmation', async () => {
    const second = { ...event, eventId: 'event-2', evidenceFingerprint: 'b'.repeat(64) };
    const h = harness({ state: 'SUCCESSFUL', normalizedEvent: second });
    expect(await h.service.process({})).toMatchObject({ state: 'SUCCESSFUL' });
    expect(h.post).not.toHaveBeenCalled();
    expect(h.create).toHaveBeenCalledOnce();
  });

  it('retains authenticated mismatched environment evidence for reconciliation', async () => {
    const mismatch = { ...event, providerEnvironment: 'PRODUCTION' as const };
    const h = harness({ normalizedEvent: mismatch });
    expect(await h.service.process({})).toMatchObject({ state: 'RECONCILIATION_REQUIRED' });
    expect(h.inboxCreate).toHaveBeenCalledOnce();
    expect(h.create).not.toHaveBeenCalled();
  });

  it('keeps the payable and committed authorization untouched for unknown outcomes', async () => {
    const h = harness({ normalizedEvent: { ...event, outcome: 'UNKNOWN' } });
    expect(await h.service.process({})).toMatchObject({ state: 'UNKNOWN_OUTCOME' });
    expect(h.settlement.payoutStatus).toBe(PayoutStatus.PENDING_CONFIRMATION);
    expect(h.reservation.state).toBe('COMMITTED');
    expect(h.post).not.toHaveBeenCalled();
    expect(h.outbox).not.toHaveBeenCalled();
  });

  it('does not treat provider acceptance as payment success', async () => {
    const h = harness({ normalizedEvent: { ...event, outcome: 'ACCEPTED', providerStatus: 'accepted' } });
    expect(await h.service.process({})).toMatchObject({ state: 'PROCESSING' });
    expect(h.post).not.toHaveBeenCalled();
    expect(h.settlement.payoutStatus).toBe(PayoutStatus.PENDING_CONFIRMATION);
  });

  it('records a confirmed provider reversal for controlled reconciliation without a replacement payment', async () => {
    const h = harness({ state: 'SUCCESSFUL', normalizedEvent: { ...event, outcome: 'REVERSED' } });
    h.settlement.payoutStatus = PayoutStatus.CONFIRMED;
    expect(await h.service.process({})).toMatchObject({ state: 'RECONCILIATION_REQUIRED' });
    expect(h.settlement.payoutStatus).toBe(PayoutStatus.REVERSED);
    expect(h.post).not.toHaveBeenCalled();
    expect(h.outbox).not.toHaveBeenCalled();
    expect(h.employeeUpdate).not.toHaveBeenCalled();
  });

  it('rejects reversal of a payout that was never confirmed', async () => {
    const h = harness({ normalizedEvent: { ...event, outcome: 'REVERSED' } });
    await expect(h.service.process({})).resolves.toMatchObject({ state: 'RECONCILIATION_REQUIRED' });
    expect(h.create).not.toHaveBeenCalled();
  });
});
