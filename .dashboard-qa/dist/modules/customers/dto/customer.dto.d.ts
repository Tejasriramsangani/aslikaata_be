export declare class UpdateCustomerProfileDto {
    fullName: string;
    email?: string;
    dateOfBirth?: string;
}
export declare class AddressDetailsDto {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    pincode: string;
    coordinates: [number, number];
    label?: 'HOME' | 'WORK' | 'OTHER';
    labelName?: string;
    landmark?: string;
    houseNumber?: string;
}
export declare class CreateAddressDto extends AddressDetailsDto {
    isDefault?: boolean;
}
export declare class UpdateAddressDto extends AddressDetailsDto {
}
export declare class SaveLocationDto {
    latitude: number;
    longitude: number;
    areaName?: string;
    city?: string;
    state?: string;
    pincode?: string;
    formattedAddress?: string;
    houseNumber?: string;
    landmark?: string;
}
