import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { FinancialPostingService } from '../src/modules/operations/financial-posting.service.js';

const session = { id: 'source-transaction-session' };
function chain<T>(value: T) {
  const q = { session: vi.fn(() => q), lean: vi.fn(() => q), exec: vi.fn(async () => value) };
  return q;
}

function harness(existingReversal: Record<string, unknown> | null = null) {
  const original = { _id: 'journal-original', sourceType: 'BUYER_COLLECTION', sourceId: 'collection-1', postingType: 'COLLECTION_SETTLEMENT', divisionId: 'location-1' };
  const originalLines = [
    { accountId: 'cash-account', divisionId: 'location-1', debitPaise: 12500, creditPaise: 0 },
    { accountId: 'receivable-account', divisionId: 'location-1', debitPaise: 0, creditPaise: 12500 },
  ];
  const reversalDoc = { _id: 'journal-reversal', actorId: 'actor-1', reversalReason: 'Verified refund' };
  const journals = {
    findOne: vi.fn((filter: Record<string, unknown>) => chain(
      filter.reversalOfId ? existingReversal : filter.sourceType === original.sourceType && filter.sourceId === original.sourceId && filter.postingType === original.postingType && filter.divisionId === original.divisionId ? original : null,
    )),
    create: vi.fn(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: 'journal-reversal' }]),
  };
  const lines = { find: vi.fn((filter: Record<string, unknown>) => chain(filter.journalId === 'journal-original' ? originalLines : [])), create: vi.fn(async (docs: Array<Record<string, unknown>>) => docs) };
  const accounts = { find: vi.fn(() => chain([{ _id: 'cash-account', active: true }, { _id: 'receivable-account', active: true }])) };
  const audits = { create: vi.fn(async (docs: Array<Record<string, unknown>>) => docs) };
  const service = new FinancialPostingService(accounts as never, journals as never, lines as never, audits as never, {} as never);
  return { service, journals, lines, accounts, audits, originalLines, reversalDoc };
}

describe('financial source journal reversals', () => {
  it('writes a balanced immutable opposite journal and audit in the caller session', async () => {
    const h = harness();
    const result = await h.service.reverseSourceJournal({ sourceType: 'BUYER_COLLECTION', sourceId: 'collection-1', postingType: 'COLLECTION_SETTLEMENT', divisionId: 'location-1', actorId: 'actor-1', actorRole: 'ACCOUNTANT', reason: 'Verified refund' }, { divisionId: 'location-1' }, session as never);
    expect(h.journals.create).toHaveBeenCalledWith([expect.objectContaining({ sourceType: 'FINANCIAL_JOURNAL_REVERSAL', reversalOfId: 'journal-original', reversalReason: 'Verified refund', debitTotalPaise: 12500, creditTotalPaise: 12500 })], { session, ordered: true });
    expect(h.lines.create).toHaveBeenCalledWith([
      expect.objectContaining({ accountId: 'cash-account', debitPaise: 0, creditPaise: 12500 }),
      expect.objectContaining({ accountId: 'receivable-account', debitPaise: 12500, creditPaise: 0 }),
    ], { session, ordered: true });
    expect(h.audits.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'FINANCIAL_JOURNAL_REVERSED', actorId: 'actor-1' })], { session, ordered: true });
    expect(result).toMatchObject({ _id: 'journal-reversal' });
  });

  it('returns the same actor/reason reversal on retry and rejects a different second reversal', async () => {
    const existing = { _id: 'journal-reversal', actorId: 'actor-1', reversalReason: 'Verified refund' };
    const same = harness(existing);
    await expect(same.service.reverseSourceJournal({ sourceType: 'BUYER_COLLECTION', sourceId: 'collection-1', postingType: 'COLLECTION_SETTLEMENT', divisionId: 'location-1', actorId: 'actor-1', actorRole: 'ACCOUNTANT', reason: 'Verified refund' }, {}, session as never)).resolves.toBe(existing);
    expect(same.journals.create).not.toHaveBeenCalled();
    const conflict = harness(existing);
    await expect(conflict.service.reverseSourceJournal({ sourceType: 'BUYER_COLLECTION', sourceId: 'collection-1', postingType: 'COLLECTION_SETTLEMENT', divisionId: 'location-1', actorId: 'actor-2', actorRole: 'ACCOUNTANT', reason: 'Different reason' }, {}, session as never)).rejects.toBeInstanceOf(ConflictException);
  });

  it('requires a source journal and a meaningful reason', async () => {
    const h = harness();
    await expect(h.service.reverseSourceJournal({ sourceType: 'BUYER_COLLECTION', sourceId: 'collection-1', postingType: 'COLLECTION_SETTLEMENT', divisionId: 'location-1', actorId: 'actor-1', actorRole: 'ACCOUNTANT', reason: 'x' }, {}, session as never)).rejects.toBeInstanceOf(ConflictException);
  });

  it.each([
    ['YARD_PURCHASE', 'purchase-1', 'PURCHASE_RECOGNITION'],
    ['PICKUP_SETTLEMENT', 'settlement-1', 'PICKUP_ACQUISITION'],
  ])('safely rejects %s reversal when no supported source reversal has posted', async (sourceType, sourceId, postingType) => {
    const h = harness();
    await expect(h.service.reverseSourceJournal({ sourceType, sourceId, postingType, divisionId: 'location-1', actorId: 'actor-1', actorRole: 'ACCOUNTANT', reason: 'Source reversal requested' }, { divisionId: 'location-1' }, session as never)).rejects.toBeInstanceOf(ConflictException);
    expect(h.journals.create).not.toHaveBeenCalled();
    expect(h.lines.create).not.toHaveBeenCalled();
    expect(h.audits.create).not.toHaveBeenCalled();
  });

  it('rejects a reversal when the source journal belongs to another Service Location', async () => {
    const h = harness();
    await expect(h.service.reverseSourceJournal({ sourceType: 'BUYER_COLLECTION', sourceId: 'collection-1', postingType: 'COLLECTION_SETTLEMENT', divisionId: 'location-1', actorId: 'actor-1', actorRole: 'ACCOUNTANT', reason: 'Verified refund' }, { divisionId: 'location-2' }, session as never)).rejects.toBeInstanceOf(ConflictException);
    expect(h.journals.create).not.toHaveBeenCalled();
    expect(h.lines.create).not.toHaveBeenCalled();
  });
});
