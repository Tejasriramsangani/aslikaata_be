import { DEFAULT_WEIGHT_RANGES } from './default-weight-ranges.js';

/** Preserve legacy visibility until a complete seven-range catalog exists. */
export function visibleCustomerRanges<T extends { name: string; minGrams: number; maxGrams: number }>(ranges: T[], showBulk: boolean, migrated: boolean): T[] {
  const complete = DEFAULT_WEIGHT_RANGES.every((expected) => ranges.some((item) => item.name === expected.name && item.minGrams === expected.minGrams && item.maxGrams === expected.maxGrams));
  const withoutLegacyBulk = migrated && complete ? ranges.filter((item) => !(item.name === 'BULK' && item.minGrams === 50000 && item.maxGrams === 10000000)) : ranges;
  return showBulk || complete ? withoutLegacyBulk : withoutLegacyBulk.filter((item) => item.minGrams < 50000);
}
