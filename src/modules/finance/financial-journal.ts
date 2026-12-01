/** Immutable journal domain rules. Persistence is owned by FinancialLedgerService. */
export type JournalLineInput = {
  accountId: string;
  debitPaise: number;
  creditPaise: number;
  serviceLocationId: string | null;
  memo?: string | null;
};

export type JournalInput = {
  currency: 'INR';
  sourceType: string;
  sourceId: string;
  postingType: string;
  idempotencyKey: string;
  lines: JournalLineInput[];
};

/** Validate before any database write; all values stay in integer paise. */
export function validateJournal(input: JournalInput): { debitPaise: number; creditPaise: number } {
  if (input.currency !== 'INR') throw new Error('Only INR journals are supported.');
  if (!input.sourceType.trim() || !input.sourceId.trim() || !input.postingType.trim() || !input.idempotencyKey.trim()) {
    throw new Error('Journal source, posting type and idempotency key are required.');
  }
  if (input.lines.length < 2) throw new Error('A journal requires at least two lines.');

  let debitPaise = 0;
  let creditPaise = 0;
  for (const line of input.lines) {
    if (!line.accountId.trim()) throw new Error('Every journal line requires an account.');
    if (!Number.isSafeInteger(line.debitPaise) || line.debitPaise < 0
      || !Number.isSafeInteger(line.creditPaise) || line.creditPaise < 0) {
      throw new Error('Journal amounts must be non-negative integer paise.');
    }
    if ((line.debitPaise > 0) === (line.creditPaise > 0)) {
      throw new Error('Each journal line must contain either a debit or a credit.');
    }
    debitPaise += line.debitPaise;
    creditPaise += line.creditPaise;
    if (!Number.isSafeInteger(debitPaise) || !Number.isSafeInteger(creditPaise)) {
      throw new Error('Journal total exceeds the safe integer paise range.');
    }
  }
  if (debitPaise !== creditPaise) throw new Error('Journal debits must equal credits.');
  return { debitPaise, creditPaise };
}
