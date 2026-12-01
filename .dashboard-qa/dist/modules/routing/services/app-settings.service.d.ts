import { Model } from 'mongoose';
import { AppSettingDocument } from '../schemas/app-setting.schema.js';
export declare const DEFAULT_BULK_LIMIT_KG = 0;
export declare class AppSettingsService {
    private readonly settingModel;
    private readonly logger;
    constructor(settingModel: Model<AppSettingDocument>);
    getSetting<T>(key: string, defaultValue: T): Promise<T>;
    setSetting(key: string, value: any, description?: string): Promise<AppSettingDocument>;
    getBulkLimitKg(): Promise<number>;
    getWorkingDays(): Promise<number[]>;
    updateWorkingDays(days: unknown): Promise<number[]>;
    getOrderRules(): Promise<{
        bulkLimitKg: number;
        routeFinalizeHoursBefore: number;
        autoAssignRetryMinutes: number;
        maxPickupsPerEmployeeSlot: number;
    }>;
    updateOrderRules(dto: {
        bulkLimitKg?: number;
        routeFinalizeHoursBefore?: number;
        autoAssignRetryMinutes?: number;
        maxPickupsPerEmployeeSlot?: number;
    }): Promise<any>;
}
