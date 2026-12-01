import { Model } from 'mongoose';
import { DailyStatDocument } from './schemas/daily-stat.schema.js';
import { PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
export declare class AnalyticsService {
    private readonly statModel;
    private readonly pickupModel;
    private readonly employeeProfileModel;
    private readonly logger;
    constructor(statModel: Model<DailyStatDocument>, pickupModel: Model<PickupDocument>, employeeProfileModel: Model<EmployeeProfileDocument>);
    getTodayMetrics(): Promise<{
        date: string;
        statusDistribution: Record<string, number>;
        unassignedRequests: number;
        activeEmployeesCount: number;
        weightCollected: {
            grossWeightGrams: number;
            wastageGrams: number;
            netWeightGrams: number;
            wastagePercentage: number;
        };
        financials: {
            totalAmount: number;
            cashAmount: number;
            upiAmount: number;
            donationAmount: number;
        };
    }>;
    getTrends(startDate?: string, endDate?: string): Promise<{
        date: string;
        pickupsCompleted: number;
        pickupsCancelled: number;
        pickupsFailed: number;
        grossWeightGrams: number;
        wastageGrams: number;
        netWeightGrams: number;
        wastagePercentage: number;
        totalAmount: number;
        cashAmount: number;
        upiAmount: number;
        donationAmount: number;
        avgDurationMinutes: number;
    }[]>;
    getEmployeeAnalytics(startDate?: string, endDate?: string, thresholdWastagePercent?: number): Promise<{
        employeeProfileId: any;
        employeeCode: any;
        fullName: string;
        pickupsCompleted: any;
        pickupsFailed: any;
        grossWeightGrams: any;
        wastageGrams: any;
        netWeightGrams: any;
        wastagePercentage: number;
        totalAmount: any;
        avgDurationMinutes: number;
        fraudSignal: boolean;
        fraudWarning: string | null;
    }[]>;
    getPincodeAnalytics(startDate?: string, endDate?: string): Promise<{
        pincode: any;
        pickupsCompleted: any;
        grossWeightGrams: any;
        wastageGrams: any;
        netWeightGrams: any;
        totalAmount: any;
    }[]>;
}
