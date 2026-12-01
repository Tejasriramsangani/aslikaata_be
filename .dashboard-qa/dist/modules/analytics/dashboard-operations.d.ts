import type { Db } from 'mongodb';
export declare function dashboardOperations(db: Db, scope: Record<string, unknown>, start: Date, end: Date, finance: boolean): Promise<{
    paymentIssues: import("bson").Document[];
    activities: {
        id: string;
        code: any;
        at: any;
        label: string;
        href: string;
    }[];
    inventory: {
        available: boolean;
        stockKg: number;
        categories: {
            label: any;
            value: any;
        }[];
        received: {
            label: any;
            value: any;
        }[];
        dispatched: {
            label: any;
            value: any;
        }[];
        exceptions: {
            label: string;
            value: any;
            varianceKg: any;
        }[];
        unallocatedStock: number | null;
        emptyState: string;
        reason: string;
    };
    employees: {
        available: boolean;
        distribution: {
            label: any;
            value: any;
        }[];
        total: number;
        signedIn: number;
        unallocated: number | null;
    };
    supplierPurchases: {
        available: boolean;
        series: {
            label: any;
            value: any;
        }[];
        total: number;
        reason?: undefined;
    } | {
        available: boolean;
        reason: string;
        series?: undefined;
        total?: undefined;
    };
    resale: {
        available: boolean;
        series: {
            label: any;
            value: any;
        }[];
        total: number;
        definition: string;
        reason?: undefined;
    } | {
        available: boolean;
        reason: string;
        series?: undefined;
        total?: undefined;
        definition?: undefined;
    };
}>;
