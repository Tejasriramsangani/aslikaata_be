import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { vi } from 'vitest';
import { YardSalesService } from '../src/modules/operations/yard-sales.service.js';

const location = '64b000000000000000000001';
const productId = '64b000000000000000000002';
const categoryId = '64b000000000000000000003';
const yardId = '64b000000000000000000004';
const binId = '64b000000000000000000005';
const saleId = '64b000000000000000000006';
const buyerId = '64b000000000000000000007';
const actor = { userId: '64b000000000000000000008', staffRole: 'YARD_MANAGER' };
const session = { id: 'sale-session' };

function query<T>(value: T) {
  const q = { session: () => q, lean: () => q, exec: async () => value };
  return q;
}

function sale(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(saleId), divisionId: new Types.ObjectId(location), buyerId, status: 'DRAFT',
    saleCode: 'YS-TEST-1', notes: null, subtotalPaise: 50000, totalPaise: 50000, paidAmountPaise: 0,
    pendingPaymentPaise: 0, outstandingReceivablePaise: 0, costOfGoodsSoldPaise: 0, grossMarginPaise: 0,
    lines: [{ productId, categoryId, productNameSnapshot: 'Paper', categoryNameSnapshot: 'Paper', yardId, binId,
      yardCodeSnapshot: 'Y1', binCodeSnapshot: 'B1', classification: 'RAW_UNSORTED', quantityUnit: 'KG',
      quantityKg: 10, sellingRatePaisePerKg: 5000, lineSubtotalPaise: 50000, costBasisPaisePerKg: 0, costOfGoodsSoldPaise: 0 }],
    save: vi.fn(async () => undefined),
    ...overrides,
  };
}

function harness(options: { sale?: Record<string, unknown>; stockKg?: number; rateRupees?: number; role?: string } = {}) {
  const document = sale(options.sale);
  const outbound = { ageAllocations: [{ cohortId: 'receipt-old', parentCohortId: null, receivedAt: new Date('2026-01-01T00:00:00Z'), receivedGrams: 10000, remainingGrams: 10000, ageKnown: true, sourceType: 'PURCHASE_RECEIPT', sourceMovementId: 'purchase-request-1', sourceReference: 'YI-1' }] };
  const movements = { findOne: vi.fn(() => query(outbound)), create: vi.fn(async (docs: Array<Record<string, unknown>>) => docs) };
  const stock = { findOne: vi.fn(() => query({ currentTonnageKg: options.stockKg ?? 20, averageInwardCostPerKgRupees: options.rateRupees ?? 20, ageCohorts: [] })), updateOne: vi.fn(async () => ({ matchedCount: 1 })), findOneAndUpdate: vi.fn(async () => ({})) };
  const bins = { findOne: vi.fn(() => query({ _id: new Types.ObjectId(binId), yardId: new Types.ObjectId(yardId), code: 'B1', isActive: true, currentKg: 20, capacityKg: 100, authorizedStaffUserIds: [] })), updateOne: vi.fn(async () => ({ matchedCount: 1 })) };
  const yards = { findOne: vi.fn(() => query({ _id: new Types.ObjectId(yardId), code: 'Y1', isActive: true, currentKg: 20, capacityKg: 100, authorizedStaffUserIds: [] })), updateOne: vi.fn(async () => ({ matchedCount: 1 })) };
  const paymentDocument = { _id: new Types.ObjectId(), divisionId: new Types.ObjectId(location), saleId: new Types.ObjectId(saleId), amountPaise: 10000, status: 'PENDING_RECONCILIATION', save: vi.fn(async () => undefined) };
  const payments = { findOne: vi.fn((filter: Record<string, unknown>) => query(filter.paymentRequestId || filter.$or ? null : paymentDocument)), countDocuments: vi.fn(() => query(0)), create: vi.fn(async (docs: Array<Record<string, unknown>>) => docs), find: vi.fn(() => ({ sort: () => ({ lean: () => ({ exec: async () => [] }) }) })) };
  const financialPosting = { accountId: vi.fn(async (code: string) => `account-${code}`), post: vi.fn(async (_input: unknown, _session: unknown) => ({ _id: 'journal-1' })), reverseSourceJournal: vi.fn(async () => ({ _id: 'reversal-1' })) };
  const service = Object.assign(Object.create(YardSalesService.prototype), {
    sales: { findOne: vi.fn((filter: Record<string, unknown>) => query(String(filter.divisionId) === location ? document : null)), updateOne: vi.fn(async () => ({ matchedCount: 1 })) },
    payments,
    stock, movements, bins, yards,
    products: { findOne: vi.fn(() => ({ session: () => query({ _id: productId, categoryId, isActive: true, pricingModel: 'FIXED_PER_KG' }), lean: () => query({ _id: productId, categoryId, isActive: true, pricingModel: 'FIXED_PER_KG' }) })), findById: vi.fn(() => query({ _id: productId })) },
    categories: { findById: vi.fn(() => query({ _id: categoryId, name: 'Paper' })) },
    audits: { create: vi.fn(async () => []) },
    transactions: { runInTransaction: vi.fn((work: (s: typeof session) => Promise<unknown>) => work(session)) },
    financialPosting,
    requireLocation: vi.fn(async () => ({ _id: location })), activeKgProduct: vi.fn(async () => ({ _id: productId, categoryId })),
  }) as YardSalesService;
  return { service, document, movements, stock, bins, yards, paymentDocument, payments, financialPosting };
}

describe('Yard Sales stock, payment and authorization safety', () => {
  it('debits KG stock atomically and snapshots COGS and gross margin on confirmation', async () => {
    const ctx = harness();
    const confirmed = await ctx.service.confirmSale(saleId, { requestId: '64b00000-0000-4000-8000-000000000009' }, actor, { divisionId: new Types.ObjectId(location) }) as unknown as Record<string, unknown>;
    expect(ctx.stock.updateOne).toHaveBeenCalledWith(expect.objectContaining({ currentTonnageKg: { $gte: 10 } }), expect.any(Object), { session });
    expect(ctx.movements.create).toHaveBeenCalledWith([expect.objectContaining({ movementType: 'SALE_OUTWARD', quantityUnit: 'KG', quantity: 10, acquisitionValuePaise: 20000 })], { session, ordered: true });
    expect(confirmed.costOfGoodsSoldPaise).toBe(20000);
    expect(confirmed.grossMarginPaise).toBe(30000);
    expect(ctx.document.save).toHaveBeenCalledWith({ session });
  });

  it('rejects insufficient stock without outward movement', async () => {
    const ctx = harness({ stockKg: 9.999 });
    await expect(ctx.service.confirmSale(saleId, { requestId: '64b00000-0000-4000-8000-000000000009' }, actor, { divisionId: new Types.ObjectId(location) })).rejects.toBeInstanceOf(ConflictException);
    expect(ctx.stock.updateOne).not.toHaveBeenCalled();
    expect(ctx.movements.create).not.toHaveBeenCalled();
  });

  it('makes a same-operator confirmation retry idempotent', async () => {
    const ctx = harness();
    const body = { requestId: '64b00000-0000-4000-8000-000000000009' };
    await ctx.service.confirmSale(saleId, body, actor, { divisionId: new Types.ObjectId(location) });
    await ctx.service.confirmSale(saleId, body, actor, { divisionId: new Types.ObjectId(location) });
    expect(ctx.movements.create).toHaveBeenCalledTimes(1);
    expect(ctx.stock.updateOne).toHaveBeenCalledTimes(1);
  });

  it('rejects confirmation by a role outside the existing operational permissions', async () => {
    const ctx = harness();
    await expect(ctx.service.confirmSale(saleId, { requestId: '64b00000-0000-4000-8000-000000000009' }, { ...actor, staffRole: 'EMPLOYEE' }, { divisionId: new Types.ObjectId(location) })).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.movements.create).not.toHaveBeenCalled();
  });

  it('keeps electronic payments pending until reconciliation and cancels pending amounts without marking them paid', async () => {
    const ctx = harness({ sale: { status: 'CONFIRMED', paidAmountPaise: 0, pendingPaymentPaise: 10000, outstandingReceivablePaise: 50000 } });
    const cancelled = await ctx.service.reversePayment(String(ctx.paymentDocument._id), { reason: 'Provider transfer was not received', reference: 'CANCEL-1', outcome: 'REVERSED' }, { ...actor, staffRole: 'ACCOUNTANT' }, { divisionId: new Types.ObjectId(location) }) as unknown as Record<string, unknown>;
    expect(ctx.document.pendingPaymentPaise).toBe(0);
    expect(ctx.document.paidAmountPaise).toBe(0);
    expect(ctx.document.outstandingReceivablePaise).toBe(50000);
    expect(cancelled.status).toBe('REVERSED');
    expect(ctx.document.save).toHaveBeenCalledWith({ session });
    expect(ctx.paymentDocument.save).toHaveBeenCalledWith({ session });
  });

  it('records electronic collections as pending and does not increase paid totals before reconciliation', async () => {
    const ctx = harness({ sale: { status: 'CONFIRMED', paidAmountPaise: 0, pendingPaymentPaise: 0, outstandingReceivablePaise: 50000 } });
    const result = await ctx.service.recordPayment({
      paymentRequestId: '64b00000-0000-4000-8000-000000000010', saleId, paymentMethod: 'UPI', amountPaise: 10000, paymentReference: 'UPI-REF-1',
    }, actor, { divisionId: new Types.ObjectId(location) }) as Record<string, unknown>;
    expect(result.status).toBe('PENDING_RECONCILIATION');
    expect(ctx.document.pendingPaymentPaise).toBe(10000);
    expect(ctx.document.paidAmountPaise).toBe(0);
    expect(ctx.document.outstandingReceivablePaise).toBe(50000);
    expect(ctx.payments.create).toHaveBeenCalledWith([expect.objectContaining({ status: 'PENDING_RECONCILIATION', amountPaise: 10000, referenceHashes: [expect.any(String)] })], { session, ordered: true });
  });

  it('rejects buyer electronic references already used by another collection', async () => {
    const ctx = harness({ sale: { status: 'CONFIRMED', paidAmountPaise: 0, pendingPaymentPaise: 0, outstandingReceivablePaise: 50000 } });
    ctx.payments.findOne.mockImplementation((filter: Record<string, unknown>) => query(filter.$or ? ctx.paymentDocument : null));
    await expect(ctx.service.recordPayment({
      paymentRequestId: '64b00000-0000-4000-8000-000000000012', saleId, paymentMethod: 'UPI', amountPaise: 10000, paymentReference: 'UPI-REF-REUSED',
    }, actor, { divisionId: new Types.ObjectId(location) })).rejects.toBeInstanceOf(ConflictException);
    expect(ctx.payments.create).not.toHaveBeenCalled();
  });

  it('rejects a sale outside the caller Service Location scope', async () => {
    const ctx = harness();
    await expect(ctx.service.confirmSale(saleId, { requestId: '64b00000-0000-4000-8000-000000000009' }, actor, { divisionId: new Types.ObjectId('64b000000000000000000099') })).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.movements.create).not.toHaveBeenCalled();
  });

  it('restores sale age cohorts on reversal and keeps the reversal request idempotent', async () => {
    const ctx = harness({ sale: { status: 'CONFIRMED', lines: [{ ...sale().lines[0], costOfGoodsSoldPaise: 20000, costBasisPaisePerKg: 2000 }] } });
    const body = { requestId: '64b00000-0000-4000-8000-000000000011', reason: 'Buyer returned the goods' };
    await ctx.service.reverseSale(saleId, body, { ...actor, staffRole: 'ACCOUNTANT' }, { divisionId: new Types.ObjectId(location) });
    expect(ctx.financialPosting.reverseSourceJournal).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'YARD_SALE', sourceId: saleId, postingType: 'SALE_CONFIRMATION', reason: body.reason }), expect.objectContaining({ divisionId: expect.any(Types.ObjectId) }), session);
    const stockPipeline = ctx.stock.findOneAndUpdate.mock.calls[0][1] as Array<{ $set: Record<string, unknown> }>;
    expect(stockPipeline[0].$set.ageCohorts).toEqual(expect.arrayContaining([expect.objectContaining({ receivedAt: new Date('2026-01-01T00:00:00Z'), ageKnown: true, remainingGrams: 10000, sourceType: 'SALE_RETURN', parentCohortId: 'receipt-old', classification: 'RAW_UNSORTED' })]));
    expect((stockPipeline[0].$set.ageCohorts as Array<{remainingGrams:number}>).reduce((sum, cohort) => sum + cohort.remainingGrams, 0)).toBe(30000);
    expect(ctx.movements.create).toHaveBeenCalledWith([expect.objectContaining({ movementType: 'SALE_RETURN_INWARD', ageAllocations: [expect.objectContaining({ ageKnown: true, remainingGrams: 10000 })] })], { session, ordered: true });
    const createdMovementCount = ctx.movements.create.mock.calls.length;
    await ctx.service.reverseSale(saleId, body, { ...actor, staffRole: 'ACCOUNTANT' }, { divisionId: new Types.ObjectId(location) });
    expect(ctx.movements.create).toHaveBeenCalledTimes(createdMovementCount);
  });

  it('reverses a completed buyer collection inside the source transaction', async () => {
    const ctx = harness({ sale: { status: 'CONFIRMED', paidAmountPaise: 10000, pendingPaymentPaise: 0, outstandingReceivablePaise: 40000 } });
    ctx.paymentDocument.status = 'COMPLETED';
    await ctx.service.reversePayment(String(ctx.paymentDocument._id), { reason: 'Verified buyer refund', reference: 'REF-123', outcome: 'REFUNDED' }, { ...actor, staffRole: 'ACCOUNTANT' }, { divisionId: new Types.ObjectId(location) });
    expect(ctx.financialPosting.reverseSourceJournal).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'BUYER_COLLECTION', sourceId: String(ctx.paymentDocument._id), postingType: 'COLLECTION_SETTLEMENT', reason: 'Verified buyer refund' }), expect.any(Object), session);
  });
});
