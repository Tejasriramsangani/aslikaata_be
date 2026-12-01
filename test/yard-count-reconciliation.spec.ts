import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { vi } from 'vitest';
import { YardInventoryService } from '../src/modules/operations/yard-inventory.service.js';

const divisionId = '64b000000000000000000001';
const sessionId = '64b000000000000000000002';
const binId = '64b000000000000000000003';
const yardId = '64b000000000000000000004';
const productId = '64b000000000000000000005';
const actor = { userId: '64b000000000000000000006', staffRole: 'YARD_MANAGER' };
const dbSession = { id: 'inventory-count-transaction' };

function query<T>(value: T) {
  const result = { session: () => result, lean: () => result, exec: async () => value };
  return result;
}

function harness(status = 'SUBMITTED', approvalRequired = false) {
  const countedKg = approvalRequired ? 10.5 : 10;
  const varianceKg = countedKg - 10;
  const varianceValuePaise = Math.round(varianceKg * 2000);
  const line = { movementRequestId: '64b00000-0000-4000-8000-000000000007', lineKey: `${productId}:RAW_UNSORTED`, productId, categoryId: productId, classification: 'RAW_UNSORTED', expectedKg: 10, countedKg, varianceKg, varianceValuePaise, costBasisPaisePerKg: 2000 };
  const count = { _id: new Types.ObjectId(sessionId), divisionId: new Types.ObjectId(divisionId), yardId: new Types.ObjectId(yardId), binId: new Types.ObjectId(binId), sessionCode: 'CNT-TEST', status, approvalRequired, expectedTotalKg: 10, countedTotalKg: countedKg, varianceKg, varianceValuePaise, countNotes: 'Counted by QA', lines: [line], save: vi.fn(async () => undefined) };
  const countSessions = { find: vi.fn(() => ({ sort: () => ({ skip: () => ({ limit: () => ({ lean: () => Promise.resolve([]) }) }) }) })), countDocuments: vi.fn(async () => 0), findOne: vi.fn(() => query(count)), create: vi.fn(async (docs: Array<Record<string, unknown>>) => docs) };
  const service = Object.assign(Object.create(YardInventoryService.prototype), {
    countSessions,
    bins: { findOne: vi.fn(() => query({ _id: binId, yardId, isActive: true, authorizedStaffUserIds: [] })), find: vi.fn(() => query([])), updateMany: vi.fn(async () => ({ matchedCount: 1 })) },
    yards: { findOne: vi.fn(() => query({ _id: yardId, isActive: true, authorizedStaffUserIds: [] })) },
    movements: { aggregate: vi.fn(() => ({ exec: async () => [{ _id: { type: 'BIN_TRANSFER', direction: null }, quantityKg: 4, count: 1 }, { _id: { type: 'PURCHASE_INWARD', direction: null }, quantityKg: 8, count: 2 }] })), countDocuments: vi.fn(() => ({ exec: async () => 3 })) },
    stock: { findOne: vi.fn(() => query({ currentTonnageKg: 10 })), aggregate: vi.fn(() => ({ exec: async () => [{ quantityKg: 20, valuePaise: 30000 }] })) },
    inwardVouchers: { aggregate: vi.fn(() => ({ exec: async () => [] })) },
    purchasePayments: { aggregate: vi.fn(() => ({ exec: async () => [] })) },
    yardSales: { aggregate: vi.fn(() => ({ exec: async () => [] })) },
    salePayments: { aggregate: vi.fn(() => ({ exec: async () => [] })) },
    openingBaselines: { findOne: vi.fn(() => query(null)), create: vi.fn(async (docs: Array<Record<string, unknown>>) => docs.map((doc) => ({ ...doc, _id: new Types.ObjectId() }))) },
    processingBatches: { aggregate: vi.fn(() => ({ exec: async () => [{ inputKg: 5, outputKg: 4.5, lossKg: 0.5, expensePaise: 1000 }] })) },
    transactions: { runInTransaction: vi.fn((work: (session: typeof dbSession) => Promise<unknown>) => work(dbSession)) },
    applyMovement: vi.fn(async () => undefined), audit: vi.fn(async () => undefined),
  }) as YardInventoryService;
  return { service, count, line, countSessions };
}

describe('Yard physical count approval and reporting', () => {
  it('calculates mass and acquisition-value variances and escalates significant differences', async () => {
    const ctx = harness('DRAFT');
    const submitted = await ctx.service.submitCountSession(sessionId, { counts: [{ lineKey: ctx.line.lineKey, countedKg: 12 }], notes: 'Investigation note' }, actor, { divisionId: new Types.ObjectId(divisionId) }) as unknown as Record<string, unknown>;
    expect(submitted.varianceKg).toBe(2);
    expect(submitted.varianceValuePaise).toBe(4000);
    expect(submitted.approvalRequired).toBe(true);
    expect(submitted.status).toBe('SUBMITTED');
    expect(ctx.count.save).toHaveBeenCalledWith({ session: dbSession });
  });

  it('prevents Yard Manager self-approval for a significant variance', async () => {
    const ctx = harness('SUBMITTED', true);
    await expect(ctx.service.approveCountSession(sessionId, 'Reviewed', actor, { divisionId: new Types.ObjectId(divisionId) })).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.countSessions.findOne).not.toHaveBeenCalled();
  });

  it('requires approval before finalizing a significant count adjustment', async () => {
    const ctx = harness('SUBMITTED', true);
    await expect(ctx.service.finalizeCountSession(sessionId, actor, { divisionId: new Types.ObjectId(divisionId) })).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.service.applyMovement).not.toHaveBeenCalled();
  });

  it('reuses the existing COUNT_RECONCILIATION movement inside the same transaction when finalized', async () => {
    const ctx = harness('SUBMITTED', false);
    ctx.line.countedKg = 10.5;
    ctx.line.varianceKg = 0.5;
    await ctx.service.finalizeCountSession(sessionId, actor, { divisionId: new Types.ObjectId(divisionId) });
    expect(ctx.service.applyMovement).toHaveBeenCalledWith(expect.objectContaining({ movementType: 'COUNT_RECONCILIATION', countedQuantityKg: 10.5 }), actor, dbSession);
    expect(ctx.count.status).toBe('FINALIZED');
    expect(ctx.count.save).toHaveBeenCalledWith({ session: dbSession });
  });

  it('keeps internal transfers separate from purchase movements and flags unavailable legacy opening stock', async () => {
    const ctx = harness();
    const report = await ctx.service.movementReport({ divisionId: new Types.ObjectId(divisionId) }, { from: '2026-11-01', to: '2026-11-23' });
    expect(report.flows.purchasedInwardKg).toBe(8);
    expect(report.flows.internalTransferKg).toBe(4);
    expect(report.current.closingStockKg).toBe(20);
    expect(report.opening.stockKg).toBeNull();
    expect(report.opening.status).toBe('UNVERIFIED_LEGACY_BASELINE');
  });

  it('includes persisted purchase, sale, outstanding and payment status aggregates in the report', async () => {
    const ctx = harness();
    (ctx.service as unknown as { inwardVouchers: { aggregate: ReturnType<typeof vi.fn> } }).inwardVouchers.aggregate.mockReturnValue({ exec: async () => [{ purchaseCount: 2, purchaseValuePaise: 50000, outstandingPayablePaise: 12000, pendingReconciliationPaise: 3000 }] });
    (ctx.service as unknown as { yardSales: { aggregate: ReturnType<typeof vi.fn> } }).yardSales.aggregate.mockReturnValue({ exec: async () => [{ confirmedSales: 1, salesValuePaise: 80000, outstandingReceivablePaise: 10000, costOfGoodsSoldPaise: 50000, grossMarginPaise: 30000 }] });
    (ctx.service as unknown as { salePayments: { aggregate: ReturnType<typeof vi.fn> } }).salePayments.aggregate.mockReturnValue({ exec: async () => [{ _id: 'PENDING_RECONCILIATION', amountPaise: 10000, count: 1 }] });
    const report = await ctx.service.movementReport({ divisionId: new Types.ObjectId(divisionId) }, { from: '2026-11-01', to: '2026-11-23' });
    expect(report.finance.purchases.purchaseValuePaise).toBe(50000);
    expect(report.finance.purchases.outstandingPayablePaise).toBe(12000);
    expect(report.finance.sales.costOfGoodsSoldPaise).toBe(50000);
    expect(report.finance.sales.grossMarginPaise).toBe(30000);
    expect(report.finance.salePayments.PENDING_RECONCILIATION.amountPaise).toBe(10000);
  });

  it('reconciles certified opening and period closing balances from ledger deltas without reapplying stock', async () => {
    const ctx = harness();
    const baseline = { _id: new Types.ObjectId(), effectiveAt: new Date('2026-01-01T00:00:00.000Z'), baselineCode: 'BASE-TEST', lineCount: 1, totalQuantityKg: 10, totalAcquisitionValuePaise: 20000, lines: [{ productId, categoryId: productId, yardId, binId, classification: 'RAW_UNSORTED', quantityKg: 10, acquisitionValuePaise: 20000 }] };
    (ctx.service as unknown as { openingBaselines: { findOne: ReturnType<typeof vi.fn> } }).openingBaselines.findOne.mockReturnValue(query(baseline));
    const movementAggregate = (ctx.service as unknown as { movements: { aggregate: ReturnType<typeof vi.fn> } }).movements.aggregate;
    movementAggregate.mockImplementation((pipeline: Array<Record<string, unknown>>) => {
      const isDelta = '$addFields' in (pipeline[1] || {});
      return { exec: async () => isDelta ? (movementAggregate.mock.calls.filter((call: unknown[]) => '$addFields' in ((call[0] as Array<Record<string, unknown>>)[1] || {})).length === 1 ? [{ quantityKg: 2, valuePaise: 2000 }] : [{ quantityKg: -1, valuePaise: -1000 }]) : [] };
    });
    const report = await ctx.service.movementReport({ divisionId: new Types.ObjectId(divisionId) }, { from: '2026-02-01', to: '2026-02-28' });
    expect(report.opening).toMatchObject({ stockKg: 12, acquisitionValuePaise: 22000, status: 'CERTIFIED_BASELINE' });
    expect(report.periodClosing).toMatchObject({ stockKg: 11, acquisitionValuePaise: 21000 });
    expect(ctx.service.applyMovement).not.toHaveBeenCalled();
  });

  it('returns grouped inventory, movement and confirmed-sale data with independent units and amounts', async () => {
    const ctx = harness();
    (ctx.service as unknown as { stock: { aggregate: ReturnType<typeof vi.fn> } }).stock.aggregate.mockImplementation((pipeline: Array<Record<string, unknown>>) => {
      const aging = JSON.stringify(pipeline).includes('$dateDiff');
      return { exec: async () => aging
        ? [{ rows: [{ dimensionName: 'Paper', ageBucket: '31-60', quantityKg: 12.5, estimatedAcquisitionValuePaise: 250000 }], count: [{ total: 1 }], totals: [{ quantityKg: 12.5, estimatedAcquisitionValuePaise: 250000 }] }]
        : [{ rows: [{ dimensionName: 'Paper', quantityKg: 12.5, acquisitionValuePaise: 250000 }], count: [{ total: 1 }], totals: [{ quantityKg: 12.5, acquisitionValuePaise: 250000 }] }] };
    });
    (ctx.service as unknown as { movements: { aggregate: ReturnType<typeof vi.fn> } }).movements.aggregate.mockReturnValue({ exec: async () => [{ rows: [{ dimensionName: 'Paper', movementType: 'PURCHASE_INWARD', quantityKg: 12.5, valuePaise: 250000, count: 1 }], count: [{ total: 1 }], totals: [{ quantityKg: 12.5, valuePaise: 250000, count: 1 }] }] });
    (ctx.service as unknown as { yardSales: { aggregate: ReturnType<typeof vi.fn> } }).yardSales.aggregate.mockReturnValue({ exec: async () => [{ rows: [{ dimensionName: 'Paper', quantityKg: 2, salesPaise: 60000, cogsPaise: 40000, marginPaise: 20000 }], count: [{ total: 1 }], totals: [{ quantityKg: 2, salesPaise: 60000, cogsPaise: 40000, marginPaise: 20000, lineCount: 1 }] }] });
    const report = await ctx.service.detailedInventoryReport({ divisionId: new Types.ObjectId(divisionId) }, { groupBy: 'category', from: '2026-11-01', to: '2026-11-23' });
    expect(report.groupBy).toBe('category');
    expect(report.currentStock.rows[0].quantityKg).toBe(12.5);
    expect(report.movements.rows[0].movementType).toBe('PURCHASE_INWARD');
    expect(report.confirmedSales.rows[0].cogsPaise).toBe(40000);
    expect(report.confirmedSales.totals).toMatchObject({ quantityKg: 2, salesPaise: 60000, cogsPaise: 40000, marginPaise: 20000 });
    expect(report.stockAging.rows[0]).toMatchObject({ ageBucket: '31-60', quantityKg: 12.5, estimatedAcquisitionValuePaise: 250000 });
    expect(report.agingValuationBasis).toContain('weighted-average cost');
  });

  it('exports filtered grouped rows as escaped CSV and caps oversized exports', async () => {
    const ctx = harness();
    const detail = vi.fn();
    (ctx.service as unknown as { detailedInventoryReport: typeof detail }).detailedInventoryReport = detail;
    detail.mockResolvedValue({ currentStock: { rows: [{ dimensionName: 'Paper, "mixed"', quantityKg: 2, acquisitionValuePaise: 200 }], total: 1, totals: { quantityKg: 2, acquisitionValuePaise: 200 } }, movements: { rows: [], total: 0, totals: {} }, confirmedSales: { rows: [], total: 0, totals: {} }, stockAging: { rows: [{ dimensionName: 'Paper', ageBucket: '0-30', quantityKg: 2, estimatedAcquisitionValuePaise: 200 }], total: 1, totals: { quantityKg: 2, estimatedAcquisitionValuePaise: 200 } } });
    const csv = await ctx.service.inventoryReportCsv({ divisionId: new Types.ObjectId(divisionId) }, { dataset: 'stock', groupBy: 'product' });
    expect(csv).toContain('"Paper, ""mixed"""');
    expect(csv).toContain('\r\n"TOTAL","2","200"');
    expect(detail).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ page: 1, limit: 5000 }));
    const agingCsv = await ctx.service.inventoryReportCsv({ divisionId: new Types.ObjectId(divisionId) }, { dataset: 'aging', groupBy: 'product' });
    expect(agingCsv).toContain('"0-30"');
    expect(agingCsv).toContain('"TOTAL"');
    detail.mockResolvedValue({ currentStock: { rows: [], total: 5001, totals: {} }, movements: { rows: [], total: 0, totals: {} }, confirmedSales: { rows: [], total: 0, totals: {} } });
    await expect(ctx.service.inventoryReportCsv({ divisionId: new Types.ObjectId(divisionId) }, { dataset: 'stock' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('certifies one audited baseline without changing stock balances and prevents a second baseline', async () => {
    const ctx = harness();
    const service = ctx.service as unknown as Record<string, unknown>;
    const division = new Types.ObjectId(divisionId);
    const bin = { _id: new Types.ObjectId(binId), yardId: new Types.ObjectId(yardId), code: 'B-1' };
    const yard = { _id: new Types.ObjectId(yardId), code: 'Y-1' };
    Object.assign(service, {
      activeDivision: vi.fn(async () => ({ _id: division })),
      stock: { ...service.stock as object, find: vi.fn(() => query([{ divisionId: division, productId: new Types.ObjectId(productId), categoryId: new Types.ObjectId(productId), productName: 'Paper', categoryName: 'Paper', yardId: yard._id, binId: bin._id, stage: 'RAW_UNSORTED', currentTonnageKg: 1.234, averageInwardCostPerKgRupees: 1.23 }])) },
      bins: { ...service.bins as object, updateMany: vi.fn(async () => ({ matchedCount: 1 })), find: vi.fn(() => query([bin])) },
      yards: { ...service.yards as object, find: vi.fn(() => query([yard])) },
      audit: vi.fn(async () => undefined),
    });
    const requestId = '64b00000-0000-4000-8000-000000000008';
    const saved = await ctx.service.createOpeningBaseline({ divisionId, requestId, reason: 'Initial verified stock count' }, { ...actor, staffRole: 'ACCOUNTANT' }, { divisionId: new Types.ObjectId(divisionId) });
    const baselineModel = (service.openingBaselines as { findOne: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> });
    baselineModel.findOne.mockReturnValue(query(saved));
    const retried = await ctx.service.createOpeningBaseline({ divisionId, requestId, reason: 'Initial verified stock count' }, { ...actor, staffRole: 'ACCOUNTANT' }, { divisionId: new Types.ObjectId(divisionId) });
    expect(String(retried._id)).toBe(String(saved._id));
    expect(baselineModel.create).toHaveBeenCalledTimes(1);
    baselineModel.findOne.mockImplementation((filter: Record<string, unknown>) => query(filter.requestId ? (filter.requestId === requestId ? saved : null) : saved));
    await expect(ctx.service.createOpeningBaseline({ divisionId, requestId: '64b00000-0000-4000-8000-000000000009', reason: 'Second baseline' }, { ...actor, staffRole: 'ACCOUNTANT' }, { divisionId: new Types.ObjectId(divisionId) })).rejects.toBeInstanceOf(ConflictException);
    expect(saved.totalQuantityKg).toBe(1.234);
    expect(saved.totalAcquisitionValuePaise).toBe(152);
    expect(saved.lines[0].ageStatus).toBe('UNKNOWN_LEGACY_AGE');
    expect((service.audit as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith(dbSession, expect.objectContaining({ staffRole: 'ACCOUNTANT' }), 'YARD_OPENING_BASELINE_CERTIFIED', 'YardOpeningBalanceBaseline', expect.any(String), expect.objectContaining({ stockWasModified: false }));
    expect((service.bins as { updateMany: ReturnType<typeof vi.fn> }).updateMany).toHaveBeenCalledWith({ divisionId }, { $inc: { inventoryVersion: 1 } }, { session: dbSession });
  });

  it('denies baseline certification to Yard Managers and rejects an out-of-location request', async () => {
    const ctx = harness();
    await expect(ctx.service.createOpeningBaseline({ divisionId, requestId: '64b00000-0000-4000-8000-000000000008', reason: 'No permission' }, actor, { divisionId: new Types.ObjectId(divisionId) })).rejects.toBeInstanceOf(ForbiddenException);
    Object.assign(ctx.service as unknown as Record<string, unknown>, { activeDivision: vi.fn(async () => ({ _id: new Types.ObjectId(divisionId) })) });
    await expect(ctx.service.createOpeningBaseline({ divisionId, requestId: '64b00000-0000-4000-8000-000000000008', reason: 'Check location' }, { ...actor, staffRole: 'ACCOUNTANT' }, { divisionId: new Types.ObjectId('64b000000000000000000099') })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a finalization whose submitted session is no longer in an eligible state', async () => {
    const ctx = harness('DRAFT');
    await expect(ctx.service.finalizeCountSession(sessionId, actor, { divisionId: new Types.ObjectId(divisionId) })).rejects.toBeInstanceOf(ConflictException);
    expect(ctx.service.applyMovement).not.toHaveBeenCalled();
  });
});
