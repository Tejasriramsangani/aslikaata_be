export class CurrencyUtil {
    static toPaise(rupees) {
        return Math.round(rupees * 100);
    }
    static toRupeesString(paise) {
        return (paise / 100).toFixed(2);
    }
    static calculateAmount(netWeightGrams, ratePerKgPaise) {
        if (netWeightGrams < 0 || ratePerKgPaise < 0) {
            throw new Error('Weight and rate must be non-negative');
        }
        return Math.round((netWeightGrams * ratePerKgPaise) / 1000);
    }
}
//# sourceMappingURL=currency.util.js.map