export var PickupStatus;
(function (PickupStatus) {
    PickupStatus["REQUESTED"] = "REQUESTED";
    PickupStatus["SCHEDULED"] = "SCHEDULED";
    PickupStatus["ASSIGNED"] = "ASSIGNED";
    PickupStatus["ON_THE_WAY"] = "ON_THE_WAY";
    PickupStatus["ARRIVED"] = "ARRIVED";
    PickupStatus["VERIFIED"] = "VERIFIED";
    PickupStatus["IN_PROGRESS"] = "IN_PROGRESS";
    PickupStatus["MEASURED"] = "MEASURED";
    PickupStatus["SUMMARY_READY"] = "SUMMARY_READY";
    PickupStatus["CUSTOMER_CONFIRMED"] = "CUSTOMER_CONFIRMED";
    PickupStatus["SETTLED"] = "SETTLED";
    PickupStatus["PAYMENT_PENDING"] = "PAYMENT_PENDING";
    PickupStatus["OTP_VERIFIED"] = "OTP_VERIFIED";
    PickupStatus["INVOICED"] = "INVOICED";
    PickupStatus["COMPLETED"] = "COMPLETED";
    PickupStatus["CANCELLED"] = "CANCELLED";
    PickupStatus["FAILED"] = "FAILED";
})(PickupStatus || (PickupStatus = {}));
export var SettlementPreference;
(function (SettlementPreference) {
    SettlementPreference["CASH"] = "CASH";
    SettlementPreference["UPI"] = "UPI";
    SettlementPreference["DONATE"] = "DONATE";
})(SettlementPreference || (SettlementPreference = {}));
export function getCustomerFacingStatus(status) {
    switch (status) {
        case PickupStatus.REQUESTED:
            return 'Requested';
        case PickupStatus.SCHEDULED:
            return 'Scheduled';
        case PickupStatus.ASSIGNED:
            return 'Employee Assigned';
        case PickupStatus.ON_THE_WAY:
            return 'On the Way';
        case PickupStatus.ARRIVED:
            return 'Arrived';
        case PickupStatus.VERIFIED:
        case PickupStatus.IN_PROGRESS:
        case PickupStatus.MEASURED:
        case PickupStatus.SUMMARY_READY:
        case PickupStatus.CUSTOMER_CONFIRMED:
        case PickupStatus.SETTLED:
        case PickupStatus.PAYMENT_PENDING:
            return 'Ongoing';
        case PickupStatus.OTP_VERIFIED:
        case PickupStatus.INVOICED:
        case PickupStatus.COMPLETED:
            return 'Completed';
        case PickupStatus.CANCELLED:
            return 'Cancelled';
        case PickupStatus.FAILED:
            return 'Failed';
        default:
            return status;
    }
}
//# sourceMappingURL=pickup-status.enum.js.map