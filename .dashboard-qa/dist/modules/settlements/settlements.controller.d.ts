import { SettlementsService } from './settlements.service.js';
import { RecordSettlementDto, VerifyClosingOtpDto, CreateDonationRecipientDto, QuerySettlementsDto } from './dto/settlement.dto.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class SettlementsController {
    private readonly settlementsService;
    constructor(settlementsService: SettlementsService);
    recordSettlement(user: CurrentUserPayload, pickupId: string, dto: RecordSettlementDto): Promise<{
        settlement: import("./schemas/settlement.schema.js").SettlementDocument;
        message: string;
    }>;
    verifyClosingOtp(user: CurrentUserPayload, pickupId: string, dto: VerifyClosingOtpDto): Promise<{
        pickup: import("../pickups/schemas/pickup.schema.js").PickupDocument;
        invoice: import("../invoices/schemas/invoice.schema.js").InvoiceDocument;
    }>;
    getClosingCode(user: CurrentUserPayload, pickupId: string): Promise<{
        code: string;
        expiresAt: Date;
        pickupCode: string;
    }>;
    resendClosingOtp(user: CurrentUserPayload, pickupId: string): Promise<{
        code: string;
        expiresAt: Date;
        pickupCode: string;
    }>;
    getInvoice(user: CurrentUserPayload, pickupId: string): Promise<import("mongoose").Document<unknown, {}, import("../invoices/schemas/invoice.schema.js").Invoice, {}, import("mongoose").DefaultSchemaOptions> & import("../invoices/schemas/invoice.schema.js").Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    listDonationRecipients(): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/donation-recipient.schema.js").DonationRecipient, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/donation-recipient.schema.js").DonationRecipient & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createDonationRecipient(dto: CreateDonationRecipientDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/donation-recipient.schema.js").DonationRecipient, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/donation-recipient.schema.js").DonationRecipient & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    querySettlements(dto: QuerySettlementsDto): Promise<{
        items: {
            _id: string;
            pickupId: string;
            pickupCode: string;
            pickupStatus: string;
            customerName: any;
            customerPhone: any;
            city: string;
            employeeName: string;
            employeeCode: string;
            vehicleNumber: string;
            type: import("./schemas/settlement.schema.js").SettlementType;
            amount: number;
            amountRupees: string;
            status: import("./schemas/settlement.schema.js").SettlementStatus;
            upiReference: string | null;
            receiptNumber: string | null;
            idempotencyKey: string;
            settledAt: Date;
        }[];
        total: number;
        page: number;
        limit: number;
        totalPages: number;
    }>;
    getSettlementsSummary(dateFrom?: string, dateTo?: string): Promise<{
        totalSettledPaise: number;
        totalSettledRupees: string;
        completedCount: number;
        pendingPayoutsPaise: number;
        pendingPayoutsRupees: string;
        pendingPayoutsCount: number;
        failedCount: number;
        byType: {
            CASH: {
                count: number;
                amountPaise: number;
                amountRupees: string;
            };
            UPI: {
                count: number;
                amountPaise: number;
                amountRupees: string;
            };
            DONATE: {
                count: number;
                amountPaise: number;
                amountRupees: string;
            };
        };
    }>;
}
