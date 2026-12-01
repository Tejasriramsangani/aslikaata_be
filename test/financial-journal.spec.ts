import { describe, expect, it } from 'vitest';
import { validateJournal, type JournalInput } from '../src/modules/finance/financial-journal.js';

const journal = (overrides: Partial<JournalInput> = {}): JournalInput => ({
  currency: 'INR', sourceType: 'YARD_PURCHASE', sourceId: 'purchase-1', postingType: 'PURCHASE_SETTLEMENT',
  idempotencyKey: 'purchase-1:settlement',
  lines: [
    { accountId: 'inventory', debitPaise: 12500, creditPaise: 0, serviceLocationId: 'loc-1' },
    { accountId: 'cash', debitPaise: 0, creditPaise: 12500, serviceLocationId: 'loc-1' },
  ],
  ...overrides,
});

describe('financial journal validation', () => {
  it('accepts balanced INR entries using integer paise', () => {
    expect(validateJournal(journal())).toEqual({ debitPaise: 12500, creditPaise: 12500 });
  });

  it('rejects unbalanced postings', () => {
    expect(() => validateJournal(journal({ lines: [
      { accountId: 'inventory', debitPaise: 12500, creditPaise: 0, serviceLocationId: 'loc-1' },
      { accountId: 'cash', debitPaise: 0, creditPaise: 12499, serviceLocationId: 'loc-1' },
    ] }))).toThrow('Journal debits must equal credits.');
  });

  it('rejects decimal paise and lines with both sides populated', () => {
    const lines = journal().lines;
    expect(() => validateJournal(journal({ lines: [{ ...lines[0]!, debitPaise: 1.5 }, lines[1]!] })))
      .toThrow('Journal amounts must be non-negative integer paise.');
    expect(() => validateJournal(journal({ lines: [{ ...lines[0]!, creditPaise: 1 }, lines[1]!] })))
      .toThrow('Each journal line must contain either a debit or a credit.');
  });
});
