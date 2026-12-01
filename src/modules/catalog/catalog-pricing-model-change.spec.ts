import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from './catalog.service.js';

type PricingModel = 'FIXED_PER_KG' | 'FIXED_PER_PIECE' | 'RANGE_PER_PIECE';

const productId = '64b000000000000000000001';
const rateId = '64b000000000000000000002';
const updatedAt = new Date('2026-11-01T00:00:00.000Z');

function fixture(from: PricingModel, hasActivePickup = false) {
  const product: any = { _id: productId, categoryId: '64b000000000000000000003', name: 'Test material', code: 'TEST_MATERIAL', description: '', isActive: true, pricingModel: from, updatedAt };
  const currentRate: any = {
    _id: { toString: () => rateId }, productId, pricingModel: from,
    ratePerKg: from === 'FIXED_PER_KG' ? 1000 : null,
    ratePerPiece: from === 'FIXED_PER_PIECE' ? 1500 : null,
    minimumPerPiece: from === 'RANGE_PER_PIECE' ? 500 : null,
    maximumPerPiece: from === 'RANGE_PER_PIECE' ? 2500 : null,
    indicativeMinPerKgPaise: null, indicativeMaxPerKgPaise: null, save: vi.fn(async () => undefined),
  };
  let published: any;
  const productModel: any = {
    findById: vi.fn(() => ({ session: async () => product })),
    findOneAndUpdate: vi.fn(async (_filter, update) => Object.assign(product, update.$set)),
  };
  const rateModel: any = {
    findOne: vi.fn(async () => currentRate),
    create: vi.fn(async ([record]) => { published = { ...record, _id: { toString: () => '64b000000000000000000004' } }; return [published]; }),
  };
  const pickupModel: any = { exists: vi.fn(() => ({ session: async () => hasActivePickup ? { _id: '64b000000000000000000005' } : null })) };
  const transactionRunner: any = { runInTransaction: async (work: (session: object) => Promise<unknown>) => work({}) };
  const service = new CatalogService({} as any, productModel, rateModel, {} as any, {} as any, {} as any, transactionRunner, undefined, pickupModel);
  return { service, product, currentRate, productModel, rateModel, pickupModel, getPublished: () => published };
}

const transitions: Array<[PricingModel, PricingModel]> = [
  ['FIXED_PER_KG', 'FIXED_PER_PIECE'],
  ['FIXED_PER_KG', 'RANGE_PER_PIECE'],
  ['FIXED_PER_PIECE', 'FIXED_PER_KG'],
  ['FIXED_PER_PIECE', 'RANGE_PER_PIECE'],
  ['RANGE_PER_PIECE', 'FIXED_PER_KG'],
  ['RANGE_PER_PIECE', 'FIXED_PER_PIECE'],
];

describe('catalog pricing model changes', () => {
  it.each(transitions)('%s to %s publishes a compatible rate and changes the product atomically', async (from, to) => {
    const f = fixture(from);
    const historicalPurchase = { pricingModel: from, appliedUnitRatePaise: 875, pieceCount: 2, netWeightGrams: 1200 };
    const beforePurchase = structuredClone(historicalPurchase);
    const rates = to === 'FIXED_PER_KG' ? { ratePerKg: 2100 }
      : to === 'FIXED_PER_PIECE' ? { ratePerPiece: 3200 }
        : { minimumPerPiece: 1800, maximumPerPiece: 4500 };

    await f.service.updateProduct(productId, {
      expectedUpdatedAt: updatedAt.toISOString(), pricingModel: to, expectedRateId: rateId,
      pricingChangeReason: 'prospective pricing model update', ...rates,
    }, '64b000000000000000000006');

    expect(f.product.pricingModel).toBe(to);
    expect(f.getPublished().pricingModel).toBe(to);
    expect(f.getPublished().previousRateSnapshot.pricingModel).toBe(from);
    expect(f.currentRate.save).toHaveBeenCalledTimes(1);
    expect(historicalPurchase).toEqual(beforePurchase);
    expect(f.getPublished()).toMatchObject(rates);
    if (to !== 'FIXED_PER_KG') expect(f.getPublished().ratePerKg).toBeNull();
    if (to === 'FIXED_PER_KG') expect(f.getPublished().ratePerPiece).toBeNull();
  });

  it('blocks a model change while an active pickup references the product', async () => {
    const f = fixture('FIXED_PER_KG', true);
    await expect(f.service.updateProduct(productId, {
      expectedUpdatedAt: updatedAt.toISOString(), pricingModel: 'FIXED_PER_PIECE', expectedRateId: rateId,
      ratePerPiece: 3200, pricingChangeReason: 'prospective pricing model update',
    }, '64b000000000000000000006')).rejects.toThrow('active pickup');
    expect(f.rateModel.create).not.toHaveBeenCalled();
    expect(f.product.pricingModel).toBe('FIXED_PER_KG');
  });
});
