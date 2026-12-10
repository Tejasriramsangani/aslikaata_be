/** Operational staff receive an explicit allowlist; financial values require finance access. */
export function operationalPickupView(pickup: any) {
  const source = typeof pickup?.toObject === 'function' ? pickup.toObject() : pickup;
  const { _id, pickupCode, customerId, addressSnapshot, scheduledDate, timeSlotSnapshot, estimatedWeightSnapshot, estimatedPieceCount, pickupSize, categories, selectedScrapTypes, selectedScrapTypeSnapshots, selectedScrapTypeNames, status, assignment, timestamps, preparation, settlementPreference, customerUpiId } = source;
  return { _id, pickupCode, customerId, addressSnapshot, scheduledDate, timeSlotSnapshot, estimatedWeightSnapshot, estimatedPieceCount, pickupSize, categories, selectedScrapTypes, selectedScrapTypeSnapshots, selectedScrapTypeNames, status, assignment, timestamps, preparation, settlementPreference, customerUpiId: settlementPreference === 'UPI' ? customerUpiId || null : null };
}
