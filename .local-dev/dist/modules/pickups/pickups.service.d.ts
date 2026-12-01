import { Model } from 'mongoose';
import { DispatchPermission } from '../../common/security/dispatch-permission.js';
import { Pickup, PickupDocument } from './schemas/pickup.schema.js';
import { PickupEventDocument } from './schemas/pickup-event.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { PickupQrTokenDocument } from './schemas/pickup-qr-token.schema.js';
import { PickupStateMachineService } from './pickup-state-machine.service.js';
import { RequestPickupDto, UpdatePreparationDto, AssignPickupDto, ReassignPickupDto, CancelPickupDto, FailPickupDto, ReschedulePickupDto, UpdateCategoriesDto } from './dto/pickup.dto.js';
import { VerifyQrDto, RecordItemsDto, ApproveSummaryDto } from './dto/field-ops.dto.js';
import { SequenceService } from '../../common/database/sequence.service.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { AddressDocument } from '../customers/schemas/address.schema.js';
import { CustomerProfileDocument } from '../customers/schemas/customer-profile.schema.js';
import { UserDocument } from '../identity/schemas/user.schema.js';
import { TimeSlotDocument } from '../catalog/schemas/time-slot.schema.js';
import { WeightRangeDocument } from '../catalog/schemas/weight-range.schema.js';
import { EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { EmployeeDocumentDocument } from '../employees/schemas/employee-document.schema.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { OrderClassificationService } from '../routing/services/order-classification.service.js';
import { BulkAutoAssignService } from '../routing/services/bulk-auto-assign.service.js';
import { RouteRunsService } from '../routing/services/route-runs.service.js';
import { DivisionService } from '../routing/services/division.service.js';
import { AppSettingsService } from '../routing/services/app-settings.service.js';
import { HolidayService } from '../routing/services/holiday.service.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { DailyStatsService } from '../analytics/daily-stats.service.js';
export declare class PickupsService {
    private readonly pickupModel;
    private readonly qrTokenModel;
    private readonly addressModel;
    private readonly slotModel;
    private readonly weightRangeModel;
    private readonly employeeProfileModel;
    private readonly employeeDocModel;
    private readonly catalogService;
    private readonly stateMachine;
    private readonly sequenceService;
    private readonly outboxService?;
    private readonly dailyStatsService?;
    private readonly classificationService?;
    private readonly bulkAutoAssignService?;
    private readonly routeRunsService?;
    private readonly divisionService?;
    private readonly customerProfileModel?;
    private readonly userModel?;
    private readonly settingsService?;
    private readonly holidayService?;
    private readonly transactionRunner?;
    private readonly pickupEventModel?;
    private readonly dispatchPermission?;
    private readonly logger;
    constructor(pickupModel: Model<PickupDocument>, qrTokenModel: Model<PickupQrTokenDocument>, addressModel: Model<AddressDocument>, slotModel: Model<TimeSlotDocument>, weightRangeModel: Model<WeightRangeDocument>, employeeProfileModel: Model<EmployeeProfileDocument>, employeeDocModel: Model<EmployeeDocumentDocument>, catalogService: CatalogService, stateMachine: PickupStateMachineService, sequenceService: SequenceService, outboxService?: OutboxService | undefined, dailyStatsService?: DailyStatsService | undefined, classificationService?: OrderClassificationService | undefined, bulkAutoAssignService?: BulkAutoAssignService | undefined, routeRunsService?: RouteRunsService | undefined, divisionService?: DivisionService | undefined, customerProfileModel?: Model<CustomerProfileDocument> | undefined, userModel?: Model<UserDocument> | undefined, settingsService?: AppSettingsService | undefined, holidayService?: HolidayService | undefined, transactionRunner?: TransactionRunner | undefined, pickupEventModel?: Model<PickupEventDocument> | undefined, dispatchPermission?: DispatchPermission | undefined);
    private withEmployeePhone;
    private withCustomerContact;
    requestPickup(customerId: string, dto: RequestPickupDto, actor?: {
        userId: string;
        role: string;
        name?: string;
    }): Promise<PickupDocument>;
    updatePreparation(pickupId: string, customerId: string, dto: UpdatePreparationDto): Promise<PickupDocument>;
    reschedulePickup(pickupId: string, customerId: string, dto: ReschedulePickupDto): Promise<PickupDocument>;
    adminReschedulePickup(pickupId: string, adminUserId: string, dto: ReschedulePickupDto): Promise<PickupDocument>;
    private applyReschedule;
    updateCategories(pickupId: string, customerId: string, dto: UpdateCategoriesDto): Promise<PickupDocument>;
    assignPickup(pickupId: string, adminUserId: string, dto: AssignPickupDto): Promise<PickupDocument>;
    unassignPickup(pickupId: string, adminUserId: string, reason: string): Promise<PickupDocument>;
    reassignPickup(pickupId: string, adminUserId: string, dto: ReassignPickupDto): Promise<PickupDocument>;
    startJourney(pickupId: string, employeeUserId: string): Promise<PickupDocument>;
    markArrived(pickupId: string, employeeUserId: string): Promise<PickupDocument>;
    generateQrToken(pickupId: string, customerId: string): Promise<{
        qrToken: string;
        expiresAt: Date;
        pickupCode: string;
    }>;
    verifyQrToken(pickupId: string, employeeUserId: string, dto: VerifyQrDto): Promise<PickupDocument>;
    startPickup(pickupId: string, employeeUserId: string): Promise<PickupDocument>;
    recordItems(pickupId: string, employeeUserId: string, dto: RecordItemsDto): Promise<PickupDocument>;
    getSummary(pickupId: string, customerId: string): Promise<{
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
    approveSummary(pickupId: string, customerId: string, dto: ApproveSummaryDto): Promise<PickupDocument>;
    cancelPickup(pickupId: string, userId: string, role: string, dto: CancelPickupDto): Promise<PickupDocument>;
    failPickup(pickupId: string, userId: string, role: string, dto: FailPickupDto): Promise<PickupDocument>;
    getPickupById(pickupId: string, user: CurrentUserPayload): Promise<any>;
    listCustomerPickups(customerId: string, status?: PickupStatus): Promise<PickupDocument[]>;
    listEmployeePickups(employeeUserId: string, status?: PickupStatus): Promise<any[]>;
    listAdminPickups(status?: PickupStatus, date?: string): Promise<PickupDocument[]>;
    searchAdminPickups(options: {
        q?: string;
        status?: string;
        date?: string;
        pickupSize?: string;
        page: number;
        limit: number;
    }): Promise<{
        items: (import("mongoose").Document<unknown, {}, Pickup, {}, import("mongoose").DefaultSchemaOptions> & Pickup & {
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
}
