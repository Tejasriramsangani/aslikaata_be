export interface SelectableWeightRange {
  _id?: unknown;
  name: string;
  displayLabel: string;
  minGrams: number;
  maxGrams: number;
  isOpenEnded?: boolean;
  isActive: boolean;
  isArchived?: boolean;
  revision?: number;
}

export function matchesActiveWeightRangeRevision(range: SelectableWeightRange | null | undefined, revision: number): boolean {
  return !!range && range.isActive === true && range.isArchived !== true &&
    Number.isSafeInteger(revision) && revision > 0 && (range.revision ?? 1) === revision;
}

export function snapshotWeightRange(range: SelectableWeightRange) {
  return {
    name: range.name,
    displayLabel: range.displayLabel,
    minGrams: range.minGrams,
    maxGrams: range.maxGrams,
    isOpenEnded: range.isOpenEnded === true || range.maxGrams === Number.MAX_SAFE_INTEGER,
    revision: range.revision ?? 1,
  };
}
