import { afterEach, describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';
import { PickupStateMachineService } from '../src/modules/pickups/pickup-state-machine.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { CryptoUtil } from '../src/common/utils/crypto.util.js';
import { PayoutStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const MOBILE = '9876543210';
const CODE = '482913';
afterEach(() => vi.unstubAllEnvs());

function query(result: unknown) {
  const promise: any = Promise.resolve(result);
  promise.session = vi.fn(() => promise);
  promise.sort = vi.fn(() => promise);
  promise.exec = vi.fn(async () => result);
  return promise;
}

/** Real PickupStateMachineService (real transition rules); only the database is faked. */
function build(overrides: { status?: PickupStatus; code?: string } = {}) {
  const session = { id: 'txn-1' };
  const pickup: any = {
    _id: { toString: () => OID(1) },
    pickupCode: 'AK-TESTCODE',
    settlementPreference: SettlementType.CASH,
    customerId: OID(2),
    assignment: { employeeProfileId: OID(3) },
    status: overrides.status ?? PickupStatus.SETTLED,
    items: [],
    totals: { grossWeightGrams: 1000, wastageGrams: 0, netWeightGrams: 1000, totalAmount: 5000 },
    timestamps: {},
    save: vi.fn(async () => undefined),
  };
  const challenge: any = {
    codeHash: CryptoUtil.hashSha256(overrides.code ?? CODE, MOBILE),
    amountPaise: 5000,
    settlementMethod: SettlementType.CASH,
    customerAcknowledgedAt: new Date(),
    attempts: 0,
    maxAttempts: 5,
    consumedAt: null,
    save: vi.fn(async () => undefined),
  };

  const eventModel: any = { create: vi.fn(async () => ({})) };
  const outbox: any = { createEvent: vi.fn(async () => ({})) };
  const stateMachine = new PickupStateMachineService(eventModel, outbox);

  const receiptModel: any = { create: vi.fn(async () => [{ _id: OID(31) }]) };
  const existingSettlement = { _id: OID(5), type: 'CASH', settledAt: new Date(), status: 'COMPLETED', amount: 5000 };
  const employee = { _id: { toString: () => OID(3) }, fullName: 'Ramesh' };
  const service = new SettlementsService(
    { findOne: vi.fn(() => query(existingSettlement)) } as any,
    {} as any,
    { create: vi.fn(async () => [{ invoiceNumber: 'INV-10001' }]) } as any,
    { findById: vi.fn(() => query(pickup)) } as any,
    { findOne: vi.fn(() => query(challenge)) } as any,
    { findById: vi.fn(() => query({ mobile: MOBILE })) } as any,
    { findOne: vi.fn(() => query(employee)), findById: vi.fn(() => query(employee)) } as any,
    stateMachine,
    { generateInvoiceNumber: vi.fn(async () => 'INV-10001') } as any,
    { runInTransaction: vi.fn(async (fn: any) => fn(session)) } as any,
    {} as any,
    outbox,
    undefined,
    undefined,
    receiptModel,
  );
  return { service, pickup, challenge, eventModel, outbox, session, receiptModel };
}

describe('Closing OTP completes a pickup through the real state machine', () => {
  it('walks SETTLED -> OTP_VERIFIED -> INVOICED -> COMPLETED instead of jumping', async () => {
    const { service, pickup, eventModel } = build();

    const { pickup: done, invoice } = await service.verifyClosingOtpAndComplete(OID(1), OID(9), { code: CODE } as any);

    expect(done.status).toBe(PickupStatus.COMPLETED);
    expect(invoice.invoiceNumber).toBe('INV-10001');
    const steps = eventModel.create.mock.calls.map((c: any[]) => c[0][0]);
    expect(steps.map((s: any) => [s.fromStatus, s.toStatus])).toEqual([
      ['SETTLED', 'OTP_VERIFIED'],
      ['OTP_VERIFIED', 'INVOICED'],
      ['INVOICED', 'COMPLETED'],
    ]);
    expect(pickup.timestamps.otpVerifiedAt).toBeInstanceOf(Date);
    expect(pickup.timestamps.invoicedAt).toBeInstanceOf(Date);
    expect(pickup.timestamps.completedAt).toBeInstanceOf(Date);
  });

  it('keeps every step in the same database transaction', async () => {
    const { service, pickup, eventModel, outbox, session } = build();
    await service.verifyClosingOtpAndComplete(OID(1), OID(9), { code: CODE } as any);

    expect(pickup.save).toHaveBeenCalledTimes(3);
    for (const call of pickup.save.mock.calls) expect(call[0]).toEqual({ session });
    for (const call of eventModel.create.mock.calls) expect(call[1]).toEqual({ session, ordered: true });
    const statusEvents = outbox.createEvent.mock.calls.filter((c: any[]) => c[0] === 'pickup.status_changed');
    expect(statusEvents).toHaveLength(3);
    for (const call of statusEvents) expect(call[2]).toBe(session);
    const completionEvents = outbox.createEvent.mock.calls.filter((c: any[]) =>
      ['settlement.completed', 'otp.verified', 'pickup.completed'].includes(c[0]),
    );
    expect(completionEvents.map((call: any[]) => call[0])).toEqual(['otp.verified', 'pickup.completed']);
    for (const call of completionEvents) expect(call[2]).toBe(session);
  });

  it('runs P7 cash settlement only after P5 acknowledgment and keeps all completion effects in the same session', async () => {
    vi.stubEnv('ENABLE_TRANSACTION_AUTHORIZATION', 'true');
    vi.stubEnv('ENABLE_PHYSICAL_CASH_CUSTODY', 'true');
    const { service, pickup, challenge, session, outbox } = build({ status: PickupStatus.CUSTOMER_CONFIRMED });
    pickup.divisionId = OID(20);
    pickup.confirmation = { summaryHash: 'cash-summary' };
    challenge._id = OID(40);
    challenge.transactionAuthorizationId = OID(41);
    const settlement = { _id: OID(5), pickupId: OID(1), type: SettlementType.CASH, amount: 5000,
      status: 'COMPLETED', payoutStatus: PayoutStatus.PENDING_CONFIRMATION, settledAt: new Date() };
    const settlementModel = {
      findOne: vi.fn(() => query(null)),
      create: vi.fn(async (docs: Array<Record<string, unknown>>, options: Record<string, unknown>) => {
        expect(options).toEqual({ session, ordered: true }); return [{ ...docs[0], ...settlement }];
      }),
    };
    const authorization = { _id: OID(41), method: 'CASH', amountPaise: 5000, summaryHash: 'cash-summary',
      employeeProfileId: OID(3), customerId: OID(2), divisionId: OID(20), cashReservationId: OID(42), cashHandoverId: OID(43) };
    const paymentAuthorization = {
      enabled: () => true,
      assertChallenge: vi.fn(async (_pickup: unknown, _employee: string, _id: string, activeSession: unknown) => {
        expect(activeSession).toBe(session); return authorization;
      }),
      commit: vi.fn(async (_authorization: unknown, _pickup: unknown, _settlementId: string, _actor: string, activeSession: unknown) => {
        expect(activeSession).toBe(session); return { authorization: { id: OID(41) }, instruction: null };
      }),
    };
    const financialPosting = {
      pickupCompletionAccountReadiness: vi.fn().mockResolvedValue({ ready: true, missingAccountCodes: [] }),
      resolveFinancialLocationId: vi.fn(async (_division: string, activeSession: unknown) => { expect(activeSession).toBe(session); return OID(20); }),
      accountId: vi.fn(async (code: string) => `${code}-account`),
      post: vi.fn(async (_entry: unknown, activeSession: unknown) => { expect(activeSession).toBe(session); return { _id: OID(44) }; }),
    };
    let payoutStatusAtPhysicalCommit: string | undefined;
    const physicalCash = {
      isCustodyEnabled: () => true,
      hasPickupCashHandover: vi.fn(async (_pickupId: string, activeSession?: unknown) => {
        if (activeSession) expect(activeSession).toBe(session); return true;
      }),
      getPickupCashEligibility: vi.fn().mockResolvedValue({ enabled: true, eligible: true, status: 'ACTIVE', requiredAmountPaise: 5000 }),
      commitPickupCashSettlement: vi.fn(async (_pickup: unknown, recorded: { payoutStatus: string }, _auth: unknown, _actor: unknown, activeSession: unknown) => {
        expect(activeSession).toBe(session);
        payoutStatusAtPhysicalCommit = recorded.payoutStatus;
        recorded.payoutStatus = PayoutStatus.CONFIRMED;
      }),
    };
    Object.assign(service, { settlementModel, paymentAuthorization, financialPosting, physicalCash });

    const result = await service.verifyClosingOtpAndComplete(OID(1), OID(9), { code: CODE, paymentType: SettlementType.CASH } as any);

    expect(result.pickup.status).toBe(PickupStatus.COMPLETED);
    expect(result.paymentStatus.payoutStatus).toBe(PayoutStatus.CONFIRMED);
    expect(settlementModel.create).toHaveBeenCalledOnce();
    expect(financialPosting.post).toHaveBeenCalledTimes(1);
    expect(financialPosting.post.mock.calls[0]?.[0]).toMatchObject({ postingType: 'PICKUP_ACQUISITION' });
    expect(paymentAuthorization.assertChallenge).toHaveBeenCalledOnce();
    expect(paymentAuthorization.commit).toHaveBeenCalledOnce();
    expect(payoutStatusAtPhysicalCommit).toBe(PayoutStatus.PENDING_CONFIRMATION);
    const p7CommitCall = physicalCash.commitPickupCashSettlement.mock.calls[0];
    expect(p7CommitCall?.[0]).toBe(pickup);
    expect(p7CommitCall?.[1]).toMatchObject({ pickupId: OID(1), type: SettlementType.CASH, payoutStatus: PayoutStatus.CONFIRMED });
    expect(p7CommitCall?.[2]).toMatchObject({
      cashReservationId: OID(42), cashHandoverId: OID(43), otpChallengeId: OID(40), amountPaise: 5000,
    });
    expect(p7CommitCall?.[3]).toMatchObject({ userId: OID(9), roles: [UserRole.EMPLOYEE] });
    expect(p7CommitCall?.[4]).toBe(session);
    const settlementEvent = outbox.createEvent.mock.calls.find((call: any[]) => call[0] === 'settlement.completed');
    expect(settlementEvent?.[1]).toMatchObject({ payoutStatus: PayoutStatus.CONFIRMED, type: SettlementType.CASH });
  });

  it('consumes the OTP and then announces the completion', async () => {
    const { service, challenge, outbox } = build();
    await service.verifyClosingOtpAndComplete(OID(1), OID(9), { code: CODE } as any);

    expect(challenge.consumedAt).toBeInstanceOf(Date);
    const types = outbox.createEvent.mock.calls.map((c: any[]) => c[0]);
    expect(types).toContain('otp.verified');
    expect(types).toContain('pickup.completed');
  });

  it('copies saved KG and piece valuations into one invoice without converting pieces to kilograms', async () => {
    const { service, pickup, challenge, session } = build();
    (service as any).invoiceModel.create = vi.fn(async () => [{ _id: { toString: () => OID(30) }, invoiceNumber: 'INV-10001' }]);
    pickup.items = [
      { productId: OID(10), productName: 'Iron', grossWeightGrams: 1000, wastageGrams: 0,
        netWeightGrams: 1000, ratePerKgSnapshot: 3000, pricingModel: 'FIXED_PER_KG', unit: 'KG',
        appliedUnitRatePaise: 3000, amount: 3000 },
      { productId: OID(11), productName: 'Battery', grossWeightGrams: 0, wastageGrams: 0,
        netWeightGrams: 0, ratePerKgSnapshot: 0, pricingModel: 'FIXED_PER_PIECE', unit: 'PIECE',
        pieceCount: 2, appliedUnitRatePaise: 25000, amount: 50000 },
    ];
    pickup.totals = { grossWeightGrams: 1000, wastageGrams: 0, netWeightGrams: 1000, totalAmount: 53000 };
    challenge.amountPaise = 53000;
    await service.verifyClosingOtpAndComplete(OID(1), OID(9), { code: CODE } as any);
    const create = (service as any).invoiceModel.create as ReturnType<typeof vi.fn>;
    expect(create).toHaveBeenCalledWith([expect.objectContaining({
      totalAmount: 53000,
      lineItems: [
        expect.objectContaining({ unit: 'KG', netWeightGrams: 1000, amount: 3000 }),
        expect.objectContaining({ unit: 'PIECE', pieceCount: 2, netWeightGrams: 0, appliedUnitRatePaise: 25000, amount: 50000 }),
      ],
    })], { session, ordered: true });
  });

  it('rejects a mismatch between saved line amounts and the settlement total', async () => {
    const { service, pickup } = build();
    pickup.items = [{ productId: OID(10), netWeightGrams: 1000, appliedUnitRatePaise: 3000, amount: 3000, unit: 'KG' }];
    await expect(service.verifyClosingOtpAndComplete(OID(1), OID(9), { code: CODE } as any))
      .rejects.toThrow('Product amounts do not match the pickup settlement total.');
  });

  it('writes a unit-aware acquisition receipt atomically during completion', async () => {
    const { service, pickup, challenge, session, receiptModel } = build();
    pickup.divisionId = OID(20);
    pickup.items = [
      { productId: OID(10), productName: 'Iron', categoryId: OID(21), rateId: OID(22),
        grossWeightGrams: 1000, wastageGrams: 0, netWeightGrams: 1000, ratePerKgSnapshot: 3000,
        pricingModel: 'FIXED_PER_KG', unit: 'KG', appliedUnitRatePaise: 3000, amount: 3000 },
      { productId: OID(11), productName: 'Battery', categoryId: OID(21), rateId: OID(23),
        grossWeightGrams: 0, wastageGrams: 0, netWeightGrams: 0, ratePerKgSnapshot: 0,
        pricingModel: 'FIXED_PER_PIECE', unit: 'PIECE', pieceCount: 2, appliedUnitRatePaise: 25000, amount: 50000 },
    ];
    pickup.totals.totalAmount = 53000;
    challenge.amountPaise = 53000;
    (service as any).invoiceModel.create = vi.fn(async () => [{ _id: { toString: () => OID(30) }, invoiceNumber: 'INV-10001' }]);
    await service.verifyClosingOtpAndComplete(OID(1), OID(9), { code: CODE } as any);
    expect(receiptModel.create).toHaveBeenCalledWith([expect.objectContaining({
      pickupId: OID(1), divisionId: OID(20), invoiceId: OID(30), idempotencyKey: `pickup-completion:${OID(1)}`, recordedBy: OID(9), totalAcquisitionValuePaise: 53000,
      status: 'AWAITING_YARD_RECEIPT',
      lines: [
        expect.objectContaining({ unit: 'KG', quantityGrams: 1000, pieceCount: 0, acquisitionValuePaise: 3000 }),
        expect.objectContaining({ unit: 'PCS', quantityGrams: 0, pieceCount: 2, acquisitionValuePaise: 50000 }),
      ],
    })], { session, ordered: true });
  });

  it('a wrong OTP changes nothing', async () => {
    const { service, pickup, eventModel } = build({ code: '000000' });
    await expect(service.verifyClosingOtpAndComplete(OID(1), OID(9), { code: CODE } as any)).rejects.toThrow(
      BadRequestException,
    );
    expect(pickup.status).toBe(PickupStatus.SETTLED);
    expect(eventModel.create).not.toHaveBeenCalled();
  });

  it('does not work before the weighing summary is ready', async () => {
    const { service } = build({ status: PickupStatus.MEASURED });
    await expect(service.verifyClosingOtpAndComplete(OID(1), OID(9), { code: CODE } as any)).rejects.toThrow(
      /weighing summary must be ready first/,
    );
  });

  it('documents the rule that caused the bug: a direct SETTLED -> COMPLETED jump is rejected', () => {
    const machine = new PickupStateMachineService({} as any);
    expect(() =>
      machine.validateTransition({
        pickup: { status: PickupStatus.SETTLED } as any,
        toStatus: PickupStatus.COMPLETED,
        actor: { role: UserRole.EMPLOYEE },
      }),
    ).toThrow(/Cannot move pickup from SETTLED to COMPLETED/);
  });
});
