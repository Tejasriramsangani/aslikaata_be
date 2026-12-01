import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type NotificationDocument = HydratedDocument<AppNotification>;
export declare enum NotificationType {
    PICKUP_ASSIGNED = "PICKUP_ASSIGNED",
    PICKUP_ON_THE_WAY = "PICKUP_ON_THE_WAY",
    PICKUP_ARRIVED = "PICKUP_ARRIVED",
    PICKUP_RESCHEDULED = "PICKUP_RESCHEDULED",
    PICKUP_POSTPONED = "PICKUP_POSTPONED",
    PICKUP_CANCELLED = "PICKUP_CANCELLED",
    PICKUP_FAILED = "PICKUP_FAILED",
    PICKUP_COMPLETED = "PICKUP_COMPLETED",
    SUMMARY_READY = "SUMMARY_READY",
    PAYMENT_RECORDED = "PAYMENT_RECORDED",
    ACCOUNT_APPROVED = "ACCOUNT_APPROVED",
    GENERAL = "GENERAL"
}
export declare class AppNotification {
    userId: string;
    type: NotificationType;
    title: string;
    body: string;
    data: Record<string, any>;
    readAt?: Date | null;
}
export declare const AppNotificationSchema: MongooseSchema<AppNotification, import("mongoose").Model<AppNotification, any, any, any, any, any, AppNotification>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, AppNotification, import("mongoose").Document<unknown, {}, AppNotification, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<AppNotification & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    userId?: import("mongoose").SchemaDefinitionProperty<string, AppNotification, import("mongoose").Document<unknown, {}, AppNotification, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AppNotification & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    type?: import("mongoose").SchemaDefinitionProperty<NotificationType, AppNotification, import("mongoose").Document<unknown, {}, AppNotification, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AppNotification & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    title?: import("mongoose").SchemaDefinitionProperty<string, AppNotification, import("mongoose").Document<unknown, {}, AppNotification, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AppNotification & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    body?: import("mongoose").SchemaDefinitionProperty<string, AppNotification, import("mongoose").Document<unknown, {}, AppNotification, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AppNotification & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    data?: import("mongoose").SchemaDefinitionProperty<Record<string, any>, AppNotification, import("mongoose").Document<unknown, {}, AppNotification, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AppNotification & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    readAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, AppNotification, import("mongoose").Document<unknown, {}, AppNotification, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AppNotification & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, AppNotification>;
