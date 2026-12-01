// Ranges use inclusive lower and exclusive upper bounds, in whole grams.
// The last upper bound is the largest safe integer supported by this model.
export const DEFAULT_WEIGHT_RANGES = [
  { name: 'XS', displayLabel: '0 – 10 kg', minGrams: 0, maxGrams: 10_000 },
  { name: 'SMALL', displayLabel: '10 – 20 kg', minGrams: 10_000, maxGrams: 20_000 },
  { name: 'MEDIUM', displayLabel: '20 – 30 kg', minGrams: 20_000, maxGrams: 30_000 },
  { name: 'LARGE', displayLabel: '30 – 50 kg', minGrams: 30_000, maxGrams: 50_000 },
  { name: 'BULK_50_100', displayLabel: '50 – 100 kg', minGrams: 50_000, maxGrams: 100_000 },
  { name: 'BULK_100_250', displayLabel: '100 – 250 kg', minGrams: 100_000, maxGrams: 250_000 },
  { name: 'BULK_250_PLUS', displayLabel: '250 kg and above', minGrams: 250_000, maxGrams: Number.MAX_SAFE_INTEGER },
].map((range, index) => ({ ...range, displayOrder: index + 1, isActive: true }));
