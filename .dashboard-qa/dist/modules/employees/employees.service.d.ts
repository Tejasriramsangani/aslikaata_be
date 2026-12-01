import { OnModuleInit } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { EmployeeProfileDocument, EmployeeStatus } from './schemas/employee-profile.schema.js';
import { EmployeeDocumentDocument } from './schemas/employee-document.schema.js';
import { UserDocument, UserRole, UserStatus } from '../identity/schemas/user.schema.js';
import { CreateEmployeeProfileDto, UploadEmployeeDocumentDto, ReviewDocumentDto, ReviewEmployeeStatusDto } from './dto/employee.dto.js';
import { SequenceService } from '../../common/database/sequence.service.js';
import { Pickup, PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { PickupEventDocument } from '../pickups/schemas/pickup-event.schema.js';
import { SessionDocument } from '../identity/schemas/session.schema.js';
import { AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { OutboxService } from '../outbox/outbox.service.js';
export declare class EmployeesService implements OnModuleInit {
    private readonly profileModel;
    private readonly documentModel;
    private readonly userModel;
    private readonly auditLogModel;
    private readonly sequenceService;
    private readonly outboxService?;
    private readonly pickupModel?;
    private readonly sessionModel?;
    private readonly pickupEventModel?;
    private readonly logger;
    constructor(profileModel: Model<EmployeeProfileDocument>, documentModel: Model<EmployeeDocumentDocument>, userModel: Model<UserDocument>, auditLogModel: Model<AuditLogDocument>, sequenceService: SequenceService, outboxService?: OutboxService | undefined, pickupModel?: Model<PickupDocument> | undefined, sessionModel?: Model<SessionDocument> | undefined, pickupEventModel?: Model<PickupEventDocument> | undefined);
    onModuleInit(): Promise<void>;
    createOrUpdateProfile(userId: string, dto: CreateEmployeeProfileDto): Promise<EmployeeProfileDocument>;
    getProfile(userId: string): Promise<EmployeeProfileDocument>;
    getMyProfile(userId: string): Promise<{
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
        status: EmployeeStatus;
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
        _id: Types.ObjectId;
        __v: number;
    }>;
    setDuty(userId: string, onDuty: boolean): Promise<{
        onDuty: boolean;
        dutyChangedAt: Date;
    }>;
    uploadDocument(userId: string, dto: UploadEmployeeDocumentDto): Promise<EmployeeDocumentDocument>;
    getMyDocuments(userId: string): Promise<EmployeeDocumentDocument[]>;
    listPendingKyc(): Promise<EmployeeProfileDocument[]>;
    employeeDirectory(query: {
        divisionId?: string;
        page?: string;
        limit?: string;
        q?: string;
        accountStatus?: string;
        employeeStatus?: string;
        role?: string;
        duty?: string;
        sort?: string;
    }, admin?: {
        userId: string;
        staffRole?: string;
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
    employeeOverview(profileId: string, includeHr?: boolean): Promise<{
        id: string;
        employeeCode: string;
        fullName: string;
        mobile: string | null;
        role: UserRole;
        status: EmployeeStatus;
        accountStatus: UserStatus | null;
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
        activeAssignments: never[] | (import("mongoose").Document<unknown, {}, Pickup, {}, import("mongoose").DefaultSchemaOptions> & Pickup & {
            _id: Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        } & Required<{
            _id: Types.ObjectId;
        }>)[];
        availability: {
            date: string;
            timezone: string;
            todayLoad: number;
            dailyLimit: number;
            dutyEligible: boolean;
        };
    }>;
    private assertEmployee;
    private employeePickupIds;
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
    employeePickupHistory(profileId: string, query: {
        page?: string;
        limit?: string;
        q?: string;
        status?: string;
        from?: string;
        to?: string;
        sort?: string;
    }, includeFinancial: boolean): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
        paymentVisible: boolean;
    }>;
    employeeActivity(profileId: string, pageValue?: string, limitValue?: string): Promise<{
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
    getEmployeeDocumentsForAdmin(profileId: string, adminUserId: string, ipAddress?: string): Promise<EmployeeDocumentDocument[]>;
    reviewDocument(docId: string, adminUserId: string, dto: ReviewDocumentDto): Promise<EmployeeDocumentDocument>;
    approveEmployee(profileId: string, adminUserId: string): Promise<EmployeeProfileDocument>;
    setEmployeeStatus(profileId: string, adminUserId: string, dto: ReviewEmployeeStatusDto): Promise<EmployeeProfileDocument>;
}
