import { TransactionRunner } from '../../common/database/transaction-runner.js';
declare class StaffLocationDto {
    divisionId: string;
}
import type { Connection } from 'mongoose';
import { type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare function dashboardRange(from: string, to: string): {
    start: Date;
    end: Date;
};
export declare class DashboardService {
    private readonly connection;
    private readonly transactions?;
    constructor(connection: Connection, transactions?: TransactionRunner | undefined);
    private scope;
    staffLocation(user: CurrentUserPayload, credentialId: string, divisionId: string): Promise<{
        id: string;
        divisionId: string;
    }>;
    locations(user: CurrentUserPayload): Promise<{
        canConsolidate: boolean;
        items: import("mongodb").WithId<import("bson").Document>[];
    }>;
    calendar(user: CurrentUserPayload, from: string, to: string, location: string): Promise<{
        items: import("mongodb").WithId<import("bson").Document>[];
        total: number;
        truncated: boolean;
        holidays: import("mongodb").WithId<import("bson").Document>[];
        upcomingHolidays: import("mongodb").WithId<import("bson").Document>[];
        statuses: import("bson").Document[];
        from: string;
        to: string;
        location: string;
    }>;
    settlementExceptions(user: CurrentUserPayload, location: string, page: string): Promise<{
        items: any;
        total: any;
    }>;
    inventoryRecords(user: CurrentUserPayload, location: string, kind: string, page: string): Promise<{
        items: import("mongodb").WithId<import("bson").Document>[];
        total: number;
        page: number;
        kind: string;
        location: string;
    }>;
    records(user: CurrentUserPayload, location: string, status: string, page: string): Promise<{
        items: import("mongodb").WithId<import("bson").Document>[];
        total: number;
        page: number;
    }>;
    overview(user: CurrentUserPayload, from: string, to: string, location?: string): Promise<{
        events: {
            id: string;
            code: any;
            at: any;
            label: string;
            href: string;
        }[];
        alerts: {
            id: string;
            label: string;
            count: number;
            priority: string;
            href: string;
        }[];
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
        emptyMessage: string;
        updatedAt: string;
        from: string;
        to: string;
        location: string;
        missingOwnership: number;
        definitions: {
            pickups: string;
            completed: string;
            collected: string;
            purchase: string;
            current: string;
        };
        kpis: {
            total: number;
            completed: any;
            pending: number;
            netGrams: any;
            purchasePaise: number | null;
        };
        attention: {
            id: string;
            label: string;
            count: number;
            priority: string;
            href: string;
        }[];
        timeline: {
            label: string;
            completed: any;
            pending: any;
        }[];
        customerMix: import("bson").Document[];
        requests: import("bson").Document[];
        weights: import("bson").Document[];
        categoryValues: import("bson").Document[] | null;
        missingMeasuredPickups: any;
        productivity: import("bson").Document[];
        settlements: {
            available: boolean;
            reason?: string;
            total?: number;
            series?: {
                label: string;
                value: number;
            }[];
        };
    }>;
}
export declare class DashboardController {
    private readonly dashboard;
    constructor(dashboard: DashboardService);
    settlementExceptions(user: CurrentUserPayload, location?: string, page?: string): Promise<{
        items: any;
        total: any;
    }>;
    inventoryRecords(user: CurrentUserPayload, location?: string, kind?: string, page?: string): Promise<{
        items: import("mongodb").WithId<import("bson").Document>[];
        total: number;
        page: number;
        kind: string;
        location: string;
    }>;
    staffLocation(user: CurrentUserPayload, id: string, dto: StaffLocationDto): Promise<{
        id: string;
        divisionId: string;
    }>;
    locations(user: CurrentUserPayload): Promise<{
        canConsolidate: boolean;
        items: import("mongodb").WithId<import("bson").Document>[];
    }>;
    calendar(user: CurrentUserPayload, from?: string, to?: string, location?: string): Promise<{
        items: import("mongodb").WithId<import("bson").Document>[];
        total: number;
        truncated: boolean;
        holidays: import("mongodb").WithId<import("bson").Document>[];
        upcomingHolidays: import("mongodb").WithId<import("bson").Document>[];
        statuses: import("bson").Document[];
        from: string;
        to: string;
        location: string;
    }>;
    records(user: CurrentUserPayload, location?: string, status?: string, page?: string): Promise<{
        items: import("mongodb").WithId<import("bson").Document>[];
        total: number;
        page: number;
    }>;
    overview(user: CurrentUserPayload, from?: string, to?: string, location?: string): Promise<{
        events: {
            id: string;
            code: any;
            at: any;
            label: string;
            href: string;
        }[];
        alerts: {
            id: string;
            label: string;
            count: number;
            priority: string;
            href: string;
        }[];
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
        emptyMessage: string;
        updatedAt: string;
        from: string;
        to: string;
        location: string;
        missingOwnership: number;
        definitions: {
            pickups: string;
            completed: string;
            collected: string;
            purchase: string;
            current: string;
        };
        kpis: {
            total: number;
            completed: any;
            pending: number;
            netGrams: any;
            purchasePaise: number | null;
        };
        attention: {
            id: string;
            label: string;
            count: number;
            priority: string;
            href: string;
        }[];
        timeline: {
            label: string;
            completed: any;
            pending: any;
        }[];
        customerMix: import("bson").Document[];
        requests: import("bson").Document[];
        weights: import("bson").Document[];
        categoryValues: import("bson").Document[] | null;
        missingMeasuredPickups: any;
        productivity: import("bson").Document[];
        settlements: {
            available: boolean;
            reason?: string;
            total?: number;
            series?: {
                label: string;
                value: number;
            }[] | undefined;
        };
    }>;
}
export {};
