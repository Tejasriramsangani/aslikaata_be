import 'reflect-metadata';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ROLES_KEY, UserRole } from '../src/common/decorators/roles.decorator.js';
import { STAFF_ACCESS_KEY } from '../src/common/decorators/staff-access.decorator.js';
import { CatalogController } from '../src/modules/catalog/catalog.controller.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

const productId = '000000000000000000000101';
const rateId = '000000000000000000000201';
const categoryId = '000000000000000000000401';

describe('Scrap catalog and rate management', () => {
  it('keeps catalog reporting and mutations Super Admin-only', () => {
    const handlers = [
      CatalogController.prototype.listAdminMaterials,
      CatalogController.prototype.createCategory,
      CatalogController.prototype.updateCategory,
      CatalogController.prototype.createProduct,
      CatalogController.prototype.updateProduct,
      CatalogController.prototype.setProductRate,
      CatalogController.prototype.getAdminMaterialRateHistory,
    ];
    for (const handler of handlers) {
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN]);
      expect(Reflect.getMetadata(STAFF_ACCESS_KEY, handler)).toBeUndefined();
    }
  });

  it('returns bounded material rows and rejects unsafe directory inputs', async () => {
    const service: any = Object.create(CatalogService.prototype);
    service.productModel = { aggregate: vi.fn(async () => [{ items: [{ id: productId }], summary: [{ total: 1, active: 1, inactive: 0, unpriced: 0 }] }]) };
    service.categoryModel = { find: vi.fn(() => ({ select: vi.fn(() => ({ sort: vi.fn(() => ({ limit: vi.fn(() => ({ lean: vi.fn(async () => []) })) })) })) })) };

    await expect(service.listAdminMaterials({ page: '1', limit: '15', status: 'ACTIVE', sort: 'rate-high' })).resolves.toMatchObject({ total: 1, page: 1, limit: 15 });
    const pipeline = service.productModel.aggregate.mock.calls[0][0] as any[];
    expect(pipeline.some((stage) => stage.$lookup?.from === 'scraprates')).toBe(true);
    expect(pipeline.find((stage) => stage.$facet).$facet.items).toContainEqual({ $limit: 15 });

    await expect(service.listAdminMaterials({ limit: '51' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.listAdminMaterials({ status: 'DELETED' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a stale rate and writes the new immutable version plus audit in one transaction', async () => {
    const activeRate = {
      _id: { toString: () => rateId }, ratePerKg: 1200, marketBenchmarkRate: 0, marginDelta: 0, marginType: 'FLAT',
      effectiveTo: null, save: vi.fn(async () => undefined),
    };
    const newRate = { _id: { toString: () => '000000000000000000000202' }, ratePerKg: 1400 };
    const service: any = Object.create(CatalogService.prototype);
    service.productModel = { findById: vi.fn(async () => ({ _id: productId })) };
    service.rateModel = { findOne: vi.fn(async () => activeRate), create: vi.fn(async () => [newRate]) };
    service.auditLogModel = { create: vi.fn(async () => []) };
    service.transactionRunner = { runInTransaction: (work: (session: object) => unknown) => work({ isolated: true }) };

    await expect(service.setProductRate({ productId, expectedRateId: '000000000000000000000999', pricingUnit: 'KG', ratePerKg: 1400 }, '000000000000000000000301')).rejects.toBeInstanceOf(ConflictException);
    expect(activeRate.save).not.toHaveBeenCalled();

    await expect(service.setProductRate({ productId, expectedRateId: rateId, pricingUnit: 'KG', ratePerKg: 1400 }, '000000000000000000000301')).resolves.toBe(newRate);
    expect(activeRate.save).toHaveBeenCalledTimes(1);
    expect(service.rateModel.create).toHaveBeenCalledTimes(1);
    expect(service.auditLogModel.create).toHaveBeenCalledWith(
      [expect.objectContaining({ action: 'SCRAP_RATE_CHANGED', actorId: '000000000000000000000301', metadata: expect.objectContaining({ previous: expect.objectContaining({ ratePerKg: 1200 }), next: expect.objectContaining({ ratePerKg: 1400 }) }) })],
      { session: { isolated: true }, ordered: true },
    );
  });

  it('excludes products whose parent category is inactive from public selection', async () => {
    const sort = vi.fn(async () => []);
    const service: any = Object.create(CatalogService.prototype);
    service.categoryModel = { distinct: vi.fn(async () => ['active-category']) };
    service.productModel = { find: vi.fn(() => ({ sort })) };

    await service.listProducts(undefined, true);

    expect(service.categoryModel.distinct).toHaveBeenCalledWith('_id', { isActive: true });
    expect(service.productModel.find).toHaveBeenCalledWith({ isActive: true, categoryId: { $in: ['active-category'] } });
    expect(sort).toHaveBeenCalledWith({ displayOrder: 1, name: 1 });
  });

  it('rejects stale category edits before changing visibility', async () => {
    const category = {
      _id: categoryId, name: 'Paper', code: 'PAPER', iconUrl: null, emoji: '', displayOrder: 1,
      isActive: true, updatedAt: new Date('2026-11-17T08:00:00.000Z'),
    };
    const findOneAndUpdate = vi.fn();
    const service: any = Object.create(CatalogService.prototype);
    service.categoryModel = {
      findById: vi.fn(() => ({ session: vi.fn(async () => category) })),
      findOneAndUpdate,
    };
    service.transactionRunner = { runInTransaction: (work: (session: object) => unknown) => work({ isolated: true }) };

    await expect(service.updateCategory(categoryId, {
      expectedUpdatedAt: '2026-11-17T08:01:00.000Z', isActive: false,
    }, '000000000000000000000301')).rejects.toBeInstanceOf(ConflictException);
    expect(findOneAndUpdate).not.toHaveBeenCalled();
  });
});
