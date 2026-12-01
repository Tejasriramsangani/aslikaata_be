import { Model } from 'mongoose';
import { RouteRunDocument, RouteRunStatus } from '../schemas/route-run.schema.js';
import { RouteScheduleDocument } from '../schemas/route-schedule.schema.js';
import { VehicleDocument } from '../schemas/vehicle.schema.js';
import { HolidayService } from './holiday.service.js';
import { PickupDocument } from '../../pickups/schemas/pickup.schema.js';
import { PickupEventDocument } from '../../pickups/schemas/pickup-event.schema.js';
import { EmployeeProfileDocument } from '../../employees/schemas/employee-profile.schema.js';
import { UserDocument } from '../../identity/schemas/user.schema.js';
export declare class RouteRunsService {
    private readonly routeRunModel;
    private readonly scheduleModel;
    private readonly vehicleModel;
    private readonly pickupModel;
    private readonly eventModel;
    private readonly holidayService;
    private readonly employeeProfileModel?;
    private readonly userModel?;
    private readonly logger;
    constructor(routeRunModel: Model<RouteRunDocument>, scheduleModel: Model<RouteScheduleDocument>, vehicleModel: Model<VehicleDocument>, pickupModel: Model<PickupDocument>, eventModel: Model<PickupEventDocument>, holidayService: HolidayService, employeeProfileModel?: Model<EmployeeProfileDocument> | undefined, userModel?: Model<UserDocument> | undefined);
    generateRunsForNext14Days(): Promise<{
        createdCount: number;
    }>;
    placeWeeklyPickup(pickup: PickupDocument, divisionId: string): Promise<RouteRunDocument | null>;
    finalizeRunsForDate(date: string): Promise<{
        finalizedRuns: number;
        assignedPickups: number;
    }>;
    getTodayRouteForEmployee(employeeProfileId: string, dateStr?: string): Promise<any>;
    findRunsByDate(date: string): Promise<RouteRunDocument[]>;
    patchRun(id: string, dto: {
        employeeProfileId?: string;
        status?: RouteRunStatus;
        reorderStops?: Array<{
            pickupId: string;
            sequence: number;
        }>;
    }): Promise<RouteRunDocument>;
    getEmployeeDailyRoute(employeeProfileId: string, date: string): Promise<{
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
    updateEmployeeRouteSequence(employeeProfileId: string, date: string, pickupIds: string[], adminUserId?: string, reason?: string): Promise<{
        success: boolean;
        updatedCount: number;
        date: string;
        employeeProfileId: string;
    }>;
    getFleetSummary(date: string): Promise<{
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
}
