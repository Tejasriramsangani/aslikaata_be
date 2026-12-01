import { SettlementType } from '../schemas/settlement.schema.js';
export declare class RecordSettlementDto {
    type: SettlementType;
    idempotencyKey: string;
    upiReference?: string;
    donationRecipientId?: string;
    changeReason?: string;
}
export declare class VerifyClosingOtpDto {
    code: string;
    paymentType?: SettlementType.CASH | SettlementType.UPI;
    upiReference?: string;
}
export declare class CreateDonationRecipientDto {
    name: string;
    registrationNumber: string;
    causeDescription?: string;
    accountDetails?: Record<string, any>;
}
export declare class QuerySettlementsDto {
    dateFrom?: string;
    dateTo?: string;
    status?: string;
    type?: string;
    search?: string;
    page?: number | string;
    limit?: number | string;
}
