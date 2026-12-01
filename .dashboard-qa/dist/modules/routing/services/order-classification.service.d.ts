import { AppSettingsService } from './app-settings.service.js';
export interface ClassificationResult {
    orderType: 'BULK' | 'WEEKLY';
    limitKgApplied: number;
    rangeMinKg: number;
    rangeMaxKg: number;
    decidedAt: Date;
}
export declare class OrderClassificationService {
    private readonly appSettingsService;
    private readonly logger;
    constructor(appSettingsService: AppSettingsService);
    classify(weightRange: {
        minGrams?: number;
        maxGrams?: number;
    }): Promise<ClassificationResult>;
    previewClassification(bulkLimitKg: number, ranges: Array<{
        id: string;
        name: string;
        displayLabel: string;
        minGrams: number;
        maxGrams: number;
    }>): Array<{
        id: string;
        displayLabel: string;
        minKg: number;
        maxKg: number;
        orderType: 'BULK' | 'WEEKLY';
        isBoundaryAligned: boolean;
    }>;
}
