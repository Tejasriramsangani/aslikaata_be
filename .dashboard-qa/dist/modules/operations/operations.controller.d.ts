import { OperationsService } from './operations.service.js';
export declare class OperationsController {
    private readonly operationsService;
    constructor(operationsService: OperationsService);
    getFuelLogs(): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/fuel-log.schema.js").FuelLog, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/fuel-log.schema.js").FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createFuelLog(body: any): Promise<import("mongoose").Document<unknown, {}, import("./schemas/fuel-log.schema.js").FuelLog, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/fuel-log.schema.js").FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getMaintenanceLogs(): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/maintenance-log.schema.js").MaintenanceLog, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/maintenance-log.schema.js").MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createMaintenanceLog(body: any): Promise<import("mongoose").Document<unknown, {}, import("./schemas/maintenance-log.schema.js").MaintenanceLog, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/maintenance-log.schema.js").MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getIncidentalLogs(): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/incidental-log.schema.js").IncidentalLog, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/incidental-log.schema.js").IncidentalLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createIncidentalLog(body: any): Promise<import("mongoose").Document<unknown, {}, import("./schemas/incidental-log.schema.js").IncidentalLog, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/incidental-log.schema.js").IncidentalLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getInwardPickups(location: string, user: any): Promise<import("mongodb").WithId<import("bson").Document>[]>;
    getInwardVouchers(channel: string, location: string, user: any): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/inward-voucher.schema.js").InwardVoucher, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/inward-voucher.schema.js").InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createInwardVoucher(body: any, user: any): Promise<import("mongoose").Document<unknown, {}, import("./schemas/inward-voucher.schema.js").InwardVoucher, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/inward-voucher.schema.js").InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getYardReconciliations(location: string, user: any): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/yard-reconciliation.schema.js").YardReconciliation, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/yard-reconciliation.schema.js").YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    signOffReconciliation(id: string, notes: string | undefined, user: any): Promise<import("mongoose").Document<unknown, {}, import("./schemas/yard-reconciliation.schema.js").YardReconciliation, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/yard-reconciliation.schema.js").YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getCashFloats(date?: string): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/cash-float.schema.js").CashFloat, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/cash-float.schema.js").CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    issueCashFloat(body: any, user: any): Promise<import("mongoose").Document<unknown, {}, import("./schemas/cash-float.schema.js").CashFloat, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/cash-float.schema.js").CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    settleCashFloat(id: string, body: {
        actualPhysicalCashReturnedRupees: number;
        auditNotes?: string;
    }): Promise<import("mongoose").Document<unknown, {}, import("./schemas/cash-float.schema.js").CashFloat, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/cash-float.schema.js").CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getYardStock(location: string, user: any): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/yard-stock.schema.js").YardStock, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/yard-stock.schema.js").YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createOrUpdateYardStock(body: any, user: any): Promise<import("mongoose").Document<unknown, {}, import("./schemas/yard-stock.schema.js").YardStock, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/yard-stock.schema.js").YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getOutwardDispatches(location: string, user: any): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/outward-dispatch.schema.js").OutwardDispatch, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/outward-dispatch.schema.js").OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createOutwardDispatch(body: any, user: any): Promise<import("mongoose").Document<unknown, {}, import("./schemas/outward-dispatch.schema.js").OutwardDispatch, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/outward-dispatch.schema.js").OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getEmployees(): Promise<any[]>;
    updateKycStatus(id: string, status: string): Promise<any>;
    getUnitEconomicsAndPnL(timeWindow?: string): Promise<any>;
    getFraudAlerts(): Promise<any[]>;
    updateFraudAlertStatus(id: string, status: string, notes?: string): Promise<any>;
}
