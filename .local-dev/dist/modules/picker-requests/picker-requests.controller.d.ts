import type { Request } from 'express';
import { PickerRequestsService } from './picker-requests.service.js';
import { CreatePickerRequestDto, ListPickerRequestsQuery, RejectPickerRequestDto } from './dto/picker-request.dto.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
declare class StatusQuery {
    mobile: string;
}
export declare class PickerRequestsPublicController {
    private readonly service;
    constructor(service: PickerRequestsService);
    submit(dto: CreatePickerRequestDto, req: Request): Promise<{
        requestCode: string;
        status: import("./schemas/picker-request.schema.js").PickerRequestStatus;
        message: string;
    }>;
    status(query: StatusQuery): Promise<{
        found: boolean;
        requestCode?: undefined;
        status?: undefined;
        submittedAt?: undefined;
        reviewedAt?: undefined;
        rejectionReason?: undefined;
    } | {
        found: boolean;
        requestCode: string;
        status: import("./schemas/picker-request.schema.js").PickerRequestStatus;
        submittedAt: Date;
        reviewedAt: Date | null;
        rejectionReason: string | null | undefined;
    }>;
}
export declare class PickerRequestsAdminController {
    private readonly service;
    constructor(service: PickerRequestsService);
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
            status: import("./schemas/picker-request.schema.js").PickerRequestStatus;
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
    approve(id: string, admin: CurrentUserPayload): Promise<{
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
        status: import("./schemas/picker-request.schema.js").PickerRequestStatus;
        reviewedByName: string | null;
        reviewedAt: Date | null;
        rejectionReason: string | null;
        employeeCode: string | null;
        createdAt: Date;
    }>;
    reject(id: string, dto: RejectPickerRequestDto, admin: CurrentUserPayload): Promise<{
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
        status: import("./schemas/picker-request.schema.js").PickerRequestStatus;
        reviewedByName: string | null;
        reviewedAt: Date | null;
        rejectionReason: string | null;
        employeeCode: string | null;
        createdAt: Date;
    }>;
}
export {};
