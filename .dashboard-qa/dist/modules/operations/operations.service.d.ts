import { OnModuleInit } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import type { Connection } from 'mongoose';
import { FuelLog, FuelLogDocument } from './schemas/fuel-log.schema.js';
import { MaintenanceLog, MaintenanceLogDocument } from './schemas/maintenance-log.schema.js';
import { IncidentalLog, IncidentalLogDocument } from './schemas/incidental-log.schema.js';
import { InwardVoucher, InwardVoucherDocument } from './schemas/inward-voucher.schema.js';
import { YardReconciliationDocument } from './schemas/yard-reconciliation.schema.js';
import { CashFloatDocument } from './schemas/cash-float.schema.js';
import { YardStock, YardStockDocument } from './schemas/yard-stock.schema.js';
import { OutwardDispatch, OutwardDispatchDocument } from './schemas/outward-dispatch.schema.js';
import { EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
export declare class OperationsService implements OnModuleInit {
    private readonly fuelLogModel;
    private readonly maintenanceLogModel;
    private readonly incidentalLogModel;
    private readonly inwardVoucherModel;
    private readonly yardReconciliationModel;
    private readonly cashFloatModel;
    private readonly yardStockModel;
    private readonly outwardDispatchModel;
    private readonly employeeProfileModel;
    private readonly connection;
    private readonly logger;
    constructor(fuelLogModel: Model<FuelLogDocument>, maintenanceLogModel: Model<MaintenanceLogDocument>, incidentalLogModel: Model<IncidentalLogDocument>, inwardVoucherModel: Model<InwardVoucherDocument>, yardReconciliationModel: Model<YardReconciliationDocument>, cashFloatModel: Model<CashFloatDocument>, yardStockModel: Model<YardStockDocument>, outwardDispatchModel: Model<OutwardDispatchDocument>, employeeProfileModel: Model<EmployeeProfileDocument>, connection: Connection);
    onModuleInit(): Promise<void>;
    private seedInitialOperationsData;
    getFuelLogs(): Promise<FuelLogDocument[]>;
    createFuelLog(data: Partial<FuelLog>): Promise<FuelLogDocument>;
    getMaintenanceLogs(): Promise<MaintenanceLogDocument[]>;
    createMaintenanceLog(data: Partial<MaintenanceLog>): Promise<MaintenanceLogDocument>;
    getIncidentalLogs(): Promise<IncidentalLogDocument[]>;
    createIncidentalLog(data: Partial<IncidentalLog>): Promise<IncidentalLogDocument>;
    inventoryScope(user: {
        userId: string;
        staffRole?: string;
    }, divisionId?: string): Promise<{
        divisionId: {
            $type: string;
        };
    } | {
        divisionId: Types.ObjectId;
    }>;
    private requireLocation;
    getInwardPickups(scope: object): Promise<import("mongodb").WithId<import("bson").Document>[]>;
    getInwardVouchers(channel?: string, scope?: object): Promise<InwardVoucherDocument[]>;
    createInwardVoucher(data: Partial<InwardVoucher>): Promise<InwardVoucherDocument>;
    getYardReconciliations(scope?: object): Promise<YardReconciliationDocument[]>;
    signOffReconciliation(id: string, notes?: string, user?: {
        userId: string;
        staffRole?: string;
    }): Promise<YardReconciliationDocument>;
    getCashFloats(date?: string): Promise<CashFloatDocument[]>;
    issueCashFloat(data: {
        employeeCode: string;
        employeeName: string;
        vehicleReg?: string;
        openingFloatRupees: number;
        issuedByAdmin?: string;
    }): Promise<CashFloatDocument>;
    settleCashFloat(id: string, data: {
        actualPhysicalCashReturnedRupees: number;
        auditNotes?: string;
    }): Promise<CashFloatDocument>;
    getYardStock(scope?: object): Promise<YardStockDocument[]>;
    createOrUpdateYardStock(data: Partial<YardStock>): Promise<YardStockDocument>;
    getOutwardDispatches(scope?: object): Promise<OutwardDispatchDocument[]>;
    createOutwardDispatch(data: Partial<OutwardDispatch>): Promise<OutwardDispatchDocument>;
    getEmployees(): Promise<any[]>;
    updateKycStatus(id: string, status: string): Promise<any>;
    private fraudAlerts;
    getFraudAlerts(): Promise<any[]>;
    updateFraudAlertStatus(id: string, status: string, notes?: string): Promise<any>;
    getUnitEconomicsAndPnL(timeWindow?: string): Promise<any>;
}
