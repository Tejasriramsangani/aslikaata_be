export declare class VerifyQrDto {
    qrToken: string;
}
export declare class ItemMeasurementInput {
    productId: string;
    grossWeightGrams: number;
    wastageGrams: number;
    wastageReason?: string;
}
export declare class RecordItemsDto {
    items: ItemMeasurementInput[];
}
export declare class ApproveSummaryDto {
    summaryHash: string;
}
