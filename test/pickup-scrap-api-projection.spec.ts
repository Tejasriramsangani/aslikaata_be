import { describe, expect, it } from 'vitest';
import { operationalPickupView } from '../src/modules/pickups/admin-pickup-projection.js';

describe('pickup scrap API projection', () => {
  it('keeps saved selection names, immutable snapshots, legacy categories, and mapped product IDs', () => {
    const snapshot = {
      code: 'COPPER_BRASS_ALUMINIUM',
      name: 'Copper / Brass / Aluminium at booking',
      mappedProductIds: ['existing-product-id'],
    };
    const result = operationalPickupView({
      _id: 'existing-pickup-id',
      selectedScrapTypes: ['COPPER_BRASS_ALUMINIUM'],
      selectedScrapTypeSnapshots: [snapshot],
      selectedScrapTypeNames: [snapshot.name],
      categories: ['legacy-category-id'],
      requestedProducts: ['existing-requested-product-id'],
      items: [{ productId: 'collected-product-id' }],
      totals: { totalAmount: 100 },
    });

    expect(result).toMatchObject({
      selectedScrapTypes: ['COPPER_BRASS_ALUMINIUM'],
      selectedScrapTypeSnapshots: [snapshot],
      selectedScrapTypeNames: [snapshot.name],
      categories: ['legacy-category-id'],
    });
    expect(result).not.toHaveProperty('items');
    expect(result).not.toHaveProperty('totals');
  });
});
