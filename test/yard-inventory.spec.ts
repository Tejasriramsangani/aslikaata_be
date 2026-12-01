import { ForbiddenException } from '@nestjs/common';
import { vi } from 'vitest';
import { Types } from 'mongoose';
import { YardInventoryService } from '../src/modules/operations/yard-inventory.service.js';

const LOCATION = '64b000000000000000000001';
const PRODUCT = '64b000000000000000000002';
const CATEGORY = '64b000000000000000000003';
const YARD = '64b000000000000000000004';
const BIN_A = '64b000000000000000000005';
const BIN_B = '64b000000000000000000006';
const REQUEST = '64b00000-0000-4000-8000-000000000007';
const actor = { userId: '64b000000000000000000008', staffRole: 'YARD_MANAGER' };

function query<T>(value: T) {
  const q = {
    session: () => q,
    lean: () => q,
    exec: async () => value,
  };
  return q;
}

function harness() {
  let persisted: Record<string, unknown> | null = null;
  let sourceBalance: Record<string, unknown> | null = { currentTonnageKg: 5, averageInwardCostPerKgRupees: 20 };
  const stockUpdate = vi.fn(async () => ({ matchedCount: sourceBalance ? 1 : 0 }));
  const addBalance = vi.fn(async () => undefined);
  const audit = vi.fn(async () => undefined);
  const movements = {
    findOne: vi.fn(() => query(persisted)),
    create: vi.fn(async (docs: Record<string, unknown>[]) => { persisted = { _id: '64b000000000000000000009', ...docs[0] }; return [persisted]; }),
  };
  const bins = {
    updateOne: vi.fn(async () => ({ matchedCount: 1 })),
  };
  const stock = {
    findOne: vi.fn(() => query(sourceBalance)),
    updateOne: stockUpdate,
  };
  const yards = {
    findById: vi.fn(() => query({ _id: YARD, currentKg: 5, capacityKg: 100 })),
    updateOne: vi.fn(async () => ({ matchedCount: 1 })),
  };
  const product = { _id: PRODUCT, name: 'Newspaper', categoryId: CATEGORY, pricingModel: 'FIXED_PER_KG' };
  const products = { findById: vi.fn(() => query(product)) };
  const activeBin = vi.fn(async (id: string) => ({ _id: id, divisionId: LOCATION, yardId: YARD, code: id === BIN_A ? 'A' : 'B', name: id === BIN_A ? 'A' : 'B', currentKg: 5, capacityKg: 50, authorizedStaffUserIds: [], allowedCategoryIds: [], allowedProductIds: [] }));
  const category = { _id: CATEGORY, name: 'Paper' };
  const service = Object.assign(Object.create(YardInventoryService.prototype), {
    movements, bins, stock, yards,
    products,
    categories: { findById: vi.fn(() => query(category)) },
    transactions: { runInTransaction: vi.fn(async (work: (session: object) => Promise<unknown>) => work({ id: 'session' })) },
    activeDivision: vi.fn(async () => ({ _id: LOCATION, name: 'Central' })),
    activeBin,
    addBalance,
    audit,
  }) as YardInventoryService;
  return { service, movements, stock, stockUpdate, bins, addBalance, audit, products, activeBin, setSource: (value: Record<string, unknown> | null) => { sourceBalance = value; } };
}

type MovementInput = Parameters<YardInventoryService['applyMovement']>[0];
const move = (overrides: Partial<MovementInput> = {}): MovementInput => ({
  requestId: REQUEST, movementType: 'BIN_TRANSFER', divisionId: LOCATION, productId: PRODUCT,
  fromBinId: BIN_A, toBinId: BIN_B, quantityKg: 1.25, fromStage: 'RAW_UNSORTED', toStage: 'RAW_UNSORTED', reason: 'Reorganize paper stock',
  ...overrides,
});

describe('YardInventoryService stock movement ledger', () => {
  it('debits a source balance and records the destination credit in one transaction', async () => {
    const ctx = harness();
    const result = await ctx.service.applyMovement(move(), actor) as unknown as Record<string, unknown>;
    expect(ctx.stockUpdate).toHaveBeenCalledWith(expect.objectContaining({ currentTonnageKg: { $gte: 1.25 } }), { $inc: { currentTonnageKg: -1.25 }, $set: expect.any(Object) }, { session: { id: 'session' } });
    expect(ctx.addBalance).toHaveBeenCalledWith(expect.anything(), LOCATION, YARD, BIN_B, 'B', PRODUCT, expect.anything(), expect.anything(), 'RAW_UNSORTED', 1.25, 2000, undefined, [expect.objectContaining({ ageKnown: false, remainingGrams: 1250, sourceType: 'TRANSFER' })]);
    expect(result.movementType).toBe('BIN_TRANSFER');
    expect(result.ageAllocations).toEqual([expect.objectContaining({ ageKnown: false, remainingGrams: 1250 })]);
    expect(ctx.stockUpdate).toHaveBeenCalledWith(expect.anything(), { $inc: { currentTonnageKg: -1.25 }, $set: expect.objectContaining({ ageCohorts: [expect.objectContaining({ ageKnown: false, remainingGrams: 3750 })] }) }, { session: { id: 'session' } });
    expect(ctx.audit).toHaveBeenCalledTimes(1);
  });

  it('allocates only existing receiving stock into a capacity-checked bin', async () => {
    const ctx = harness();
    const result = await ctx.service.applyMovement(move({ movementType: 'BIN_ALLOCATION', fromBinId: undefined, toBinId: BIN_B }), actor) as unknown as Record<string, unknown>;
    expect(ctx.stockUpdate).toHaveBeenCalledTimes(1);
    expect(ctx.bins.updateOne).toHaveBeenCalledWith(expect.objectContaining({ _id: BIN_B, isActive: true }), { $inc: { currentKg: 1.25, inventoryVersion: 1 } }, { session: { id: 'session' } });
    expect(result.movementType).toBe('BIN_ALLOCATION');
  });

  it('records classification as a source-stage debit and a destination-stage credit', async () => {
    const ctx = harness();
    await ctx.service.applyMovement(move({ movementType: 'CLASSIFICATION_CHANGE', fromBinId: BIN_A, toBinId: BIN_A, fromStage: 'RAW_UNSORTED', toStage: 'SEGREGATED' }), actor);
    expect(ctx.stockUpdate).toHaveBeenCalledTimes(1);
    expect(ctx.addBalance).toHaveBeenCalledWith(expect.anything(), LOCATION, YARD, BIN_A, 'A', PRODUCT, expect.anything(), expect.anything(), 'SEGREGATED', 1.25, 2000, undefined, [expect.objectContaining({ ageKnown: false, remainingGrams: 1250, sourceType: 'TRANSFER' })]);
    expect(ctx.bins.updateOne).not.toHaveBeenCalled();
  });

  it('returns the same persisted movement for a retry and does not duplicate its ledger row', async () => {
    const ctx = harness();
    const first = await ctx.service.applyMovement(move(), actor);
    const retry = await ctx.service.applyMovement(move(), actor);
    expect(String((retry as { _id: string })._id)).toBe(String((first as { _id: string })._id));
    expect(ctx.movements.create).toHaveBeenCalledTimes(1);
    expect(ctx.stockUpdate).toHaveBeenCalledTimes(1);
  });

  it('rejects insufficient source stock without writing a movement', async () => {
    const ctx = harness();
    ctx.setSource(null);
    await expect(ctx.service.applyMovement(move(), actor)).rejects.toThrow(/Available source stock/);
    expect(ctx.movements.create).not.toHaveBeenCalled();
  });

  it('rejects a source debit that loses a concurrent balance race', async () => {
    const ctx = harness();
    ctx.stockUpdate.mockResolvedValueOnce({ matchedCount: 0 });
    await expect(ctx.service.applyMovement(move(), actor)).rejects.toThrow(/Insufficient stock/);
    expect(ctx.movements.create).not.toHaveBeenCalled();
  });

  it('propagates audit failures so the enclosing transaction aborts', async () => {
    const ctx = harness();
    const failure = new Error('audit unavailable');
    ctx.audit.mockRejectedValueOnce(failure);
    await expect(ctx.service.applyMovement(move(), actor)).rejects.toBe(failure);
  });

  it('rejects cross-location source stock for non-Super Admin actors', async () => {
    const ctx = harness();
    ctx.activeBin.mockImplementation(async (id: string) => ({ _id: id, divisionId: id === BIN_A ? '64b000000000000000000099' : LOCATION, yardId: YARD, code: id, name: id, currentKg: 5, capacityKg: 50, authorizedStaffUserIds: [], allowedCategoryIds: [], allowedProductIds: [] }));
    await expect(ctx.service.applyMovement(move({ movementType: 'YARD_TRANSFER', fromBinId: BIN_A }), actor)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not permit PCS catalog products in operational inventory', async () => {
    const ctx = harness();
    ctx.products.findById.mockReturnValueOnce(query({ _id: PRODUCT, name: 'Bottle', categoryId: CATEGORY, pricingModel: 'FIXED_PER_PIECE' }));
    await expect(ctx.service.applyMovement(move(), actor)).rejects.toThrow(/PCS stock movements are disabled/);
  });

  it('does not accept a movement shape that could debit and credit an ambiguous bin', async () => {
    const ctx = harness();
    await expect(ctx.service.applyMovement(move({ movementType: 'BIN_ALLOCATION', fromBinId: BIN_A }), actor)).rejects.toThrow(/Allocation requires/);
  });

  it('scopes cross-location transfer history to either participating Service Location', () => {
    const { service } = harness();
    const movementScope = (service as unknown as { movementScope: (scope: object) => Record<string, unknown> }).movementScope;
    const location = new Types.ObjectId(LOCATION);
    expect(movementScope({ divisionId: location })).toEqual({ $and: [{ $or: [{ divisionId: location }, { fromDivisionId: location }, { toDivisionId: location }] }] });
  });

  it('enforces explicit Yard Manager access lists while permitting the Super Admin', () => {
    const { service } = harness();
    const assertAccess = (service as unknown as { assertStaffAccess: (user: typeof actor, allowed: string[]) => void }).assertStaffAccess;
    expect(() => assertAccess(actor, ['64b000000000000000000010'])).toThrow(ForbiddenException);
    expect(() => assertAccess({ ...actor, staffRole: 'SUPER_ADMIN' }, ['64b000000000000000000010'])).not.toThrow();
  });
});
