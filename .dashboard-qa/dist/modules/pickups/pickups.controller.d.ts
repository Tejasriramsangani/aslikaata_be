import { DispatchPermission } from '../../common/security/dispatch-permission.js';
import { PickupsService } from './pickups.service.js';
import { RequestPickupDto, AdminRequestPickupDto, UpdatePreparationDto, AssignPickupDto, CancelPickupDto, FailPickupDto, ReschedulePickupDto, UpdateCategoriesDto, UnassignPickupDto, ReassignPickupDto } from './dto/pickup.dto.js';
import { VerifyQrDto, RecordItemsDto, ApproveSummaryDto } from './dto/field-ops.dto.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class PickupsController {
    private readonly pickupsService;
    private readonly dispatchPermission?;
    constructor(pickupsService: PickupsService, dispatchPermission?: DispatchPermission | undefined);
    requestPickup(user: CurrentUserPayload, dto: RequestPickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    requestPickupForCustomer(admin: CurrentUserPayload, dto: AdminRequestPickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    updatePreparation(user: CurrentUserPayload, pickupId: string, dto: UpdatePreparationDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    reschedulePickup(user: CurrentUserPayload, pickupId: string, dto: ReschedulePickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    updateCategories(user: CurrentUserPayload, pickupId: string, dto: UpdateCategoriesDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    listCustomerPickups(user: CurrentUserPayload, status?: PickupStatus): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    getQrToken(user: CurrentUserPayload, pickupId: string): Promise<{
        qrToken: string;
        expiresAt: Date;
        pickupCode: string;
    }>;
    getSummary(user: CurrentUserPayload, pickupId: string): Promise<{
        pickupCode: string;
        status: PickupStatus;
        summaryHash: string | null;
        isApproved: boolean;
        items: {
            productName: string;
            grossWeightGrams: number;
            grossWeightKg: string;
            wastageGrams: number;
            wastageKg: string;
            netWeightGrams: number;
            netWeightKg: string;
            wastageReason: string | null | undefined;
            ratePerKgPaise: number;
            ratePerKgRupees: string;
            amountPaise: number;
            amountRupees: string;
        }[];
        totals: {
            grossWeightGrams: number;
            grossWeightKg: string;
            wastageGrams: number;
            wastageKg: string;
            netWeightGrams: number;
            netWeightKg: string;
            totalAmountPaise: number;
            totalAmountRupees: string;
        };
    }>;
    approveSummary(user: CurrentUserPayload, pickupId: string, dto: ApproveSummaryDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    customerCancelPickup(user: CurrentUserPayload, pickupId: string, dto: CancelPickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    listEmployeePickups(user: CurrentUserPayload, status?: PickupStatus): Promise<any[]>;
    startJourney(user: CurrentUserPayload, pickupId: string): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    markArrived(user: CurrentUserPayload, pickupId: string): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    verifyQr(user: CurrentUserPayload, pickupId: string, dto: VerifyQrDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    startPickup(user: CurrentUserPayload, pickupId: string): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    recordItems(user: CurrentUserPayload, pickupId: string, dto: RecordItemsDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    failPickup(user: CurrentUserPayload, pickupId: string, dto: FailPickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    searchAdminPickups(q?: string, status?: string, date?: string, pickupSize?: string, page?: string, limit?: string): Promise<{
        items: (import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        } & Required<{
            _id: import("mongoose").Types.ObjectId;
        }>)[];
        total: number;
        page: number;
        limit: number;
    }>;
    listAdminPickups(status?: PickupStatus, date?: string, user?: CurrentUserPayload): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[] | {
        _id: any;
        pickupCode: any;
        customerId: any;
        addressSnapshot: any;
        scheduledDate: any;
        timeSlotSnapshot: any;
        estimatedWeightSnapshot: any;
        pickupSize: any;
        categories: any;
        status: any;
        assignment: any;
        timestamps: any;
        preparation: any;
    }[]>;
    assignPickup(admin: CurrentUserPayload, pickupId: string, dto: AssignPickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    unassignPickup(pickupId: string, admin: CurrentUserPayload, dto: UnassignPickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    reassignPickup(pickupId: string, admin: CurrentUserPayload, dto: ReassignPickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    dispatchCapabilities(): Record<import("../../common/security/dispatch-permission.js").DispatchAction, boolean>;
    adminReschedulePickup(admin: CurrentUserPayload, pickupId: string, dto: ReschedulePickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    adminCancelPickup(admin: CurrentUserPayload, pickupId: string, dto: CancelPickupDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/pickup.schema.js").Pickup, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/pickup.schema.js").Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getPickupById(user: CurrentUserPayload, pickupId: string): Promise<any>;
}
