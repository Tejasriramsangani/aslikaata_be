import { Model } from 'mongoose';
import { CustomerProfileDocument } from './schemas/customer-profile.schema.js';
import { AddressDocument } from './schemas/address.schema.js';
import { UpdateCustomerProfileDto, CreateAddressDto, UpdateAddressDto, SaveLocationDto } from './dto/customer.dto.js';
export declare const MAX_SAVED_ADDRESSES = 3;
export declare class CustomersService {
    private readonly profileModel;
    private readonly addressModel;
    constructor(profileModel: Model<CustomerProfileDocument>, addressModel: Model<AddressDocument>);
    getProfile(userId: string): Promise<CustomerProfileDocument | null>;
    updateProfile(userId: string, dto: UpdateCustomerProfileDto): Promise<CustomerProfileDocument>;
    listAddresses(userId: string): Promise<AddressDocument[]>;
    saveLocation(userId: string, dto: SaveLocationDto): Promise<{
        saved: boolean;
        lastLocation: any;
    }>;
    addAddress(userId: string, dto: CreateAddressDto): Promise<AddressDocument>;
    updateAddress(userId: string, addressId: string, dto: UpdateAddressDto): Promise<AddressDocument>;
    setPrimaryAddress(userId: string, addressId: string): Promise<AddressDocument>;
    deleteAddress(userId: string, addressId: string): Promise<boolean>;
}
