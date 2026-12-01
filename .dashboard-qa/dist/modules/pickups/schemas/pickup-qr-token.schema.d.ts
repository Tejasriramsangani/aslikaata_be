import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type PickupQrTokenDocument = HydratedDocument<PickupQrToken>;
export declare class PickupQrToken {
    pickupId: string;
    tokenHash: string;
    expiresAt: Date;
    usedAt?: Date | null;
}
export declare const PickupQrTokenSchema: MongooseSchema<PickupQrToken, import("mongoose").Model<PickupQrToken, any, any, any, any, any, PickupQrToken>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupQrToken, import("mongoose").Document<unknown, {}, PickupQrToken, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupQrToken & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    pickupId?: import("mongoose").SchemaDefinitionProperty<string, PickupQrToken, import("mongoose").Document<unknown, {}, PickupQrToken, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupQrToken & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    tokenHash?: import("mongoose").SchemaDefinitionProperty<string, PickupQrToken, import("mongoose").Document<unknown, {}, PickupQrToken, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupQrToken & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    expiresAt?: import("mongoose").SchemaDefinitionProperty<Date, PickupQrToken, import("mongoose").Document<unknown, {}, PickupQrToken, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupQrToken & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    usedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupQrToken, import("mongoose").Document<unknown, {}, PickupQrToken, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupQrToken & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupQrToken>;
