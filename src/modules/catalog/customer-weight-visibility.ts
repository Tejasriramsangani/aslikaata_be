/** Returns all active, non-archived Admin-configured weight ranges without fixed-catalog restrictions. */
export function visibleCustomerRanges<T extends { name: string; minGrams: number; maxGrams: number }>(
  ranges: T[],
  _showBulk?: boolean,
  _migrated?: boolean,
): T[] {
  return ranges;
}
