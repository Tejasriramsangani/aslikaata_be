import { describe, expect, it } from 'vitest';
import { allocateProcessingAge, makeAgeCohort, normalizeAgeCohorts, stockAgeBucket, takeOldestAgeCohorts } from '../src/modules/operations/yard-stock-aging.js';

const receipt = (id: string, kg: number, date: string) => makeAgeCohort({ cohortId: id, quantityKg: kg, receivedAt: new Date(date), ageKnown: true, sourceType: 'PURCHASE_RECEIPT', sourceMovementId: `movement-${id}`, sourceReference: `voucher-${id}`, parentCohortId: null });
const totalGrams = (rows: Array<{ remainingGrams: number }>) => rows.reduce((sum, row) => sum + row.remainingGrams, 0);

describe('forward stock age cohort allocation', () => {
  it('keeps legacy balance without cohorts as unknown rather than assigning a fabricated receipt date', () => {
    const rows = normalizeAgeCohorts(undefined, 3.125);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ageKnown: false, receivedAt: null, remainingGrams: 3125, sourceType: 'LEGACY_UNKNOWN' });
  });

  it('consumes unknown legacy age first, then known receipts oldest-first on a partial sale', () => {
    const age = [receipt('newer', 4, '2026-11-20T00:00:00Z'), receipt('older', 3, '2026-10-01T00:00:00Z')];
    const allocation = takeOldestAgeCohorts(age, 10, 5);
    expect(allocation.allocated.map((row) => [row.cohortId, row.remainingGrams])).toEqual([['UNKNOWN-UNTRACED', 3000], ['older', 2000]]);
    expect(totalGrams(allocation.allocated) + totalGrams(allocation.remaining)).toBe(10000);
    expect(allocation.remaining.find((row) => row.cohortId === 'older')?.remainingGrams).toBe(1000);
    expect(allocation.remaining.find((row) => row.cohortId === 'newer')?.remainingGrams).toBe(4000);
  });

  it('preserves receipt date and quantity across a transfer fragment', () => {
    const original = receipt('receipt-1', 2, '2026-01-05T10:20:00Z');
    const moved = takeOldestAgeCohorts([original], 2, 0.75).allocated;
    const destination = moved.map((row) => ({ ...row, cohortId: `transfer:${row.cohortId}`, sourceType: 'TRANSFER' as const, parentCohortId: row.cohortId }));
    expect(destination[0]).toMatchObject({ receivedAt: original.receivedAt, ageKnown: true, receivedGrams: 750, remainingGrams: 750, sourceType: 'TRANSFER', parentCohortId: 'receipt-1' });
    expect(totalGrams(destination) + totalGrams(takeOldestAgeCohorts([original], 2, 0.75).remaining)).toBe(2000);
  });

  it('conserves age grams through multiple processing outputs and documented loss', () => {
    const inputs = [receipt('old', 6, '2026-01-01T00:00:00Z'), receipt('new', 4, '2026-11-01T00:00:00Z')];
    const result = allocateProcessingAge(inputs, [5, 4], 1, 'process-1');
    expect(result.outputs.map(totalGrams)).toEqual([5000, 4000]);
    expect(totalGrams(result.loss)).toBe(1000);
    expect([...result.outputs.flat(), ...result.loss].reduce((sum, row) => sum + row.remainingGrams, 0)).toBe(10000);
    expect(result.outputs[0][0]).toMatchObject({ parentCohortId: 'old', ageKnown: true, receivedAt: inputs[0].receivedAt });
  });

  it('uses non-overlapping UTC age buckets and keeps unknown dates unknown', () => {
    const at = new Date('2026-11-23T17:00:00Z');
    expect(stockAgeBucket(true, new Date('2026-10-24T12:00:00Z'), at)).toBe('0-30');
    expect(stockAgeBucket(true, new Date('2026-09-24T00:00:00Z'), at)).toBe('31-60');
    expect(stockAgeBucket(true, new Date('2026-08-25T00:00:00Z'), at)).toBe('61-90');
    expect(stockAgeBucket(true, new Date('2026-08-24T00:00:00Z'), at)).toBe('91+');
    expect(stockAgeBucket(false, null, at)).toBe('UNKNOWN');
  });
});
