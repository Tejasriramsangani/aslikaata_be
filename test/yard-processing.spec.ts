import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { vi } from 'vitest';
import { YardInventoryService } from '../src/modules/operations/yard-inventory.service.js';

const location = '64b000000000000000000001';
const product = '64b000000000000000000002';
const category = '64b000000000000000000003';
const yard = '64b000000000000000000004';
const bin = '64b000000000000000000005';
const employee = '64b000000000000000000006';
const actor = { userId: '64b000000000000000000007', staffRole: 'YARD_MANAGER' };
const sourceProduct = { _id: product, name: 'Mixed Paper', categoryId: category, pricingModel: 'FIXED_PER_KG' };
const sourceCategory = { _id: category, name: 'Paper' };
const sourceBin = { _id: new Types.ObjectId(bin), divisionId: location, yardId: new Types.ObjectId(yard), code: 'A1', name: 'A1', isActive: true, authorizedStaffUserIds: [], allowedCategoryIds: [], allowedProductIds: [] };
const sourceYard = { _id: new Types.ObjectId(yard), divisionId: location, code: 'Y1', name: 'Main', isActive: true, authorizedStaffUserIds: [] };
const stockRow = { currentTonnageKg: 10, averageInwardCostPerKgRupees: 20 };

function query<T>(value: T) {
  const q = { session: () => q, lean: () => q, exec: async () => value };
  return q;
}

function harness() {
  const session = { id: 'atomic-session' };
  const createdBatches: Array<Record<string, unknown>> = [];
  const processingBatches = {
    findOne: vi.fn(() => query(null)),
    create: vi.fn(async (docs: Array<Record<string, unknown>>) => { const saved = { _id: new Types.ObjectId(), ...docs[0] }; createdBatches.push(saved); return [saved]; }),
  };
  const movements = { create: vi.fn(async (docs: Array<Record<string, unknown>>) => docs.map((doc) => ({ _id: new Types.ObjectId(), ...doc }))) };
  const stock = { findOne: vi.fn(() => query(stockRow)), updateOne: vi.fn(async () => ({ matchedCount: 1 })) };
  const service = Object.assign(Object.create(YardInventoryService.prototype), {
    processingBatches,
    movements,
    stock,
    bins: { findOne: vi.fn(() => query(sourceBin)) },
    yards: { findOne: vi.fn(() => query(sourceYard)) },
    employees: { findOne: vi.fn(() => query({ _id: new Types.ObjectId(employee), fullName: 'QA Worker' })) },
    categories: { findById: vi.fn(() => query(sourceCategory)) },
    activeDivision: vi.fn(async () => ({ _id: new Types.ObjectId(location), name: 'QA' })),
    products: {},
    audits: {},
    transactions: { runInTransaction: vi.fn((work: (session: object) => Promise<unknown>) => work(session)) },
    activeKgProduct: vi.fn(async () => sourceProduct),
    changeCapacity: vi.fn(async () => undefined),
    changeYardCapacity: vi.fn(async () => undefined),
    addBalance: vi.fn(async () => undefined),
    audit: vi.fn(async () => undefined),
  }) as YardInventoryService;
  return { service, processingBatches, movements, stock, createdBatches, session };
}

function batch(overrides: Record<string, unknown> = {}) {
  return {
    requestId: '64b00000-0000-4000-8000-000000000008', divisionId: location, batchCode: 'PROC-001', processType: 'SORTING', reason: 'Separate grades',
    responsibleEmployeeId: employee, inputs: [{ productId: product, binId: bin, stage: 'RAW_UNSORTED', quantityKg: 10 }],
    outputs: [{ productId: product, binId: bin, stage: 'SEGREGATED', quantityKg: 9.5 }], lossKg: 0.5, lossReason: 'Contaminated residue', processingExpensePaise: 10000,
    ...overrides,
  };
}

describe('Yard processing batch safety and valuation', () => {
  it('conserves physical mass and acquisition plus processing cost across outputs and documented loss', async () => {
    const ctx = harness();
    const saved = await ctx.service.createProcessingBatch(batch(), actor, { divisionId: new Types.ObjectId(location) }) as unknown as Record<string, unknown>;
    expect(saved.inputKg).toBe(10);
    expect(saved.outputKg).toBe(9.5);
    expect(saved.processingLossKg).toBe(0.5);
    expect(saved.inputAcquisitionCostPaise).toBe(20000);
    expect(saved.processingExpensePaise).toBe(10000);
    expect(Number(saved.outputInventoryValuePaise) + Number(saved.lossValuePaise)).toBe(30000);
    expect(ctx.stock.updateOne).toHaveBeenCalledTimes(1);
    expect(ctx.stock.updateOne).toHaveBeenCalledWith(expect.objectContaining({ currentTonnageKg: { $gte: 10 } }), expect.any(Object), { session: ctx.session });
    expect(ctx.service.addBalance).toHaveBeenCalledTimes(1);
    expect(ctx.movements.create).toHaveBeenCalledTimes(2);
    expect(ctx.processingBatches.create).toHaveBeenCalledWith(expect.any(Array), { session: ctx.session, ordered: true });
    expect(ctx.movements.create).toHaveBeenNthCalledWith(1, expect.any(Array), { session: ctx.session, ordered: true });
    expect(ctx.service.audit).toHaveBeenCalledWith(ctx.session, actor, 'YARD_PROCESSING_BATCH_COMPLETED', 'YardProcessingBatch', String(saved._id), expect.any(Object));
    expect(ctx.service.audit).toHaveBeenCalledTimes(1);
  });

  it('allocates cost across multiple material outputs with exact paise conservation', async () => {
    const ctx = harness();
    const saved = await ctx.service.createProcessingBatch(batch({ outputs: [
      { productId: product, binId: bin, stage: 'SEGREGATED', quantityKg: 6 },
      { productId: product, binId: bin, stage: 'PROCESSED_GRADED', quantityKg: 3.5 },
    ] }), actor, { divisionId: new Types.ObjectId(location) }) as unknown as Record<string, unknown>;
    const outputs = saved.outputs as Array<Record<string, unknown>>;
    expect(outputs.map((line) => line.inventoryValuePaise)).toEqual([18000, 10500]);
    expect(Number(saved.inputAcquisitionCostPaise) + Number(saved.processingExpensePaise)).toBe(Number(saved.outputInventoryValuePaise) + Number(saved.lossValuePaise));
    expect(ctx.service.addBalance).toHaveBeenCalledTimes(2);
    expect(ctx.service.addBalance).toHaveBeenNthCalledWith(1, expect.anything(), location, yard, bin, 'A1', product, expect.anything(), expect.anything(), 'SEGREGATED', 6, 3000, 18000, [expect.objectContaining({ ageKnown: false, remainingGrams: 6000, sourceType: 'PROCESSING_OUTPUT' })]);
    expect(saved.lossAgeAllocations).toEqual([expect.objectContaining({ ageKnown: false, remainingGrams: 500 })]);
  });

  it('rejects an unreconciled mass balance before starting a transaction', async () => {
    const ctx = harness();
    await expect(ctx.service.createProcessingBatch(batch({ lossKg: 0.25 }), actor, { divisionId: new Types.ObjectId(location) })).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.service.transactions.runInTransaction).not.toHaveBeenCalled();
  });

  it('requires a reason for physical processing loss', async () => {
    const ctx = harness();
    await expect(ctx.service.createProcessingBatch(batch({ lossReason: '' }), actor, { divisionId: new Types.ObjectId(location) })).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.service.transactions.runInTransaction).not.toHaveBeenCalled();
  });

  it('rejects cross-Service Location input bins and insufficient stock', async () => {
    const ctx = harness();
    await expect(ctx.service.createProcessingBatch(batch(), actor, { divisionId: new Types.ObjectId('64b000000000000000000099') })).rejects.toBeInstanceOf(ForbiddenException);
    vi.mocked(ctx.service.stock.updateOne).mockResolvedValueOnce({ matchedCount: 0 } as never);
    await expect(ctx.service.createProcessingBatch(batch(), actor, { divisionId: new Types.ObjectId(location) })).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a Yard Manager not authorized for the selected yard or bin', async () => {
    const ctx = harness();
    vi.mocked(ctx.service.bins.findOne).mockReturnValueOnce(query({ ...sourceBin, authorizedStaffUserIds: ['64b000000000000000000099'] }) as never);
    await expect(ctx.service.createProcessingBatch(batch(), actor, { divisionId: new Types.ObjectId(location) })).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.stock.updateOne).not.toHaveBeenCalled();
  });

  it('rejects PCS products even when a caller attempts to submit kilogram quantities', async () => {
    const ctx = harness();
    vi.mocked(ctx.service.activeKgProduct).mockRejectedValueOnce(new BadRequestException('PCS processing disabled'));
    await expect(ctx.service.createProcessingBatch(batch(), actor, { divisionId: new Types.ObjectId(location) })).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.processingBatches.create).not.toHaveBeenCalled();
  });

  it('does not write a second batch when a completed idempotent request is retried by its actor', async () => {
    const ctx = harness();
    const first = await ctx.service.createProcessingBatch(batch(), actor, { divisionId: new Types.ObjectId(location) }) as unknown as Record<string, unknown>;
    const stored = ctx.createdBatches[0];
    vi.mocked(ctx.processingBatches.findOne).mockReturnValueOnce(query(stored) as never);
    const retry = await ctx.service.createProcessingBatch(batch(), actor, { divisionId: new Types.ObjectId(location) }) as unknown as Record<string, unknown>;
    expect(String(retry._id)).toBe(String(first._id));
    expect(ctx.processingBatches.create).toHaveBeenCalledTimes(1);
  });

  it('aborts the whole workflow when the database cannot provide transactional execution', async () => {
    const ctx = harness();
    vi.mocked(ctx.service.transactions.runInTransaction).mockRejectedValueOnce(new Error('transaction unavailable'));
    await expect(ctx.service.createProcessingBatch(batch(), actor, { divisionId: new Types.ObjectId(location) })).rejects.toThrow('transaction unavailable');
    expect(ctx.createdBatches).toHaveLength(0);
    expect(ctx.movements.create).not.toHaveBeenCalled();
  });
});
