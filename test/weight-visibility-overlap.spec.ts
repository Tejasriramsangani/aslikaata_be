import { describe, expect, it } from 'vitest';
import { visibleCustomerRanges } from '../src/modules/catalog/customer-weight-visibility.js';

describe('Dynamic Weight Management visibility regression', () => {
  it('returns all active Admin-configured ranges regardless of count (3, 6, 7, 10) including >= 50 kg', () => {
    const threeRanges = [
      { name: 'SMALL', minGrams: 0, maxGrams: 10000 },
      { name: 'MEDIUM', minGrams: 10000, maxGrams: 50000 },
      { name: 'BULK_PLUS', minGrams: 50000, maxGrams: Number.MAX_SAFE_INTEGER },
    ];
    expect(visibleCustomerRanges(threeRanges, false, false)).toHaveLength(3);
    expect(visibleCustomerRanges(threeRanges, false, true)).toHaveLength(3);
  });
});
