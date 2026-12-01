import { PickerAvailability, PickerRequestStatus, PickerVehicleType, PickerWorkType } from '../schemas/picker-request.schema.js';
export declare class PickerAddressDto {
    line1: string;
    area: string;
    landmark?: string;
    city: string;
    district?: string;
    state?: string;
    pincode: string;
}
export declare class CreatePickerRequestDto {
    fullName: string;
    mobile: string;
    alternateMobile?: string;
    email?: string;
    address: PickerAddressDto;
    workType: PickerWorkType;
    vehicleType: PickerVehicleType;
    vehicleNumber?: string;
    experienceYears?: number;
    availability: PickerAvailability;
    about?: string;
}
export declare class RejectPickerRequestDto {
    reason: string;
}
export declare class ListPickerRequestsQuery {
    status?: PickerRequestStatus;
    search?: string;
}
