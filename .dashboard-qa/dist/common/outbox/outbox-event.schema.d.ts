import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type OutboxEventDocument = HydratedDocument<OutboxEvent>;
export declare enum OutboxStatus {
    PENDING = "PENDING",
    PROCESSING = "PROCESSING",
    PUBLISHED = "PUBLISHED",
    FAILED = "FAILED"
}
export declare class OutboxEvent {
    eventType: string;
    payload: Record<string, any>;
    status: OutboxStatus;
    retryCount: number;
    error?: string;
}
export declare const OutboxEventSchema: MongooseSchema<OutboxEvent, import("mongoose").Model<OutboxEvent, any, any, any, any, any, OutboxEvent>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, OutboxEvent, import("mongoose").Document<unknown, {}, OutboxEvent, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<OutboxEvent & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    eventType?: import("mongoose").SchemaDefinitionProperty<string, OutboxEvent, import("mongoose").Document<unknown, {}, OutboxEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutboxEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    payload?: import("mongoose").SchemaDefinitionProperty<Record<string, any>, OutboxEvent, import("mongoose").Document<unknown, {}, OutboxEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutboxEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<OutboxStatus, OutboxEvent, import("mongoose").Document<unknown, {}, OutboxEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutboxEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    retryCount?: import("mongoose").SchemaDefinitionProperty<number, OutboxEvent, import("mongoose").Document<unknown, {}, OutboxEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutboxEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    error?: import("mongoose").SchemaDefinitionProperty<string | undefined, OutboxEvent, import("mongoose").Document<unknown, {}, OutboxEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutboxEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, OutboxEvent>;
