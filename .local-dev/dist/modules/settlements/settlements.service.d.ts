import { Model } from 'mongoose';
import { SettlementDocument, SettlementStatus, SettlementType } from './schemas/settlement.schema.js';
import { DonationRecipientDocument } from './schemas/donation-recipient.schema.js';
import { InvoiceDocument } from '../invoices/schemas/invoice.schema.js';
import { PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { OtpChallengeDocument } from '../identity/schemas/otp-challenge.schema.js';
import { UserDocument } from '../identity/schemas/user.schema.js';
import { CustomerProfileDocument } from '../customers/schemas/customer-profile.schema.js';
import { EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { PickupStateMachineService } from '../pickups/pickup-state-machine.service.js';
import { SequenceService } from '../../common/database/sequence.service.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { IdentityService } from '../identity/identity.service.js';
import { RecordSettlementDto, VerifyClosingOtpDto, CreateDonationRecipientDto, QuerySettlementsDto } from './dto/settlement.dto.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { DailyStatsService } from '../analytics/daily-stats.service.js';
export declare class SettlementsService {
    private readonly settlementModel;
    private readonly donationRecipientModel;
    private readonly invoiceModel;
    private readonly pickupModel;
    private readonly otpModel;
    private readonly userModel;
    private readonly employeeProfileModel;
    private readonly stateMachine;
    private readonly sequenceService;
    private readonly transactionRunner;
    private readonly identityService;
    private readonly outboxService?;
    private readonly dailyStatsService?;
    private readonly customerProfileModel?;
    private readonly logger;
    constructor(settlementModel: Model<SettlementDocument>, donationRecipientModel: Model<DonationRecipientDocument>, invoiceModel: Model<InvoiceDocument>, pickupModel: Model<PickupDocument>, otpModel: Model<OtpChallengeDocument>, userModel: Model<UserDocument>, employeeProfileModel: Model<EmployeeProfileDocument>, stateMachine: PickupStateMachineService, sequenceService: SequenceService, transactionRunner: TransactionRunner, identityService: IdentityService, outboxService?: OutboxService | undefined, dailyStatsService?: DailyStatsService | undefined, customerProfileModel?: Model<CustomerProfileDocument> | undefined);
    private applySettlement;
    recordSettlement(pickupId: string, employeeUserId: string, dto: RecordSettlementDto): Promise<{
        settlement: SettlementDocument;
        message: string;
    }>;
    getClosingCode(pickupId: string, customerId: string, opts?: {
        refresh?: boolean;
    }): Promise<{
        code: string;
        expiresAt: Date;
        pickupCode: string;
    }>;
    resendClosingOtp(pickupId: string, customerId: string): Promise<{
        code: string;
        expiresAt: Date;
        pickupCode: string;
    }>;
    verifyClosingOtpAndComplete(pickupId: string, employeeUserId: string, dto: VerifyClosingOtpDto): Promise<{
        pickup: PickupDocument;
        invoice: InvoiceDocument;
    }>;
    getInvoiceForPickup(pickupId: string, user: CurrentUserPayload): Promise<InvoiceDocument>;
    listDonationRecipients(): Promise<DonationRecipientDocument[]>;
    createDonationRecipient(dto: CreateDonationRecipientDto): Promise<DonationRecipientDocument>;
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
            type: SettlementType;
            amount: number;
            amountRupees: string;
            status: SettlementStatus;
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
