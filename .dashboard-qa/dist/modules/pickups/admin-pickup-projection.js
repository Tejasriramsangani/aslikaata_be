export function operationalPickupView(pickup) {
    const source = typeof pickup?.toObject === 'function' ? pickup.toObject() : pickup;
    const { _id, pickupCode, customerId, addressSnapshot, scheduledDate, timeSlotSnapshot, estimatedWeightSnapshot, pickupSize, categories, status, assignment, timestamps, preparation } = source;
    return { _id, pickupCode, customerId, addressSnapshot, scheduledDate, timeSlotSnapshot, estimatedWeightSnapshot, pickupSize, categories, status, assignment, timestamps, preparation };
}
//# sourceMappingURL=admin-pickup-projection.js.map