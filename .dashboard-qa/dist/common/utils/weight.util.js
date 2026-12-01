export class WeightUtil {
    static calculateNetWeight(grossWeightGrams, wastageGrams = 0) {
        if (!Number.isInteger(grossWeightGrams) || grossWeightGrams <= 0) {
            throw new Error(`Gross weight must be a positive integer, got ${grossWeightGrams}`);
        }
        if (!Number.isInteger(wastageGrams) || wastageGrams < 0) {
            throw new Error(`Wastage weight must be a non-negative integer, got ${wastageGrams}`);
        }
        if (wastageGrams >= grossWeightGrams) {
            throw new Error(`Wastage (${wastageGrams}g) must be strictly less than gross weight (${grossWeightGrams}g)`);
        }
        return grossWeightGrams - wastageGrams;
    }
    static toKgString(grams) {
        return `${(grams / 1000).toFixed(2)} kg`;
    }
}
//# sourceMappingURL=weight.util.js.map