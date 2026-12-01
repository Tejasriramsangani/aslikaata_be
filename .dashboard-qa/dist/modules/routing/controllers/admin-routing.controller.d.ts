import { DivisionService } from '../services/division.service.js';
import { VehicleService } from '../services/vehicle.service.js';
import { RouteScheduleService } from '../services/route-schedule.service.js';
import { HolidayService } from '../services/holiday.service.js';
import { RouteRunsService } from '../services/route-runs.service.js';
import { AppSettingsService } from '../services/app-settings.service.js';
import { OrderClassificationService } from '../services/order-classification.service.js';
import { AvailabilityService } from '../services/availability.service.js';
import { CatalogService } from '../../catalog/catalog.service.js';
import { Model } from 'mongoose';
import { Pickup, PickupDocument } from '../../pickups/schemas/pickup.schema.js';
export declare class AdminRoutingController {
    private readonly divisionService;
    private readonly vehicleService;
    private readonly routeScheduleService;
    private readonly holidayService;
    private readonly routeRunsService;
    private readonly appSettingsService;
    private readonly classificationService;
    private readonly availabilityService;
    private readonly catalogService;
    private readonly pickupModel;
    constructor(divisionService: DivisionService, vehicleService: VehicleService, routeScheduleService: RouteScheduleService, holidayService: HolidayService, routeRunsService: RouteRunsService, appSettingsService: AppSettingsService, classificationService: OrderClassificationService, availabilityService: AvailabilityService, catalogService: CatalogService, pickupModel: Model<PickupDocument>);
    employeeAvailability(employeeProfileId: string, date: string, excludePickupId?: string): Promise<{
        employee: {
            id: string;
            employeeCode: string;
            fullName: string;
            accountStatus: import("../../identity/schemas/user.schema.js").UserStatus | null;
            profileStatus: import("../../employees/schemas/employee-profile.schema.js").EmployeeStatus;
            onDuty: boolean;
            dutyChangedAt: Date | null;
        };
        date: string;
        timezone: string;
        restrictions: {
            workingDay: boolean;
            holiday: boolean;
            holidayCoverage: string;
            reasons: string[];
        };
        capacity: {
            dailyLimit: number;
            dayLoad: number;
            remaining: number;
            employeeSlotLimit: number;
        };
        slots: {
            id: string;
            displayLabel: any;
            startTime: any;
            endTime: any;
            isAvailable: boolean;
            reasons: string[];
            globalCapacity: number;
            globalBooked: number;
            globalRemaining: number;
            employeeSlotCapacity: number;
            employeeBooked: number;
            employeeRemaining: number;
            bookings: {
                id: string;
                pickupCode: any;
                status: any;
                scheduledDate: any;
                timeSlot: any;
                city: any;
            }[];
        }[];
        workload: {
            activeAssigned: number;
            scheduled: number;
            inProgress: number;
            completedToday: number;
            upcoming: (import("mongoose").Document<unknown, {}, Pickup, {}, import("mongoose").DefaultSchemaOptions> & Pickup & {
                _id: import("mongoose").Types.ObjectId;
            } & {
                __v: number;
            } & {
                id: string;
            } & Required<{
                _id: import("mongoose").Types.ObjectId;
            }>)[];
        };
        excludedPickupId: string | null;
    }>;
    getOrderRules(): Promise<{
        rules: {
            bulkLimitKg: number;
            routeFinalizeHoursBefore: number;
            autoAssignRetryMinutes: number;
            maxPickupsPerEmployeeSlot: number;
        };
        rangesPreview: {
            id: string;
            displayLabel: string;
            minKg: number;
            maxKg: number;
            orderType: "BULK" | "WEEKLY";
            isBoundaryAligned: boolean;
        }[];
    }>;
    updateOrderRules(body: {
        bulkLimitKg?: number;
        routeFinalizeHoursBefore?: number;
        autoAssignRetryMinutes?: number;
        maxPickupsPerEmployeeSlot?: number;
    }): Promise<any>;
    getPickupWorkingDays(): Promise<{
        days: number[];
    }>;
    updatePickupWorkingDays(body: {
        days?: unknown;
    }): Promise<{
        days: number[];
    }>;
    listDivisions(): Promise<(import("mongoose").Document<unknown, {}, import("../schemas/division.schema.js").Division, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/division.schema.js").Division & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createDivision(body: {
        name: string;
        code: string;
        pincodes?: string[];
        boundary?: any;
        isActive?: boolean;
    }): Promise<import("mongoose").Document<unknown, {}, import("../schemas/division.schema.js").Division, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/division.schema.js").Division & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    updateDivision(id: string, body: any): Promise<import("mongoose").Document<unknown, {}, import("../schemas/division.schema.js").Division, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/division.schema.js").Division & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    deleteDivision(id: string): Promise<{
        success: boolean;
    }>;
    listVehicles(): Promise<(import("mongoose").Document<unknown, {}, import("../schemas/vehicle.schema.js").Vehicle, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/vehicle.schema.js").Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createVehicle(body: {
        registrationNumber: string;
        name: string;
        vehicleType: string;
        capacityKg: number;
        maxStops: number;
        defaultEmployeeId?: string;
    }): Promise<import("mongoose").Document<unknown, {}, import("../schemas/vehicle.schema.js").Vehicle, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/vehicle.schema.js").Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    updateVehicle(id: string, body: any): Promise<import("mongoose").Document<unknown, {}, import("../schemas/vehicle.schema.js").Vehicle, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/vehicle.schema.js").Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    deleteVehicle(id: string): Promise<{
        success: boolean;
    }>;
    listRouteSchedules(): Promise<(import("mongoose").Document<unknown, {}, import("../schemas/route-schedule.schema.js").RouteSchedule, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/route-schedule.schema.js").RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createRouteSchedule(body: any): Promise<import("mongoose").Document<unknown, {}, import("../schemas/route-schedule.schema.js").RouteSchedule, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/route-schedule.schema.js").RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    updateRouteSchedule(id: string, body: any): Promise<import("mongoose").Document<unknown, {}, import("../schemas/route-schedule.schema.js").RouteSchedule, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/route-schedule.schema.js").RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    deleteRouteSchedule(id: string): Promise<{
        success: boolean;
    }>;
    listHolidays(): Promise<(import("mongoose").Document<unknown, {}, import("../schemas/holiday.schema.js").Holiday, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/holiday.schema.js").Holiday & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    previewHoliday(body: any): Promise<{
        date: string;
        affectedRunsCount: number;
        affectedPickupsCount: number;
        shiftsToDate: string;
    }>;
    createHoliday(body: any, user: any): Promise<{
        holiday: import("../schemas/holiday.schema.js").HolidayDocument;
        affectedRuns: number;
        affectedPickups: number;
    }>;
    deleteHoliday(id: string): Promise<{
        success: boolean;
    }>;
    listRouteRuns(date: string): Promise<(import("mongoose").Document<unknown, {}, import("../schemas/route-run.schema.js").RouteRun, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/route-run.schema.js").RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    generateRuns(): Promise<{
        createdCount: number;
    }>;
    finalizeRuns(date: string): Promise<{
        finalizedRuns: number;
        assignedPickups: number;
    }>;
    patchRouteRun(id: string, body: any): Promise<import("mongoose").Document<unknown, {}, import("../schemas/route-run.schema.js").RouteRun, {}, import("mongoose").DefaultSchemaOptions> & import("../schemas/route-run.schema.js").RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getDailyDispatchSummary(date?: string): Promise<{
        date: string;
        today: string;
        totalScheduled: number;
        unassigned: number;
        assigned: number;
        inProgress: number;
        completed: number;
        cancelled: number;
        overdue: number;
        availableEmployees: number;
        onDutyEmployees: number;
        dailyLimit: number;
    }>;
    getEmployeeWorkloads(date?: string): Promise<{
        date: string;
        dailyLimit: number;
        items: {
            id: string;
            divisionId: string | null;
            code: string;
            name: string;
            phone: any;
            loggedIn: boolean;
            onDuty: boolean;
            documentsValid: boolean;
            eligible: boolean;
            dailyLimit: number;
            assignedCount: number;
            remainingCapacity: number;
            utilizationPercent: number;
            slotDistribution: Record<string, number>;
            slotConflicts: string[];
            activePickupCodes: string[];
        }[];
    }>;
    getDailyPickups(date?: string, status?: string, timeSlotId?: string, employeeId?: string, q?: string, includeOverdue?: string): Promise<any[]>;
    getEmployeeDailyRoute(employeeId: string, date?: string): Promise<{
        date: string;
        employee: {
            id: string;
            name: string;
            code: string;
            phone: string;
            onDuty: boolean;
            status: import("../../employees/schemas/employee-profile.schema.js").EmployeeStatus;
        };
        vehicle: {
            id: string;
            name: string;
            registrationNumber: string;
            vehicleType: string;
            capacityKg: number;
            maxStops: number;
        } | null;
        summary: {
            totalStops: number;
            completedStops: number;
            inProgressStops: number;
            pendingStops: number;
            totalEstimatedWeightKg: number;
            vehicleCapacityKg: number;
            capacityUtilizationPercent: number;
        };
        stops: {
            stopNumber: any;
            pickupId: string;
            pickupCode: any;
            status: any;
            stageLabel: string;
            customerName: any;
            customerPhone: any;
            address: string;
            pincode: any;
            landmark: any;
            coordinates: {
                lat: any;
                lng: any;
            } | null;
            hasCoordinates: boolean;
            timeSlot: any;
            timeSlotId: any;
            estimatedWeightKg: number;
            estimatedWeightLabel: any;
            categories: any;
            directionsUrl: string;
            mapUrl: string;
        }[];
        conflicts: string[];
    }>;
    updateEmployeeRouteSequence(body: {
        employeeId: string;
        date: string;
        pickupIds: string[];
        reason?: string;
    }, admin: any): Promise<{
        success: boolean;
        updatedCount: number;
        date: string;
        employeeProfileId: string;
    }>;
    getFleetSummary(date?: string): Promise<{
        date: string;
        totalVehicles: number;
        activeVehicles: number;
        vehicles: {
            id: string;
            name: any;
            registrationNumber: any;
            vehicleType: any;
            divisionId: string | null;
            capacityKg: any;
            maxStops: any;
            assignedStops: number;
            totalEstimatedKg: number;
            utilizationPercent: number;
            status: string;
            assignedEmployeeName: string | null;
        }[];
    }>;
    getUnassignedQueue(date?: string): Promise<(import("mongoose").Document<unknown, {}, import("mongoose").Document<unknown, {}, Pickup, {}, import("mongoose").DefaultSchemaOptions> & Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").Document<unknown, {}, Pickup, {}, import("mongoose").DefaultSchemaOptions> & Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    } & Required<{
        _id: import("mongoose").Types.ObjectId;
    }>)[]>;
    getAssignedQueue(date?: string): Promise<(import("mongoose").Document<unknown, {}, import("mongoose").Document<unknown, {}, Pickup, {}, import("mongoose").DefaultSchemaOptions> & Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").Document<unknown, {}, Pickup, {}, import("mongoose").DefaultSchemaOptions> & Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    } & Required<{
        _id: import("mongoose").Types.ObjectId;
    }>)[]>;
}
