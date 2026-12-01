import { DEFAULT_WEIGHT_RANGES } from './default-weight-ranges.js';
export function visibleCustomerRanges(ranges, showBulk, migrated) {
    const complete = DEFAULT_WEIGHT_RANGES.every((expected) => ranges.some((item) => item.name === expected.name && item.minGrams === expected.minGrams && item.maxGrams === expected.maxGrams));
    const withoutLegacyBulk = migrated && complete ? ranges.filter((item) => !(item.name === 'BULK' && item.minGrams === 50000 && item.maxGrams === 10000000)) : ranges;
    return showBulk || complete ? withoutLegacyBulk : withoutLegacyBulk.filter((item) => item.minGrams < 50000);
}
//# sourceMappingURL=customer-weight-visibility.js.map