import { describe, expect, it } from 'vitest';
import { priceItem } from '../src/modules/catalog/pricing.js';
import { model, Types } from 'mongoose';
import { ScrapRateSchema } from '../src/modules/catalog/schemas/scrap-rate.schema.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

const TestRate = model('CatalogPricingValidationRate', ScrapRateSchema);
const ids = { productId: new Types.ObjectId(), createdById: new Types.ObjectId() };

describe('unit-aware catalog pricing', () => {
  it('preserves the existing kilogram calculation', () => {
    expect(priceItem({ model: 'FIXED_PER_KG', netWeightGrams: 1250, ratePaise: 3000 }))
      .toEqual({ unit: 'KG', quantity: 1250, unitRatePaise: 3000, amountPaise: 3750 });
  });

  it('calculates piece value without treating pieces as kilograms', () => {
    expect(priceItem({ model: 'FIXED_PER_PIECE', pieceCount: 3, ratePaise: 25000 }))
      .toEqual({ unit: 'PIECE', quantity: 3, unitRatePaise: 25000, amountPaise: 75000 });
    expect(() => priceItem({ model: 'FIXED_PER_PIECE', netWeightGrams: 3000, ratePaise: 25000 })).toThrow();
  });

  it('requires an evaluated range rate and enforces its published bounds', () => {
    expect(priceItem({ model: 'RANGE_PER_PIECE', pieceCount: 2, minimumPaise: 10000, maximumPaise: 40000, evaluatedRatePaise: 27500 }).amountPaise).toBe(55000);
    expect(() => priceItem({ model: 'RANGE_PER_PIECE', pieceCount: 2, minimumPaise: 10000, maximumPaise: 40000 })).toThrow();
    expect(() => priceItem({ model: 'RANGE_PER_PIECE', pieceCount: 2, minimumPaise: 10000, maximumPaise: 40000, evaluatedRatePaise: 41000 })).toThrow();
  });

  it('rejects invalid persisted piece ranges before publishing', async () => {
    await expect(new TestRate({ ...ids, pricingModel: 'RANGE_PER_PIECE', minimumPerPiece: 40000, maximumPerPiece: 10000 }).validate()).rejects.toThrow();
    await expect(new TestRate({ ...ids, pricingModel: 'RANGE_PER_PIECE', minimumPerPiece: 10000, maximumPerPiece: 40000 }).validate()).resolves.toBeUndefined();
    await expect(new TestRate({ ...ids, pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 25000, ratePerKg: 25000 }).validate()).rejects.toThrow();
  });

  it('does not publish a piece product through the legacy kilogram endpoint', async () => {
    const service: any = Object.create(CatalogService.prototype);
    service.productModel = { findById: async () => ({ pricingModel: 'FIXED_PER_PIECE' }) };
    service.transactionRunner = { runInTransaction: () => { throw new Error('Transaction must not start'); } };
    await expect(service.setProductRate({ productId: ids.productId.toString(), ratePerKg: 25000 }, ids.createdById.toString()))
      .rejects.toThrow('kilogram rate endpoint');
  });

  it('builds product analytics only from completed historical line items', async () => {
    let pipeline: any[] = [];
    const service: any = Object.create(CatalogService.prototype);
    service.productModel = { exists: async () => ({ _id: ids.productId }) };
    service.pickupModel = { aggregate: async (stages: any[]) => { pipeline = stages; return [{ summary: [], items: [], total: [] }]; } };
    const result = await service.getCompletedProductTransactions(ids.productId.toString());
    expect(pipeline[0].$match.status).toBe('COMPLETED');
    expect(pipeline[1]).toEqual({ $unwind: '$items' });
    expect(pipeline.some((stage) => stage.$match?.['items.productId']?.toString() === ids.productId.toString())).toBe(true);
    expect(result.summary.totalPaidPaise).toBe(0);
    expect(result.summary.totalPieces).toBe(0);
  });

  it('scopes completed product history and keeps kilogram and piece averages separate', async () => {
    let pipeline: any[] = [];
    const service: any = Object.create(CatalogService.prototype);
    service.productModel = { exists: async () => ({ _id: ids.productId }) };
    service.pickupModel = { aggregate: async (stages: any[]) => {
      pipeline = stages;
      return [{ summary: [{ completedPickups: 2, uniqueCustomers: 2, totalWeightGrams: 2500,
        totalPieces: 3, totalPaidPaise: 102500, kgAmountPaise: 27500, pieceAmountPaise: 75000 }],
        byLocation: [{ serviceLocationId: ids.createdById.toString(), completedPickups: 2,
          totalWeightGrams: 2500, totalPieces: 3, totalPaidPaise: 102500 }], items: [], total: [{ count: 2 }] }];
    } };
    const result = await service.getCompletedProductTransactions(ids.productId.toString(), {
      q: 'AK-123', serviceLocationId: ids.createdById.toString(), sort: 'amountHigh',
      from: '2026-01-01T00:00:00.000Z', to: '2026-01-31T23:59:59.999Z',
    });
    const scopedFilter = pipeline.find((stage) => stage.$match?.divisionId);
    expect(scopedFilter.$match.divisionId.toString()).toBe(ids.createdById.toString());
    expect(scopedFilter.$match.$or.some((condition: any) => condition.pickupCode?.$regex === 'AK-123')).toBe(true);
    expect(pipeline.some((stage) => stage.$facet?.items?.[0]?.$sort?.['items.amount'] === -1)).toBe(true);
    expect(result.summary.averageRealizedRatePerKgPaise).toBe(11000);
    expect(result.summary.averageRealizedRatePerPiecePaise).toBe(25000);
    expect(result.serviceLocationBreakdown).toHaveLength(1);
    const summaryGroup = pipeline.find((stage) => stage.$facet?.summary)?.$facet.summary[0].$group;
    expect(JSON.stringify(summaryGroup.totalPieces)).toContain('PCS');
    expect(JSON.stringify(summaryGroup.pieceAmountPaise)).toContain('PIECE');
  });

  it('enforces an Admin account\'s assigned Service Location for product transactions', async () => {
    const pipeline: any[] = [];
    const service: any = Object.create(CatalogService.prototype);
    service.productModel = { exists: async () => ({ _id: ids.productId }) };
    service.adminCredentialModel = { findOne: () => ({ select: () => ({ lean: async () => ({ role: 'ADMIN', divisionId: ids.createdById, productAnalyticsRead: true }) }) }) };
    service.pickupModel = { aggregate: async (stages: any[]) => { pipeline.push(...stages); return [{}]; } };
    await expect(service.getCompletedProductTransactions(ids.productId.toString(), {}, ids.createdById.toString())).resolves.toBeDefined();
    expect(pipeline.find((stage) => stage.$match?.divisionId).$match.divisionId.toString()).toBe(ids.createdById.toString());
    await expect(service.getCompletedProductTransactions(ids.productId.toString(), { serviceLocationId: new Types.ObjectId().toString() }, ids.createdById.toString()))
      .rejects.toThrow('outside your assigned Service Location');
  });
});
