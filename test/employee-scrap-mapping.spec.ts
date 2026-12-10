import { describe, expect, it } from 'vitest';
import { eligibleCustomerMappedProductIds } from '../../employee_fe/src/lib/pickup-scrap-mapping.js';

describe('employee customer scrap mapping defaults', () => {
  it('deduplicates overlapping mappings and includes priced pieces while excluding unpublished products', () => {
    const selected = eligibleCustomerMappedProductIds(
      [
        { mappedProductIds: ['product-a', 'product-b', 'product-a'] },
        { mappedProductIds: ['product-b', 'product-c', 'product-piece', 'missing-product'] },
      ],
      [
        { id: 'product-a', unit: 'KG', hasPublishedRate: true },
        { id: 'product-b', unit: 'KG' },
        { id: 'product-c', unit: 'KG', hasPublishedRate: false },
        { id: 'product-piece', unit: 'PCS', hasPublishedRate: true },
      ],
    );

    expect(selected).toEqual(['product-a', 'product-b', 'product-piece']);
  });
});
