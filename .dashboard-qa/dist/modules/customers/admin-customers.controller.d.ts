import { Model } from 'mongoose';
import { UserDocument } from '../identity/schemas/user.schema.js';
import { CustomerProfileDocument } from './schemas/customer-profile.schema.js';
import { Address, AddressDocument } from './schemas/address.schema.js';
import { Pickup, PickupDocument } from '../pickups/schemas/pickup.schema.js';
export declare class AdminCustomersController {
    private readonly users;
    private readonly profiles;
    private readonly addresses;
    private readonly pickups;
    constructor(users: Model<UserDocument>, profiles: Model<CustomerProfileDocument>, addresses: Model<AddressDocument>, pickups: Model<PickupDocument>);
    list(page?: string, limit?: string, q?: string): Promise<{
        items: {
            id: string;
            mobile: string;
            status: import("../identity/schemas/user.schema.js").UserStatus;
            fullName: string | null;
        }[];
        total: number;
        page: number;
        limit: number;
    }>;
    history(id: string, page?: string, limit?: string, status?: string, date?: string): Promise<{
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
    details(id: string): Promise<{
        id: string;
        mobile: string;
        status: import("../identity/schemas/user.schema.js").UserStatus;
        createdAt: Date | undefined;
        profileUpdatedAt: Date | undefined;
        fullName: string | null;
        email: string | null;
        addresses: (import("mongoose").Document<unknown, {}, Address, {}, import("mongoose").DefaultSchemaOptions> & Address & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        } & Required<{
            _id: import("mongoose").Types.ObjectId;
        }>)[];
        pickups: (import("mongoose").Document<unknown, {}, Pickup, {}, import("mongoose").DefaultSchemaOptions> & Pickup & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        } & Required<{
            _id: import("mongoose").Types.ObjectId;
        }>)[];
    }>;
}
