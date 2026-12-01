import { Model } from 'mongoose';
import { OrderClassificationService } from './order-classification.service.js';
import { DivisionService } from './division.service.js';
import { RouteScheduleService } from './route-schedule.service.js';
import { HolidayService } from './holiday.service.js';
import { AppSettingsService } from './app-settings.service.js';
import { AddressDocument } from '../../customers/schemas/address.schema.js';
import { CustomerProfileDocument } from '../../customers/schemas/customer-profile.schema.js';
import { WeightRangeDocument } from '../../catalog/schemas/weight-range.schema.js';
import { TimeSlotDocument } from '../../catalog/schemas/time-slot.schema.js';
import { Pickup, PickupDocument } from '../../pickups/schemas/pickup.schema.js';
import { EmployeeProfileDocument, EmployeeStatus } from '../../employees/schemas/employee-profile.schema.js';
import { EmployeeDocumentDocument } from '../../employees/schemas/employee-document.schema.js';
import { UserDocument, UserStatus } from '../../identity/schemas/user.schema.js';
export interface AvailabilityResponse {
    mode: 'SLOTS' | 'ROUTE_DAYS';
    helperText?: string;
    outOfCoverage?: boolean;
    slotsMode?: {
        dates: Array<{
            iso: string;
            label: string;
            dayNum: number;
            monthStr: string;
            weekday: string;
        }>;
        timeSlots: Array<{
            id: string;
            period: 'morning' | 'afternoon' | 'evening';
            displayLabel: string;
            startTime: string;
            endTime: string;
            isAvailable: boolean;
        }>;
        slotsByDate?: Record<string, Array<{
            id: string;
            isAvailable: boolean;
            remaining: number;
        }>>;
    };
    routeDaysMode?: {
        dates: Array<{
            iso: string;
            weekday: string;
            dayNum: number;
            monthStr: string;
            windowLabel: string;
            startTime: string;
            endTime: string;
            routeScheduleId?: string;
        }>;
        divisionName?: string;
    };
}
export declare class AvailabilityService {
    private readonly addressModel;
    private readonly weightRangeModel;
    private readonly timeSlotModel;
    private readonly pickupModel;
    private readonly classificationService;
    private readonly divisionService;
    private readonly routeScheduleService;
    private readonly holidayService;
    private readonly settingsService;
    private readonly employeeProfileModel?;
    private readonly userModel?;
    private readonly employeeDocModel?;
    private readonly customerProfileModel?;
    private readonly logger;
    constructor(addressModel: Model<AddressDocument>, weightRangeModel: Model<WeightRangeDocument>, timeSlotModel: Model<TimeSlotDocument>, pickupModel: Model<PickupDocument>, classificationService: OrderClassificationService, divisionService: DivisionService, routeScheduleService: RouteScheduleService, holidayService: HolidayService, settingsService: AppSettingsService, employeeProfileModel?: Model<EmployeeProfileDocument> | undefined, userModel?: Model<UserDocument> | undefined, employeeDocModel?: Model<EmployeeDocumentDocument> | undefined, customerProfileModel?: Model<CustomerProfileDocument> | undefined);
    getEmployeeAvailability(employeeProfileId: string, date: string, excludePickupId?: string): Promise<{
        employee: {
            id: string;
            employeeCode: string;
            fullName: string;
            accountStatus: UserStatus | null;
            profileStatus: EmployeeStatus;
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
    getAvailability(addressId: string, weightRangeId: string): Promise<AvailabilityResponse>;
    private getBulkSlotsAvailability;
    private getWeeklyRouteDaysAvailability;
    getDailyDispatchSummary(date: string): Promise<{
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
    getEmployeeWorkloads(date: string): Promise<{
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
    getDailyPickups(options: {
        date: string;
        status?: string;
        timeSlotId?: string;
        employeeId?: string;
        q?: string;
        includeOverdue?: boolean;
    }): Promise<any[]>;
}
