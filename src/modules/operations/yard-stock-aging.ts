export type StockAgeSource = 'PURCHASE_RECEIPT' | 'TRANSFER' | 'PROCESSING_OUTPUT' | 'SALE_RETURN' | 'ADJUSTMENT' | 'COUNT_RECONCILIATION' | 'LEGACY_UNKNOWN';
export type StockAgeCohort = {
  cohortId: string;
  receivedAt: Date | null;
  receivedGrams: number;
  remainingGrams: number;
  ageKnown: boolean;
  sourceType: StockAgeSource;
  sourceMovementId: string | null;
  sourceReference: string | null;
  parentCohortId: string | null;
  divisionId?: string | null;
  yardId?: string | null;
  binId?: string | null;
  classification?: string | null;
};

const grams = (kg: number) => {
  if (!Number.isFinite(kg) || kg < 0) throw new Error('Age cohort quantity must be finite non-negative KG.');
  return Math.round(kg * 1000);
};

export function makeAgeCohort(input: Omit<StockAgeCohort, 'receivedGrams' | 'remainingGrams'> & { quantityKg: number }): StockAgeCohort {
  const quantity = grams(input.quantityKg);
  if (quantity <= 0) throw new Error('Age cohort quantity must be at least one gram.');
  return { cohortId: input.cohortId, receivedAt: input.ageKnown ? new Date(input.receivedAt!) : null, receivedGrams: quantity, remainingGrams: quantity, ageKnown: input.ageKnown, sourceType: input.sourceType, sourceMovementId: input.sourceMovementId, sourceReference: input.sourceReference, parentCohortId: input.parentCohortId, divisionId: input.divisionId ?? null, yardId: input.yardId ?? null, binId: input.binId ?? null, classification: input.classification ?? null };
}

/** Material without a traceable receipt remains explicitly unknown. */
export function normalizeAgeCohorts(existing: readonly StockAgeCohort[] | null | undefined, balanceKg: number): StockAgeCohort[] {
  const target = grams(balanceKg);
  const rows = (existing ?? []).map((item) => ({ ...item, receivedAt: item.receivedAt ? new Date(item.receivedAt) : null }));
  const known = rows.reduce((sum, item) => sum + Math.max(0, Math.floor(item.remainingGrams)), 0);
  if (known > target) throw new Error('Stock age cohorts exceed the physical stock balance.');
  const unknown = target - known;
  if (unknown > 0) rows.push({ cohortId: 'UNKNOWN-UNTRACED', receivedAt: null, receivedGrams: unknown, remainingGrams: unknown, ageKnown: false, sourceType: 'LEGACY_UNKNOWN', sourceMovementId: null, sourceReference: null, parentCohortId: null });
  return rows.filter((item) => item.remainingGrams > 0);
}

/** Physical-age allocation only: unknown age is issued first, then known receipts oldest-first. Never used for financial costing. */
export function takeOldestAgeCohorts(existing: readonly StockAgeCohort[] | null | undefined, balanceKg: number, quantityKg: number) {
  const required = grams(quantityKg);
  const rows = normalizeAgeCohorts(existing, balanceKg);
  if (required > grams(balanceKg)) throw new Error('Age allocation exceeds the stock balance.');
  rows.sort((a, b) => Number(a.ageKnown) - Number(b.ageKnown)
    || (a.receivedAt?.getTime() ?? 0) - (b.receivedAt?.getTime() ?? 0)
    || a.cohortId.localeCompare(b.cohortId));
  let remaining = required;
  const allocated: StockAgeCohort[] = [];
  for (const row of rows) {
    if (!remaining) break;
    const quantity = Math.min(row.remainingGrams, remaining);
    if (!quantity) continue;
    allocated.push({ ...row, receivedGrams: quantity, remainingGrams: quantity });
    row.remainingGrams -= quantity;
    remaining -= quantity;
  }
  if (remaining) throw new Error('Age allocation could not reconcile to the requested quantity.');
  return { remaining: rows.filter((item) => item.remainingGrams > 0), allocated };
}

/** Split input cohorts into sequential processing outputs; loss receives the residual age grams. */
export function allocateProcessingAge(inputCohorts: readonly StockAgeCohort[], outputQuantitiesKg: number[], lossKg: number, operationId: string, sourceType: 'PROCESSING_OUTPUT' | 'ADJUSTMENT' = 'PROCESSING_OUTPUT') {
  const ordered = inputCohorts.flatMap((item) => item.remainingGrams > 0 ? [{ ...item }] : []);
  ordered.sort((a, b) => Number(a.ageKnown) - Number(b.ageKnown) || (a.receivedAt?.getTime() ?? 0) - (b.receivedAt?.getTime() ?? 0) || a.cohortId.localeCompare(b.cohortId));
  const allocate = (kg: number, outputIndex: number) => {
    let requested = grams(kg);
    const result: StockAgeCohort[] = [];
    for (const cohort of ordered) {
      if (!requested) break;
      const quantity = Math.min(cohort.remainingGrams, requested);
      if (!quantity) continue;
      result.push({ ...cohort, cohortId: `${operationId}:${outputIndex}:${cohort.cohortId}`, receivedGrams: quantity, remainingGrams: quantity, sourceType, sourceReference: operationId, parentCohortId: cohort.cohortId });
      cohort.remainingGrams -= quantity;
      requested -= quantity;
    }
    if (requested) throw new Error('Processing age allocation does not reconcile with input mass.');
    return result;
  };
  const outputs = outputQuantitiesKg.map((quantity, index) => allocate(quantity, index + 1));
  const loss = lossKg > 0 ? allocate(lossKg, outputQuantitiesKg.length + 1) : [];
  if (ordered.some((cohort) => cohort.remainingGrams > 0)) throw new Error('Processing age allocation left unaccounted input mass.');
  return { outputs, loss };
}

export function stockAgeBucket(ageKnown: boolean, receivedAt: Date | null, at = new Date()): '0-30' | '31-60' | '61-90' | '91+' | 'UNKNOWN' {
  if (!ageKnown || !receivedAt || Number.isNaN(new Date(receivedAt).getTime())) return 'UNKNOWN';
  const day = Math.max(0, Math.floor((Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()) - Date.UTC(new Date(receivedAt).getUTCFullYear(), new Date(receivedAt).getUTCMonth(), new Date(receivedAt).getUTCDate())) / 86400000));
  if (day <= 30) return '0-30';
  if (day <= 60) return '31-60';
  if (day <= 90) return '61-90';
  return '91+';
}
