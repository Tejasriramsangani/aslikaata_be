/** Canonical comparison key for existing scrap type codes. Persisted values are not rewritten. */
export function normalizeScrapTypeCode(code: string): string {
  return String(code).trim().toLowerCase();
}

/** Exact, escaped match that bypasses Mongoose's lowercase string query setter. */
export function exactScrapTypeCodePattern(code: string): RegExp {
  const escaped = String(code).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}$`, 'i');
}
