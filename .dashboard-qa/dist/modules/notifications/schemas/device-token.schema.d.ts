import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type DeviceTokenDocument = HydratedDocument<DeviceToken>;
export declare enum DevicePlatform {
    ANDROID = "ANDROID",
    IOS = "IOS",
    WEB = "WEB"
}
export declare class DeviceToken {
    userId: string;
    token: string;
    platform: DevicePlatform;
    appVersion?: string | null;
    lastSeenAt: Date;
}
export declare const DeviceTokenSchema: MongooseSchema<DeviceToken, import("mongoose").Model<DeviceToken, any, any, any, any, any, DeviceToken>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, DeviceToken, import("mongoose").Document<unknown, {}, DeviceToken, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<DeviceToken & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    userId?: import("mongoose").SchemaDefinitionProperty<string, DeviceToken, import("mongoose").Document<unknown, {}, DeviceToken, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DeviceToken & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    token?: import("mongoose").SchemaDefinitionProperty<string, DeviceToken, import("mongoose").Document<unknown, {}, DeviceToken, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DeviceToken & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    platform?: import("mongoose").SchemaDefinitionProperty<DevicePlatform, DeviceToken, import("mongoose").Document<unknown, {}, DeviceToken, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DeviceToken & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    appVersion?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, DeviceToken, import("mongoose").Document<unknown, {}, DeviceToken, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DeviceToken & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    lastSeenAt?: import("mongoose").SchemaDefinitionProperty<Date, DeviceToken, import("mongoose").Document<unknown, {}, DeviceToken, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DeviceToken & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, DeviceToken>;
