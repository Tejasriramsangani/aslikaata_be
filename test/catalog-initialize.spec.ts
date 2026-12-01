import { describe, expect, it } from 'vitest';
import { assertDevelopmentTarget, makePlan } from '../scripts/catalog-initialize.mjs';

describe('Category → Product staging initializer', () => {
  it('preserves archived products without creating a relationship conflict or reactivating them', () => {
    const proposal = {
      groups: [{ code: 'PAPER', proposedActive: true }],
      products: [{ category: { code: 'PAPER', proposedActive: true }, product: { code: 'WHITE_PAPER', proposedActive: true, pricingModel: 'FIXED_PER_KG' } }],
    };
    const plan = makePlan(proposal, {
      categories: [{ _id: 'category-id', code: 'PAPER', isActive: true }],
      products: [{ _id: 'product-id', code: 'WHITE_PAPER', categoryId: 'category-id', isActive: false, archivedAt: new Date() }],
    });
    expect(plan.conflicts).toEqual([]);
    expect(plan.products[0]).toMatchObject({ action: 'reuse', preserveArchive: true, existing: { isActive: false } });
  });

  it('plans category reassignment for existing products while keeping their product IDs', () => {
    const proposal = {
      groups: [{ code: 'NON_FERROUS', proposedActive: true }],
      products: [{ category: { code: 'NON_FERROUS', proposedActive: true }, product: { code: 'COPPER', proposedActive: true, pricingModel: 'FIXED_PER_KG' } }],
    };
    const existingProduct = { _id: 'same-product-id', code: 'COPPER', categoryId: 'old-category-id', isActive: true };
    const plan = makePlan(proposal, {
      categories: [
        { _id: 'old-category-id', code: 'METAL', isActive: true },
        { _id: 'new-category-id', code: 'NON_FERROUS', isActive: true },
      ],
      products: [existingProduct],
    });
    expect(plan.conflicts).toEqual([]);
    expect(plan.products[0]).toMatchObject({
      action: 'reuse', currentCategoryCode: 'METAL', reassignCategory: true,
      existing: { _id: 'same-product-id' },
    });
  });

  it('fails closed outside development or on a non-approved database name', () => {
    expect(() => assertDevelopmentTarget({ nodeEnv: 'production', uri: 'mongodb://localhost/aslikaata_staging' })).toThrow(/NODE_ENV/i);
    expect(() => assertDevelopmentTarget({ nodeEnv: 'development', uri: 'mongodb://localhost/aslikaata_prod' })).toThrow(/database name/i);
  });
});
