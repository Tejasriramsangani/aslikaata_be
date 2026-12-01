import { Model } from 'mongoose';
import { PickupDocument } from './schemas/pickup.schema.js';
import { PickupEvent, PickupEventDocument } from './schemas/pickup-event.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { Settlement, SettlementDocument } from '../settlements/schemas/settlement.schema.js';
export interface OperationalExceptionItem {
    id: string;
    pickupCode: string;
    status: string;
    customerName: string;
    customerPhone: string;
    address: string;
    city: string;
    scheduledDate: string;
    preferredSlot: string;
    timeSlotId?: string;
    assignedEmployee?: {
        id?: string;
        name?: string;
        code?: string;
        vehicleNumber?: string;
        vehicleType?: string;
    } | null;
    primaryException: string;
    exceptionTypes: string[];
    severity: 'CRITICAL' | 'WARNING' | 'INFO';
    reason: string;
    lastActivityAt: string;
    minutesSinceLastActivity: number;
    netWeightKg?: number;
    totalAmount?: number;
}
export declare class AdminPickupActivityController {
    private readonly pickups;
    private readonly events;
    private readonly settlements;
    constructor(pickups: Model<PickupDocument>, events: Model<PickupEventDocument>, settlements: Model<SettlementDocument>);
    private findPickup;
    getOperationalExceptions(date?: string, type?: string, employeeId?: string, q?: string, page?: string, limit?: string): Promise<{
        counts: {
            totalExceptions: number;
            overdue: number;
            unassigned: number;
            missedSchedule: number;
            stalled: number;
            paymentPending: number;
            failed: number;
            cancelled: number;
        };
        items: OperationalExceptionItem[];
        pagination: {
            page: number;
            limit: number;
            total: number;
            totalPages: number;
        };
    }>;
    getOperationalHistory(date?: string, employeeId?: string, status?: string, page?: string, limit?: string): Promise<{
        items: {
            id: string;
            pickupId: string;
            eventType: string;
            fromStatus: PickupStatus;
            toStatus: PickupStatus;
            occurredAt: any;
            actor: {
                role: string;
                name: string | null;
                userId: string | null;
            };
            payload: Record<string, any>;
            displayTitle: string;
            displayDescription: string;
            stageCategory: string;
        }[];
        pagination: {
            page: number;
            limit: number;
            total: number;
            totalPages: number;
        };
    }>;
    activity(id: string): Promise<{
        pickup: {
            id: string;
            pickupCode: string;
            status: PickupStatus;
            scheduledDate: string;
            preferredSlot: string;
            timeSlotId: string | undefined;
            customerName: any;
            customerPhone: any;
            address: string;
            pincode: string;
            assignment: {
                employeeProfileId: string;
                employeeName: string;
                employeeCode: string;
                vehicleType: string;
                vehicleNumber: string;
                assignedAt: Date;
            } | null;
            stopSequence: number | null;
            closure: import("./schemas/pickup.schema.js").PickupClosure;
            timestamps: import("./schemas/pickup.schema.js").PickupTimestamps;
            createdAt: any;
            updatedAt: any;
            minutesSinceLastActivity: number;
            exceptions: string[];
        };
        events: {
            _id: string;
            eventType: string;
            fromStatus: PickupStatus;
            toStatus: PickupStatus;
            occurredAt: any;
            actor: {
                role: string;
                name: string | null;
                userId: string | null;
            };
            payload: Record<string, any>;
            displayTitle: string;
            displayDescription: string;
            stageCategory: string;
        }[];
        items: {
            categoryId: string;
            productName: string;
            grossWeightGrams: number;
            wastageGrams: number;
            netWeightGrams: number;
            ratePerKgSnapshot: number;
            amount: number;
        }[];
        totals: {
            grossWeightGrams: number;
            wastageGrams: number;
            netWeightGrams: number;
            totalAmount: number;
        };
        settlement: (import("mongoose").Document<unknown, {}, Settlement, {}, import("mongoose").DefaultSchemaOptions> & Settlement & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        } & Required<{
            _id: import("mongoose").Types.ObjectId;
        }>) | null;
    }>;
    assignmentHistory(id: string): Promise<{
        items: (import("mongoose").Document<unknown, {}, PickupEvent, {}, import("mongoose").DefaultSchemaOptions> & PickupEvent & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        } & Required<{
            _id: import("mongoose").Types.ObjectId;
        }>)[];
        limit: number;
    }>;
    payment(id: string): Promise<{
        settlement: (import("mongoose").Document<unknown, {}, Settlement, {}, import("mongoose").DefaultSchemaOptions> & Settlement & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        } & Required<{
            _id: import("mongoose").Types.ObjectId;
        }>) | null;
    }>;
}
