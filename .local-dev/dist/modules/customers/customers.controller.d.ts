import { CustomersService } from './customers.service.js';
import { UpdateCustomerProfileDto, CreateAddressDto, UpdateAddressDto, SaveLocationDto } from './dto/customer.dto.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class CustomersController {
    private readonly customersService;
    constructor(customersService: CustomersService);
    getProfile(user: CurrentUserPayload): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/customer-profile.schema.js").CustomerProfile, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/customer-profile.schema.js").CustomerProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }) | null>;
    updateProfile(user: CurrentUserPayload, dto: UpdateCustomerProfileDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/customer-profile.schema.js").CustomerProfile, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/customer-profile.schema.js").CustomerProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    saveLocation(user: CurrentUserPayload, dto: SaveLocationDto): Promise<{
        saved: boolean;
        lastLocation: any;
    }>;
    listAddresses(user: CurrentUserPayload): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/address.schema.js").Address, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/address.schema.js").Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    addAddress(user: CurrentUserPayload, dto: CreateAddressDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/address.schema.js").Address, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/address.schema.js").Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    updateAddress(user: CurrentUserPayload, addressId: string, dto: UpdateAddressDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/address.schema.js").Address, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/address.schema.js").Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    setPrimaryAddress(user: CurrentUserPayload, addressId: string): Promise<import("mongoose").Document<unknown, {}, import("./schemas/address.schema.js").Address, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/address.schema.js").Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    deleteAddress(user: CurrentUserPayload, addressId: string): Promise<boolean>;
}
