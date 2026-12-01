import { describe, expect, it } from 'vitest';
import { effectivePayoutStatus } from '../src/modules/settlements/payment-status.js';
import { PayoutStatus, SettlementStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';

describe('authoritative payout presentation', () => {
  it('keeps a completed UPI settlement pending without transfer evidence', () => {
    expect(effectivePayoutStatus({ type: SettlementType.UPI, status: SettlementStatus.COMPLETED })).toBe(PayoutStatus.PENDING_CONFIRMATION);
  });
  it('does not infer historical cash payment from a settlement alone', () => {
    expect(effectivePayoutStatus({ type: SettlementType.CASH, status: SettlementStatus.COMPLETED })).toBe('UNKNOWN');
  });
  it('keeps an explicitly confirmed cash payout confirmed', () => {
    expect(effectivePayoutStatus({ type: SettlementType.CASH, status: SettlementStatus.COMPLETED, payoutStatus: PayoutStatus.CONFIRMED })).toBe(PayoutStatus.CONFIRMED);
  });
  it('does not turn a failed settlement into a successful payout', () => {
    expect(effectivePayoutStatus({ type: SettlementType.CASH, status: SettlementStatus.FAILED, payoutStatus: PayoutStatus.CONFIRMED })).toBe(PayoutStatus.FAILED);
  });
  it('does not trust a confirmed flag on a pending settlement', () => {
    expect(effectivePayoutStatus({ type: SettlementType.CASH, status: SettlementStatus.PENDING, payoutStatus: PayoutStatus.CONFIRMED })).toBe('UNKNOWN');
  });
  it('does not present donations as customer payouts', () => {
    expect(effectivePayoutStatus({ type: SettlementType.DONATE, status: SettlementStatus.COMPLETED })).toBe(PayoutStatus.NOT_APPLICABLE);
  });
});
