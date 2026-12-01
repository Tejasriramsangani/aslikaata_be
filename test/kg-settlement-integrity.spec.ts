import { describe, expect, it } from 'vitest';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';

describe('KG pickup settlement valuation integrity', () => {
  const validate = (pickup: unknown) => {
    const service = Object.create(SettlementsService.prototype) as {
      assertPickupValuation: (value: unknown) => void;
    };
    service.assertPickupValuation(pickup);
  };

  it('accepts the server-calculated item amount and reconciles the pickup total', () => {
    expect(() => validate({
      items: [{ unit: 'KG', netWeightGrams: 1250, ratePerKgSnapshot: 2800, amount: 3500 }],
      totals: { totalAmount: 3500 },
    })).not.toThrow();
  });

  it('rejects a line amount that differs from the locked KG rate and quantity', () => {
    expect(() => validate({
      items: [{ unit: 'KG', netWeightGrams: 1250, ratePerKgSnapshot: 2800, amount: 3499 }],
      totals: { totalAmount: 3499 },
    })).toThrow('Kilogram quantity or product amount');
  });

  it('rejects a pickup total that does not equal its finalized line items', () => {
    expect(() => validate({
      items: [{ unit: 'KG', netWeightGrams: 1250, ratePerKgSnapshot: 2800, amount: 3500 }],
      totals: { totalAmount: 3600 },
    })).toThrow('Product amounts do not match');
  });
});
