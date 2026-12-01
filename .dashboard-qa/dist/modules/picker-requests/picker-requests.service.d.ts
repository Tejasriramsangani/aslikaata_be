import { Model } from 'mongoose';
import { PickerRequestDocument, PickerRequestStatus } from './schemas/picker-request.schema.js';
import { CreatePickerRequestDto, ListPickerRequestsQuery } from './dto/picker-request.dto.js';
import { UserDocument } from '../identity/schemas/user.schema.js';
import { EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { SequenceService } from '../../common/database/sequence.service.js';
import type { ISmsService } from '../identity/sms/sms.interface.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
export declare class PickerRequestsService {
    private readonly requestModel;
    private readonly userModel;
    private readonly profileModel;
    private readonly auditLogModel;
    private readonly adminModel;
    private readonly sequenceService;
    private readonly notifications;
    private readonly realtimeGateway;
    private readonly smsService;
    private readonly logger;
    private readonly ipHits;
    constructor(requestModel: Model<PickerRequestDocument>, userModel: Model<UserDocument>, profileModel: Model<EmployeeProfileDocument>, auditLogModel: Model<AuditLogDocument>, adminModel: Model<AdminCredentialDocument>, sequenceService: SequenceService, notifications: NotificationsService, realtimeGateway: RealtimeGateway, smsService: ISmsService);
    private checkRateLimit;
    submit(dto: CreatePickerRequestDto, ip?: string): Promise<{
        requestCode: string;
        status: PickerRequestStatus;
        message: string;
    }>;
    getStatus(mobile: string): Promise<{
        found: boolean;
        requestCode?: undefined;
        status?: undefined;
        submittedAt?: undefined;
        reviewedAt?: undefined;
        rejectionReason?: undefined;
    } | {
        found: boolean;
        requestCode: string;
        status: PickerRequestStatus;
        submittedAt: Date;
        reviewedAt: Date | null;
        rejectionReason: string | null | undefined;
    }>;
    private toView;
    list(query: ListPickerRequestsQuery): Promise<{
        items: {
            id: string;
            requestCode: string;
            fullName: string;
            mobile: string;
            alternateMobile: string | null;
            email: string | null;
            address: {
                line1: string;
                area: string;
                landmark?: string | null;
                city: string;
                district?: string | null;
                state: string;
                pincode: string;
            };
            workType: import("./schemas/picker-request.schema.js").PickerWorkType;
            vehicleType: import("./schemas/picker-request.schema.js").PickerVehicleType;
            vehicleLabel: string;
            vehicleNumber: string | null;
            experienceYears: number;
            availability: import("./schemas/picker-request.schema.js").PickerAvailability;
            about: string | null;
            status: PickerRequestStatus;
            reviewedByName: string | null;
            reviewedAt: Date | null;
            rejectionReason: string | null;
            employeeCode: string | null;
            createdAt: Date;
        }[];
        counts: Record<string, number>;
    }>;
    pendingCount(): Promise<{
        pending: number;
    }>;
    private load;
    private adminName;
    approve(id: string, admin: {
        userId: string;
    }): Promise<{
        id: string;
        requestCode: string;
        fullName: string;
        mobile: string;
        alternateMobile: string | null;
        email: string | null;
        address: {
            line1: string;
            area: string;
            landmark?: string | null;
            city: string;
            district?: string | null;
            state: string;
            pincode: string;
        };
        workType: import("./schemas/picker-request.schema.js").PickerWorkType;
        vehicleType: import("./schemas/picker-request.schema.js").PickerVehicleType;
        vehicleLabel: string;
        vehicleNumber: string | null;
        experienceYears: number;
        availability: import("./schemas/picker-request.schema.js").PickerAvailability;
        about: string | null;
        status: PickerRequestStatus;
        reviewedByName: string | null;
        reviewedAt: Date | null;
        rejectionReason: string | null;
        employeeCode: string | null;
        createdAt: Date;
    }>;
    reject(id: string, reason: string, admin: {
        userId: string;
    }): Promise<{
        id: string;
        requestCode: string;
        fullName: string;
        mobile: string;
        alternateMobile: string | null;
        email: string | null;
        address: {
            line1: string;
            area: string;
            landmark?: string | null;
            city: string;
            district?: string | null;
            state: string;
            pincode: string;
        };
        workType: import("./schemas/picker-request.schema.js").PickerWorkType;
        vehicleType: import("./schemas/picker-request.schema.js").PickerVehicleType;
        vehicleLabel: string;
        vehicleNumber: string | null;
        experienceYears: number;
        availability: import("./schemas/picker-request.schema.js").PickerAvailability;
        about: string | null;
        status: PickerRequestStatus;
        reviewedByName: string | null;
        reviewedAt: Date | null;
        rejectionReason: string | null;
        employeeCode: string | null;
        createdAt: Date;
    }>;
}
