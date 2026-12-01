import { PayoutStatus, SettlementStatus, SettlementType } from './schemas/settlement.schema.js';

/** Presentation contract only. Never infer a transfer from pickup, settlement or invoice status. */
export type EffectivePayoutStatus = PayoutStatus | 'UNKNOWN';

export function effectivePayoutStatus(settlement: {
  type: SettlementType;
  status: SettlementStatus;
  payoutStatus?: PayoutStatus | null;
  payoutConfirmedAt?: Date | null;
}): EffectivePayoutStatus {
  if (settlement.status === SettlementStatus.FAILED) return PayoutStatus.FAILED;
  if (settlement.status !== SettlementStatus.COMPLETED) return 'UNKNOWN';
  if (settlement.type === SettlementType.DONATE) return PayoutStatus.NOT_APPLICABLE;
  if (settlement.payoutStatus) return settlement.payoutStatus;
  // Historic UPI settlements never contained evidence of an actual transfer.
  if (settlement.type === SettlementType.UPI || settlement.type === SettlementType.BANK_TRANSFER) return PayoutStatus.PENDING_CONFIRMATION;
  // Historic cash without a confirmation marker is not independently verifiable.
  return settlement.payoutConfirmedAt ? PayoutStatus.CONFIRMED : 'UNKNOWN';
}
