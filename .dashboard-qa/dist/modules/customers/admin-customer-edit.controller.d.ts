import { Model } from 'mongoose';
import { User } from '../identity/schemas/user.schema.js';
import { CustomerProfile } from './schemas/customer-profile.schema.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class CustomerAdminEvent {
    customerId: string;
    actorId: string;
    eventType: string;
    changes: Record<string, unknown>;
}
export declare const CustomerAdminEventSchema: import("mongoose").Schema<CustomerAdminEvent, Model<CustomerAdminEvent, any, any, any, any, any, CustomerAdminEvent>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, CustomerAdminEvent, import("mongoose").Document<unknown, {}, CustomerAdminEvent, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<CustomerAdminEvent & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    customerId?: import("mongoose").SchemaDefinitionProperty<string, CustomerAdminEvent, import("mongoose").Document<unknown, {}, CustomerAdminEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CustomerAdminEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    actorId?: import("mongoose").SchemaDefinitionProperty<string, CustomerAdminEvent, import("mongoose").Document<unknown, {}, CustomerAdminEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CustomerAdminEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    eventType?: import("mongoose").SchemaDefinitionProperty<string, CustomerAdminEvent, import("mongoose").Document<unknown, {}, CustomerAdminEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CustomerAdminEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    changes?: import("mongoose").SchemaDefinitionProperty<Record<string, unknown>, CustomerAdminEvent, import("mongoose").Document<unknown, {}, CustomerAdminEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CustomerAdminEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, CustomerAdminEvent>;
export declare class AdminCustomerEditDto {
    fullName: string;
    email?: string;
    expectedUpdatedAt: string;
}
export declare class AdminCustomerEditController {
    private readonly users;
    private readonly profiles;
    private readonly events;
    private readonly transactions;
    constructor(users: Model<User>, profiles: Model<CustomerProfile>, events: Model<CustomerAdminEvent>, transactions: TransactionRunner);
    edit(id: string, dto: AdminCustomerEditDto, actor: CurrentUserPayload): Promise<{
        fullName: string;
        email: string | null | undefined;
    }>;
}
