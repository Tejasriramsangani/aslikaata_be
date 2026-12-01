import type { Request } from 'express';
import { EmployeesService } from './employees.service.js';
import { CreateEmployeeProfileDto, UploadEmployeeDocumentDto, ReviewDocumentDto, ReviewEmployeeStatusDto, SetDutyDto } from './dto/employee.dto.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class EmployeesController {
    private readonly employeesService;
    constructor(employeesService: EmployeesService);
    createOrUpdateProfile(user: CurrentUserPayload, dto: CreateEmployeeProfileDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/employee-profile.schema.js").EmployeeProfile, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/employee-profile.schema.js").EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getProfile(user: CurrentUserPayload): Promise<{
        mobile: string | null;
        stats: {
            totalAssigned: number;
            completed: number;
            openJobs: number;
            todayJobs: number;
            totalWeightKg: number;
            totalPayoutRupees: number;
        };
        divisionId?: string | null;
        userId: string;
        employeeCode: string;
        fullName: string;
        dateOfBirth?: Date | null;
        gender?: string | null;
        status: import("./schemas/employee-profile.schema.js").EmployeeStatus;
        onDuty: boolean;
        dutyChangedAt?: Date | null;
        vehicleType?: string | null;
        vehicleNumber?: string | null;
        approvedAt?: Date | null;
        approvedBy?: string | null;
        suspendedReason?: string | null;
        activeDeviceId?: string | null;
        address?: Record<string, any> | null;
        pickerRequestId?: string | null;
        _id: import("mongoose").Types.ObjectId;
        __v: number;
    }>;
    setDuty(user: CurrentUserPayload, dto: SetDutyDto): Promise<{
        onDuty: boolean;
        dutyChangedAt: Date;
    }>;
    uploadDocument(user: CurrentUserPayload, dto: UploadEmployeeDocumentDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/employee-document.schema.js").EmployeeDocument, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/employee-document.schema.js").EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getMyDocuments(user: CurrentUserPayload): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/employee-document.schema.js").EmployeeDocument, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/employee-document.schema.js").EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    employeeDirectory(user: CurrentUserPayload, query: {
        divisionId?: string;
        page?: string;
        limit?: string;
        q?: string;
        accountStatus?: string;
        employeeStatus?: string;
        role?: string;
        duty?: string;
        sort?: string;
    }): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
        summary: any;
        scope: {
            timezone: string;
            date: string;
        };
    }>;
    employeeOverview(profileId: string, user: CurrentUserPayload): Promise<{
        id: string;
        employeeCode: string;
        fullName: string;
        mobile: string | null;
        role: UserRole;
        status: import("./schemas/employee-profile.schema.js").EmployeeStatus;
        accountStatus: import("../identity/schemas/user.schema.js").UserStatus | null;
        onDuty: boolean;
        dutyChangedAt: Date | null;
        joinedAt: any;
        vehicleType: string | null;
        vehicleNumber: string | null;
        assignedArea: null;
        hr: {
            dateOfBirth: Date | null;
            gender: string | null;
            approvedAt: Date | null;
            suspendedReason: string | null;
        } | null;
        activeAssignments: never[] | (import("mongoose").Document<unknown, {}, import("../pickups/schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("../pickups/schemas/pickup.schema.js").Pickup & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        } & Required<{
            _id: import("mongoose").Types.ObjectId;
        }>)[];
        availability: {
            date: string;
            timezone: string;
            todayLoad: number;
            dailyLimit: number;
            dutyEligible: boolean;
        };
    }>;
    employeePerformance(profileId: string): Promise<{
        totalAssigned: number;
        completed: any;
        active: any;
        cancelled: any;
        totalScrapCollectedKg: number;
        completedToday: any;
        scope: {
            timezone: string;
            date: string;
            attribution: string;
        };
    }>;
    employeePickups(profileId: string, query: {
        page?: string;
        limit?: string;
        q?: string;
        status?: string;
        from?: string;
        to?: string;
        sort?: string;
    }, user: CurrentUserPayload): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
        paymentVisible: boolean;
    }>;
    employeeActivity(profileId: string, page?: string, limit?: string): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
        coverage: string[];
    }>;
    employeeAssignments(profileId: string, query: {
        page?: string;
        limit?: string;
        eventPage?: string;
        q?: string;
        view?: string;
    }): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
        events: {
            items: any;
            total: any;
            page: number;
            limit: number;
        };
        summary: any;
        dailyCompletions: {
            date: string;
            completed: number;
        }[];
        scope: {
            date: string;
            timezone: string;
            completionRateDefinition: string;
        };
    }>;
    listAllEmployees(status?: string): Promise<any[]>;
    listPendingKyc(): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/employee-profile.schema.js").EmployeeProfile, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/employee-profile.schema.js").EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    getEmployeeDocuments(profileId: string, admin: CurrentUserPayload, req: Request): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/employee-document.schema.js").EmployeeDocument, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/employee-document.schema.js").EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    reviewDocument(docId: string, admin: CurrentUserPayload, dto: ReviewDocumentDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/employee-document.schema.js").EmployeeDocument, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/employee-document.schema.js").EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    approveEmployee(profileId: string, admin: CurrentUserPayload): Promise<import("mongoose").Document<unknown, {}, import("./schemas/employee-profile.schema.js").EmployeeProfile, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/employee-profile.schema.js").EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    setStatus(profileId: string, admin: CurrentUserPayload, dto: ReviewEmployeeStatusDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/employee-profile.schema.js").EmployeeProfile, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/employee-profile.schema.js").EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
}
