export declare function visibleCustomerRanges<T extends {
    name: string;
    minGrams: number;
    maxGrams: number;
}>(ranges: T[], showBulk: boolean, migrated: boolean): T[];
