import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ScrapTypesService } from './scrap-types.service.js';

const CAT_1 = '507f1f77bcf86cd799439001';
const PROD_1 = '507f1f77bcf86cd799439011';
const PROD_2 = '507f1f77bcf86cd799439012';
const PROD_3 = '507f1f77bcf86cd799439013';
const MISSING_PROD = '507f1f77bcf86cd799439099';

function makeService(products: Array<{ _id: string; name: string; code: string; archivedAt: Date | null }>) {
  const categoryModel = {
    find: vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([{ _id: CAT_1 }]) }) }),
  };
  const productModel = {
    find: vi.fn().mockImplementation((query: any) => {
      const ids: string[] = (query?._id?.$in || []).map(String);
      const matched = products.filter((p) => ids.includes(String(p._id)));
      return {
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(matched),
        }),
      };
    }),
  };
  return new ScrapTypesService(
    {} as any,
    categoryModel as any,
    productModel as any,
    {} as any,
    {} as any,
  );
}

describe('PROD-16 ScrapTypesService mapping validation', () => {
  it('deduplicates duplicate product IDs instead of failing validation', async () => {
    const service = makeService([
      { _id: PROD_1, name: 'Side by Side Fridge', code: 'SIDE_BY_SIDE_REFRIGERATOR', archivedAt: null },
      { _id: PROD_2, name: 'Double Door Fridge', code: 'DOUBLE_DOOR_REFRIGERATOR', archivedAt: null },
      { _id: PROD_3, name: 'Washing Machine', code: 'WASHING_MACHINE_SEMI_AUTOMATIC', archivedAt: null },
    ]);

    const result = await (service as any).validateCatalogueAssociations('PRODUCTS', [], [PROD_1, PROD_2, PROD_3, PROD_1]);
    expect(result).toEqual({
      mappedCategoryIds: [],
      mappedProductIds: [PROD_1, PROD_2, PROD_3],
    });
  });

  it('rejects archived product with actionable product name', async () => {
    const service = makeService([
      { _id: PROD_1, name: 'Old CRT Monitor', code: 'CRT_MONITOR', archivedAt: new Date() },
    ]);

    await expect(
      (service as any).validateCatalogueAssociations('PRODUCTS', [], [PROD_1]),
    ).rejects.toThrow(new BadRequestException('Selected product(s) have been archived: Old CRT Monitor. Remove them and try again.'));
  });

  it('rejects missing product ID with actionable message', async () => {
    const service = makeService([]);

    await expect(
      (service as any).validateCatalogueAssociations('PRODUCTS', [], [MISSING_PROD]),
    ).rejects.toThrow(new BadRequestException(`Selected product(s) no longer exist (${MISSING_PROD}). Refresh and try again.`));
  });

  it('supports INDEPENDENT, CATEGORIES, and HYBRID mapping modes', async () => {
    const service = makeService([
      { _id: PROD_1, name: 'Single Door Fridge', code: 'SINGLE_DOOR_REFRIGERATOR', archivedAt: null },
    ]);

    await expect((service as any).validateCatalogueAssociations('INDEPENDENT', [CAT_1], [PROD_1])).resolves.toEqual({
      mappedCategoryIds: [],
      mappedProductIds: [],
    });
    await expect((service as any).validateCatalogueAssociations('CATEGORIES', [CAT_1], [PROD_1])).resolves.toEqual({
      mappedCategoryIds: [CAT_1],
      mappedProductIds: [],
    });
    await expect((service as any).validateCatalogueAssociations('HYBRID', [CAT_1], [PROD_1])).resolves.toEqual({
      mappedCategoryIds: [CAT_1],
      mappedProductIds: [PROD_1],
    });
  });
});
