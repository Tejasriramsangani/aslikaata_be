export declare enum PickupStatus {
    REQUESTED = "REQUESTED",
    SCHEDULED = "SCHEDULED",
    ASSIGNED = "ASSIGNED",
    ON_THE_WAY = "ON_THE_WAY",
    ARRIVED = "ARRIVED",
    VERIFIED = "VERIFIED",
    IN_PROGRESS = "IN_PROGRESS",
    MEASURED = "MEASURED",
    SUMMARY_READY = "SUMMARY_READY",
    CUSTOMER_CONFIRMED = "CUSTOMER_CONFIRMED",
    SETTLED = "SETTLED",
    PAYMENT_PENDING = "PAYMENT_PENDING",
    OTP_VERIFIED = "OTP_VERIFIED",
    INVOICED = "INVOICED",
    COMPLETED = "COMPLETED",
    CANCELLED = "CANCELLED",
    FAILED = "FAILED"
}
export declare enum SettlementPreference {
    CASH = "CASH",
    UPI = "UPI",
    DONATE = "DONATE"
}
export declare function getCustomerFacingStatus(status: PickupStatus): string;
