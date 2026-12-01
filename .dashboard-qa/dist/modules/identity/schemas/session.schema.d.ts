import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type SessionDocument = HydratedDocument<Session>;
export declare class Session {
    userId: string;
    refreshTokenHash: string;
    familyId: string;
    deviceInfo?: Record<string, any>;
    expiresAt: Date;
    revokedAt?: Date | null;
}
export declare const SessionSchema: MongooseSchema<Session, import("mongoose").Model<Session, any, any, any, any, any, Session>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, Session, import("mongoose").Document<unknown, {}, Session, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<Session & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    userId?: import("mongoose").SchemaDefinitionProperty<string, Session, import("mongoose").Document<unknown, {}, Session, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Session & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    refreshTokenHash?: import("mongoose").SchemaDefinitionProperty<string, Session, import("mongoose").Document<unknown, {}, Session, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Session & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    familyId?: import("mongoose").SchemaDefinitionProperty<string, Session, import("mongoose").Document<unknown, {}, Session, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Session & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    deviceInfo?: import("mongoose").SchemaDefinitionProperty<Record<string, any> | undefined, Session, import("mongoose").Document<unknown, {}, Session, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Session & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    expiresAt?: import("mongoose").SchemaDefinitionProperty<Date, Session, import("mongoose").Document<unknown, {}, Session, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Session & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    revokedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, Session, import("mongoose").Document<unknown, {}, Session, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Session & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, Session>;
