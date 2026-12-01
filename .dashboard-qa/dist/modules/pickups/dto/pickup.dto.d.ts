import { SettlementPreference } from '../schemas/pickup-status.enum.js';
export declare class UnassignPickupDto {
    reason: string;
}
export declare class ReassignPickupDto {
    employeeProfileId: string;
    vehicleType: string;
    vehicleNumber: string;
    reason: string;
}
export declare enum PickupSize {
    SMALL = "SMALL",
    LARGE = "LARGE"
}
export declare class RequestPickupDto {
    pickupSize?: PickupSize;
    addressId: string;
    scheduledDate: string;
    timeSlotId: string;
    estimatedWeightRangeId: string;
    categoryIds: string[];
    productIds?: string[];
    settlementPreference: SettlementPreference;
    remarks?: string;
    tools?: string[];
    photoUrls?: string[];
}
export declare class AdminRequestPickupDto extends RequestPickupDto {
    customerId: string;
}
export declare class UpdatePreparationDto {
    tools?: string[];
    remarks?: string;
    photoUrls?: string[];
}
export declare class AssignPickupDto {
    employeeProfileId: string;
    vehicleType: string;
    vehicleNumber: string;
}
export declare class CancelPickupDto {
    reason: string;
    remarks?: string;
}
export declare class FailPickupDto {
    reason: string;
}
export declare class ReschedulePickupDto {
    scheduledDate: string;
    timeSlotId?: string;
    reason?: string;
}
export declare class UpdateCategoriesDto {
    categoryIds: string[];
}
