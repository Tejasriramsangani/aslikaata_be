import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { OperationsService } from '../src/modules/operations/operations.service.js';

const oid = () => new Types.ObjectId();
const query = <T>(value: T) => ({ session: vi.fn().mockReturnThis(), lean: vi.fn().mockReturnThis(), exec: vi.fn().mockResolvedValue(value) });

function setup() {
  const divisionId = oid();
  const userId = oid();
  const productId = oid();
  const categoryId = oid();
  const rateId = oid();
  const voucherId = oid();
  const connection = { db: { collection: vi.fn(() => ({ findOne: vi.fn().mockResolvedValue({ _id: divisionId, name: 'QA Yard', isActive: true }) })) } };
  const voucherDoc = { _id: voucherId, divisionId, supplierId: oid(), voucherNumber: 'YI-QA-1', timestamp: '2026-11-23T12:00:00.000Z', grandTotalPaise: 16200, grandTotalRupees: 162, paidAmountPaise: 0, pendingPaymentPaise: 0, outstandingPayablePaise: 16200, paymentStatus: 'UNPAID', save: vi.fn().mockResolvedValue(undefined), createdById: userId, purchaseRequestId: '123e4567-e89b-42d3-a456-426614174000' };
  const inwardVoucherModel = {
    findOne: vi.fn().mockReturnValue(query(null)),
    create: vi.fn().mockResolvedValue([voucherDoc]),
    find: vi.fn().mockReturnValue(query([])),
  };
  const yardStockMovementModel = { create: vi.fn(async (docs: Array<Record<string, unknown>>) => docs.map((doc) => ({ _id: oid(), ...doc }))), find: vi.fn() };
  const product = { _id: productId, categoryId, name: 'Paper', isActive: true };
  const scrapProductModel = { find: vi.fn().mockReturnValue(query([{ ...product, pricingModel: 'FIXED_PER_KG' }])) };
  const scrapCategoryModel = { findOne: vi.fn().mockReturnValue(query({ _id: categoryId, name: 'Paper' })) };
  const scrapRateModel = { findOne: vi.fn().mockReturnValue(query({ _id: rateId, ratePerKg: 1800 })) };
  const yardStockModel = { findOneAndUpdate: vi.fn().mockResolvedValue({}) };
  const auditLogModel = { create: vi.fn().mockResolvedValue([]) };
  const transactionRunner = { runInTransaction: vi.fn(async (work: (session: object) => Promise<unknown>) => work({})) };
  const supplierDoc = { _id: oid(), divisionId, name: 'QA Seller', status: 'ACTIVE', supplierType: 'INDIVIDUAL' };
  const yardSupplierModel = { findOne: vi.fn().mockReturnValue(query(null)), create: vi.fn().mockResolvedValue([supplierDoc]), countDocuments: vi.fn(), find: vi.fn() };
  const yardPurchasePaymentModel = { create: vi.fn().mockResolvedValue([{ _id: oid() }]), findOne: vi.fn().mockReturnValue(query(null)), find: vi.fn(), countDocuments: vi.fn() };
  const financialPosting = { accountId: vi.fn(async (code: string) => `account-${code}`), post: vi.fn(async () => ({ _id: 'journal-1' })), reverseSourceJournal: vi.fn(async () => ({ _id: 'reversal-1' })) };
  const service = new OperationsService(
    {} as never, {} as never, {} as never, inwardVoucherModel as never, {} as never, {} as never,
    yardStockModel as never, {} as never, {} as never, {} as never, yardStockMovementModel as never,
    scrapProductModel as never, scrapCategoryModel as never, scrapRateModel as never, auditLogModel as never,
    connection as never, transactionRunner as never, financialPosting as never, yardSupplierModel as never, yardPurchasePaymentModel as never,
  );
  return { service, divisionId, userId, productId, rateId, inwardVoucherModel, scrapProductModel, yardStockMovementModel, yardStockModel, auditLogModel, transactionRunner, voucherDoc, yardSupplierModel, yardPurchasePaymentModel, financialPosting };
}

const payload = (productId: Types.ObjectId, divisionId: Types.ObjectId) => ({
  purchaseRequestId: '123e4567-e89b-42d3-a456-426614174000',
  channel: 'YARD_WALK_IN', divisionId: String(divisionId), sellerName: 'QA Seller', sellerType: 'HOUSEHOLD',
  paymentMethod: 'CASH', status: 'RECEIVED_VERIFIED', grandTotalRupees: 0.01,
  items: [{ productId: String(productId), productName: 'Forged Client Name', categoryName: 'Forged Category', ratePerKgRupees: 0.01, grossWeightKg: 10, deductionKg: 1, deductionReason: 'contamination', lineTotalRupees: 0.01 }],
});

describe('Yard POS purchase and physical inward', () => {
  it('uses active catalog snapshots and rate, then atomically records voucher, KG stock movement, balance and audit', async () => {
    const ctx = setup();
    const saved = await ctx.service.createInwardVoucher(payload(ctx.productId, ctx.divisionId), { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' });

    expect(saved).toMatchObject(ctx.voucherDoc);
    const voucherInput = ctx.inwardVoucherModel.create.mock.calls[0][0][0];
    expect(voucherInput.items[0]).toMatchObject({ productName: 'Paper', categoryName: 'Paper', ratePerKgRupees: 18, rateRevisionId: expect.any(String), unitRatePaise: 1800, netWeightKg: 9, lineTotalPaise: 16200 });
    expect(voucherInput.grandTotalRupees).toBe(162);
    expect(ctx.yardStockMovementModel.create.mock.calls[0][0][0]).toMatchObject({ quantityUnit: 'KG', quantity: 9, acquisitionValuePaise: 16200, rateRevisionId: String(ctx.rateId) });
    const ageCohort = (ctx.yardStockMovementModel.create.mock.calls[0][0][0].ageAllocations as Array<Record<string, unknown>>)[0];
    expect(ageCohort).toMatchObject({ ageKnown: true, receivedGrams: 9000, remainingGrams: 9000, sourceType: 'PURCHASE_RECEIPT', sourceReference: ctx.voucherDoc.voucherNumber, divisionId: String(ctx.divisionId), yardId: null, binId: null, classification: 'RAW_UNSORTED' });
    expect(ageCohort.receivedAt).toEqual(new Date(ctx.voucherDoc.timestamp));
    expect(ctx.yardStockModel.findOneAndUpdate).toHaveBeenCalledOnce();
    expect(ctx.auditLogModel.create).toHaveBeenCalledTimes(2);
    expect(ctx.transactionRunner.runInTransaction).toHaveBeenCalledOnce();
    const session = ctx.inwardVoucherModel.create.mock.calls[0][1].session;
    expect(ctx.yardStockMovementModel.create.mock.calls[0][1].session).toBe(session);
    expect(ctx.yardStockModel.findOneAndUpdate.mock.calls[0][2].session).toBe(session);
    expect(ctx.auditLogModel.create.mock.calls[0][1].session).toBe(session);
    expect(ctx.yardPurchasePaymentModel.create).toHaveBeenCalledOnce();
    expect(ctx.yardPurchasePaymentModel.create.mock.calls[0][0][0]).toMatchObject({ paymentMethod: 'CASH', amountPaise: 16200, status: 'COMPLETED' });
    expect(ctx.yardPurchasePaymentModel.create.mock.calls[0][1].session).toBe(session);
    expect(ctx.financialPosting.post).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'YARD_PURCHASE', postingType: 'PURCHASE_RECOGNITION', lines: expect.arrayContaining([expect.objectContaining({ debitPaise: 16200 }), expect.objectContaining({ creditPaise: 16200 })]) }), session);
    expect(ctx.financialPosting.post.mock.calls[0]?.[1]).toBe(session);
  });

  it('reverses a completed supplier payment with its source journal in the transaction', async () => {
    const ctx = setup();
    const payment = { _id: oid(), divisionId: ctx.divisionId, amountPaise: 5000, status: 'COMPLETED', allocations: [{ purchaseVoucherId: ctx.voucherDoc._id, amountPaise: 5000 }], save: vi.fn().mockResolvedValue(undefined) };
    ctx.voucherDoc.paidAmountPaise = 5000;
    ctx.voucherDoc.grandTotalPaise = 16200;
    ctx.yardPurchasePaymentModel.findOne.mockReturnValue(query(payment) as never);
    ctx.inwardVoucherModel.find.mockReturnValue(query([ctx.voucherDoc]) as never);
    await ctx.service.reverseYardPurchasePayment(String(payment._id), { reason: 'Verified refund to supplier', reference: 'BANK-REV-01', outcome: 'REFUNDED' }, { userId: String(ctx.userId), staffRole: 'ACCOUNTANT' }, { divisionId: ctx.divisionId });
    expect(ctx.financialPosting.reverseSourceJournal).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'SUPPLIER_PAYMENT', sourceId: String(payment._id), postingType: 'PAYMENT_SETTLEMENT', actorRole: 'ACCOUNTANT', reason: 'Verified refund to supplier' }), { divisionId: ctx.divisionId }, expect.any(Object));
    expect(payment.save).toHaveBeenCalledWith({ session: expect.any(Object) });
  });

  it('returns the original voucher on retry without duplicating stock or audit records', async () => {
    const ctx = setup();
    const input = payload(ctx.productId, ctx.divisionId);
    await ctx.service.createInwardVoucher(input, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' });
    const purchasePayloadHash = ctx.inwardVoucherModel.create.mock.calls[0][0][0].purchasePayloadHash;
    ctx.inwardVoucherModel.findOne.mockReturnValue(query({ ...ctx.voucherDoc, purchasePayloadHash }));
    const saved = await ctx.service.createInwardVoucher(payload(ctx.productId, ctx.divisionId), { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' });
    expect(saved).toMatchObject(ctx.voucherDoc);
    expect(ctx.transactionRunner.runInTransaction).toHaveBeenCalledOnce();
    expect(ctx.yardStockMovementModel.create).toHaveBeenCalledOnce();
    expect(ctx.yardStockModel.findOneAndUpdate).toHaveBeenCalledOnce();
    expect(ctx.auditLogModel.create).toHaveBeenCalledTimes(2);
  });

  it('rejects reuse of an idempotency key for different purchase details', async () => {
    const ctx = setup();
    await ctx.service.createInwardVoucher(payload(ctx.productId, ctx.divisionId), { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' });
    const purchasePayloadHash = ctx.inwardVoucherModel.create.mock.calls[0][0][0].purchasePayloadHash;
    ctx.inwardVoucherModel.findOne.mockReturnValue(query({ ...ctx.voucherDoc, purchasePayloadHash }));
    const changed = { ...payload(ctx.productId, ctx.divisionId), sellerName: 'Different seller' };
    await expect(ctx.service.createInwardVoucher(changed, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toThrow(/different purchase details/);
  });

  it('rejects fractional gram precision and never writes records for invalid quantities', async () => {
    const ctx = setup();
    await expect(ctx.service.createInwardVoucher({ ...payload(ctx.productId, ctx.divisionId), items: [{ productId: String(ctx.productId), grossWeightKg: 0.0001, deductionKg: 0 }] }, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toThrow(/three decimal places/);
    expect(ctx.transactionRunner.runInTransaction).not.toHaveBeenCalled();
    expect(ctx.inwardVoucherModel.create).not.toHaveBeenCalled();
  });

  it('does not convert a financial pickup receipt into a yard stock movement', async () => {
    const ctx = setup();
    await expect(ctx.service.createInwardVoucher({ ...payload(ctx.productId, ctx.divisionId), channel: 'DOORSTEP_PICKUP' }, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toThrow(/pickup completion workflow/);
    expect(ctx.yardStockMovementModel.create).not.toHaveBeenCalled();
  });

  it('keeps piece-priced products out of the KG yard intake path', async () => {
    const ctx = setup();
    ctx.scrapProductModel.find.mockReturnValue(query([{ _id: ctx.productId, categoryId: oid(), name: 'PCS Product', pricingModel: 'FIXED_PER_PIECE' }]));
    await expect(ctx.service.createInwardVoucher(payload(ctx.productId, ctx.divisionId), { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toThrow(/not enabled for kilogram-based yard intake/);
    expect(ctx.inwardVoucherModel.create).not.toHaveBeenCalled();
    expect(ctx.yardStockMovementModel.create).not.toHaveBeenCalled();
  });

  it('propagates audit failure so the transaction runner aborts the purchase', async () => {
    const ctx = setup();
    const auditFailure = new Error('audit persistence failed');
    ctx.auditLogModel.create.mockRejectedValue(auditFailure);
    await expect(ctx.service.createInwardVoucher(payload(ctx.productId, ctx.divisionId), { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toBe(auditFailure);
    expect(ctx.transactionRunner.runInTransaction).toHaveBeenCalledOnce();
  });

  it('rejects negotiated rates for non-Super Admin operators', async () => {
    const ctx = setup();
    const input = payload(ctx.productId, ctx.divisionId);
    input.items[0] = { ...input.items[0], negotiatedRatePaise: 1900, rateOverrideReason: 'Condition adjustment' };
    await expect(ctx.service.createInwardVoucher(input, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toThrow(/Only a Super Admin/);
    expect(ctx.yardStockMovementModel.create).not.toHaveBeenCalled();
  });

  it('records published and negotiated rate snapshots for an authorized override', async () => {
    const ctx = setup();
    const input = payload(ctx.productId, ctx.divisionId);
    input.items[0] = { ...input.items[0], negotiatedRatePaise: 1900, rateOverrideReason: 'Material condition adjustment' };
    await ctx.service.createInwardVoucher(input, { userId: String(ctx.userId), staffRole: 'SUPER_ADMIN' });
    const line = ctx.inwardVoucherModel.create.mock.calls[0][0][0].items[0];
    expect(line).toMatchObject({ publishedRatePaise: 1800, negotiatedRatePaise: 1900, unitRatePaise: 1900, rateDifferencePaise: 100, rateOverrideReason: 'Material condition adjustment', rateOverrideById: String(ctx.userId), rateOverrideApprovedById: String(ctx.userId) });
    expect(line.lineTotalPaise).toBe(17100);
    const purchaseAudit = ctx.auditLogModel.create.mock.calls.find(([events]) => events[0].resource === 'InwardVoucher');
    expect(purchaseAudit?.[0][0].metadata.overrides).toHaveLength(1);
  });

  it('rejects negotiated rates outside the configured band', async () => {
    const ctx = setup();
    const input = payload(ctx.productId, ctx.divisionId);
    input.items[0] = { ...input.items[0], negotiatedRatePaise: 2200, rateOverrideReason: 'Condition adjustment' };
    await expect(ctx.service.createInwardVoucher(input, { userId: String(ctx.userId), staffRole: 'SUPER_ADMIN' })).rejects.toThrow(/configured 20% limit/);
    expect(ctx.yardStockMovementModel.create).not.toHaveBeenCalled();
  });

  it('records a non-cash payment as pending without creating a stock movement', async () => {
    const ctx = setup();
    const voucher = { ...ctx.voucherDoc, divisionId: String(ctx.divisionId), supplierId: String(ctx.voucherDoc.supplierId), save: vi.fn().mockResolvedValue(undefined) };
    ctx.inwardVoucherModel.find.mockReturnValue(query([voucher]));
    const result = await ctx.service.recordYardPurchasePayment({
      divisionId: String(ctx.divisionId), paymentRequestId: '223e4567-e89b-42d3-a456-426614174000', paymentMethod: 'UPI_INSTANT',
      reconciliationReference: 'UPI-PENDING-1',
      allocations: [{ purchaseVoucherId: String(voucher._id), amountPaise: 5000 }],
    }, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' });
    expect(result).toBeDefined();
    expect(voucher.pendingPaymentPaise).toBe(5000);
    expect(voucher.paidAmountPaise).toBe(0);
    expect(voucher.paymentStatus).toBe('PENDING_RECONCILIATION');
    expect(ctx.yardStockMovementModel.create).not.toHaveBeenCalled();
    expect(ctx.transactionRunner.runInTransaction).toHaveBeenCalledOnce();
    expect(ctx.financialPosting.post).not.toHaveBeenCalled();
  });

  it('supports partial initial payments while retaining an unpaid balance', async () => {
    const ctx = setup();
    const input = { ...payload(ctx.productId, ctx.divisionId), paymentMethod: 'CASH', initialPaymentAmountPaise: 5000 };
    await ctx.service.createInwardVoucher(input, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' });
    const voucher = ctx.inwardVoucherModel.create.mock.calls[0][0][0];
    expect(voucher).toMatchObject({ grandTotalPaise: 16200, paidAmountPaise: 5000, pendingPaymentPaise: 0, outstandingPayablePaise: 11200, paymentStatus: 'PARTIAL' });
    expect(ctx.yardPurchasePaymentModel.create.mock.calls[0][0][0]).toMatchObject({ amountPaise: 5000, status: 'COMPLETED' });
    expect(ctx.yardStockMovementModel.create).toHaveBeenCalledOnce();
    expect(ctx.financialPosting.post).toHaveBeenCalledOnce();
  });

  it('prevents reusing a payment request for different details and does not duplicate payments', async () => {
    const ctx = setup();
    const voucher = { ...ctx.voucherDoc, divisionId: String(ctx.divisionId), supplierId: String(ctx.voucherDoc.supplierId), save: vi.fn().mockResolvedValue(undefined) };
    ctx.inwardVoucherModel.find.mockReturnValue(query([voucher]));
    const input = { divisionId: String(ctx.divisionId), paymentRequestId: '323e4567-e89b-42d3-a456-426614174000', paymentMethod: 'CASH', allocations: [{ purchaseVoucherId: String(voucher._id), amountPaise: 5000 }] };
    const first = await ctx.service.recordYardPurchasePayment(input, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' });
    const stored = ctx.yardPurchasePaymentModel.create.mock.calls[0][0][0];
    ctx.yardPurchasePaymentModel.findOne.mockReturnValue(query({ ...first, ...stored }));
    const retry = await ctx.service.recordYardPurchasePayment(input, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' });
    expect(retry).toBeDefined();
    expect(ctx.yardPurchasePaymentModel.create).toHaveBeenCalledOnce();
    expect(ctx.yardStockMovementModel.create).not.toHaveBeenCalled();
  });

  it('rejects payment allocations above unpaid and unreconciled purchase balance', async () => {
    const ctx = setup();
    const voucher = { ...ctx.voucherDoc, divisionId: String(ctx.divisionId), supplierId: String(ctx.voucherDoc.supplierId), pendingPaymentPaise: 15000, save: vi.fn() };
    ctx.inwardVoucherModel.find.mockReturnValue(query([voucher]));
    await expect(ctx.service.recordYardPurchasePayment({
      divisionId: String(ctx.divisionId), paymentRequestId: '423e4567-e89b-42d3-a456-426614174000', paymentMethod: 'UPI_INSTANT',
      reconciliationReference: 'UPI-OVER-ALLOCATED',
      allocations: [{ purchaseVoucherId: String(voucher._id), amountPaise: 2000 }],
    }, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toThrow(/exceeds the purchase outstanding balance/);
    expect(ctx.yardPurchasePaymentModel.create).not.toHaveBeenCalled();
  });

  it('reconciles a non-cash allocation atomically and records the external reference', async () => {
    const ctx = setup();
    const payment = {
      _id: oid(), divisionId: ctx.divisionId, supplierId: ctx.voucherDoc.supplierId, amountPaise: 5000, status: 'PENDING_RECONCILIATION',
      allocations: [{ purchaseVoucherId: ctx.voucherDoc._id, amountPaise: 5000 }], save: vi.fn().mockResolvedValue(undefined),
    };
    const voucher = { ...ctx.voucherDoc, divisionId: String(ctx.divisionId), grandTotalPaise: 16200, paidAmountPaise: 0, pendingPaymentPaise: 5000, save: vi.fn().mockResolvedValue(undefined) };
    ctx.yardPurchasePaymentModel.findOne.mockImplementation((filter: Record<string, unknown>) => query(filter.$or ? null : payment));
    ctx.inwardVoucherModel.find.mockReturnValue(query([voucher]));
    await ctx.service.reconcileYardPurchasePayment(String(payment._id), { reconciliationReference: 'UPI-SETTLED-8721' }, { userId: String(ctx.userId), staffRole: 'ACCOUNTANT' }, { divisionId: ctx.divisionId });
    expect(payment.status).toBe('COMPLETED');
    expect(payment.reconciliationReference).toBe('UPI-SETTLED-8721');
    expect(voucher.pendingPaymentPaise).toBe(0);
    expect(voucher.paidAmountPaise).toBe(5000);
    expect(voucher.outstandingPayablePaise).toBe(11200);
    expect(ctx.auditLogModel.create).toHaveBeenCalledOnce();
    expect(ctx.yardStockMovementModel.create).not.toHaveBeenCalled();
    expect(ctx.financialPosting.post).toHaveBeenCalledOnce();
  });

  it('rejects reuse of an electronic supplier payment reference', async () => {
    const ctx = setup();
    const voucher = { ...ctx.voucherDoc, divisionId: String(ctx.divisionId), supplierId: String(ctx.voucherDoc.supplierId), save: vi.fn() };
    ctx.inwardVoucherModel.find.mockReturnValue(query([voucher]));
    ctx.yardPurchasePaymentModel.findOne.mockImplementation((filter: Record<string, unknown>) => query(filter.$or ? { _id: oid() } : null));
    await expect(ctx.service.recordYardPurchasePayment({
      divisionId: String(ctx.divisionId), paymentRequestId: '523e4567-e89b-42d3-a456-426614174000', paymentMethod: 'UPI_INSTANT',
      reconciliationReference: 'UPI-REF-ALREADY-USED',
      allocations: [{ purchaseVoucherId: String(voucher._id), amountPaise: 5000 }],
    }, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toThrow(/already attached to another supplier disbursement/);
    expect(ctx.yardPurchasePaymentModel.create).not.toHaveBeenCalled();
  });

  it('rejects a supplier profile from a different Service Location', async () => {
    const ctx = setup();
    const supplierId = oid();
    await expect(ctx.service.createInwardVoucher({ ...payload(ctx.productId, ctx.divisionId), supplierId: String(supplierId) }, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toThrow(/inactive or belongs to another Service Location/);
    expect(ctx.yardStockMovementModel.create).not.toHaveBeenCalled();
  });

  it('reports duplicate supplier identity rather than creating conflicting profiles', async () => {
    const ctx = setup();
    ctx.yardSupplierModel.create.mockRejectedValue({ code: 11000 });
    await expect(ctx.service.createYardSupplier({ divisionId: String(ctx.divisionId), name: 'Same Seller', phone: '9876543210', supplierType: 'INDIVIDUAL' }, { userId: String(ctx.userId), staffRole: 'YARD_MANAGER' })).rejects.toThrow(/already exists at this Service Location/);
    expect(ctx.yardSupplierModel.create).toHaveBeenCalledOnce();
  });
});
