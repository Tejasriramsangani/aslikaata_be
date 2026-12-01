import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

describe('Category → Product catalogue', () => {
  it('creates products directly under a category without subcategory lookups or writes', async () => {
    const category = { _id: '000000000000000000000001', isActive: true };
    const created = { _id: '000000000000000000000002', categoryId: category._id, name: 'Newspaper', code: 'NEWSPAPER' };
    const service: any = Object.create(CatalogService.prototype);
    service.categoryModel = { findById: vi.fn(async () => category) };
    service.productModel = {
      findOne: vi.fn(async () => null),
      create: vi.fn(async () => [created]),
    };
    service.transactionRunner = { runInTransaction: (work: (session: object) => unknown) => work({}) };
    service.recordCatalogAudit = vi.fn(async () => undefined);

    const result = await service.createProduct({
      categoryId: category._id,
      name: 'Newspaper',
      code: 'NEWSPAPER',
      pricingModel: 'FIXED_PER_KG',
    } as any, 'admin-user');

    expect(result).toBe(created);
    expect(service.productModel.create).toHaveBeenCalledWith([
      expect.objectContaining({ categoryId: category._id, code: 'NEWSPAPER' }),
    ], { session: expect.any(Object), ordered: true });
    expect(service.productModel.create.mock.calls[0][0][0]).not.toHaveProperty('subcategoryId');
    expect(service).not.toHaveProperty('subcategoryModel');
  });

  it('allows an inactive product under an inactive category, but rejects active products there', async () => {
    const productId = '000000000000000000000002';
    const categoryId = '000000000000000000000003';
    const updatedAt = new Date('2026-11-25T00:00:00.000Z');
    const product = { _id: productId, categoryId: '000000000000000000000004', name: 'Battery', description: '', imageUrl: null, isActive: true, updatedAt };
    const parent = { _id: categoryId, isActive: false, archivedAt: null };
    const service: any = Object.create(CatalogService.prototype);
    service.productModel = {
      findById: vi.fn(() => ({ session: vi.fn(async () => product) })),
      findOneAndUpdate: vi.fn(async () => ({ ...product, categoryId, isActive: false })),
    };
    service.categoryModel = { findById: vi.fn(() => ({ session: vi.fn(async () => parent) })) };
    service.transactionRunner = { runInTransaction: (work: (session: object) => unknown) => work({}) };
    service.recordCatalogAudit = vi.fn(async () => undefined);

    await expect(service.updateProduct(productId, {
      expectedUpdatedAt: updatedAt.toISOString(), categoryId, isActive: false,
    }, 'admin-user')).resolves.toMatchObject({ categoryId, isActive: false });
    expect(service.productModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: productId, updatedAt }, { $set: { categoryId, isActive: false } },
      { new: true, runValidators: true, session: expect.any(Object) },
    );
    expect(service.recordCatalogAudit).toHaveBeenCalledWith(
      'SCRAP_MATERIAL_UPDATED', 'scrapproducts', productId, 'admin-user',
      expect.objectContaining({ previous: expect.objectContaining({ categoryId: product.categoryId }), next: expect.objectContaining({ categoryId }) }),
      expect.any(Object),
    );

    service.productModel.findOneAndUpdate.mockClear();
    await expect(service.updateProduct(productId, {
      expectedUpdatedAt: updatedAt.toISOString(), categoryId, isActive: true,
    }, 'admin-user')).rejects.toBeInstanceOf(BadRequestException);
    expect(service.productModel.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
