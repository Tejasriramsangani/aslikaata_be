import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { PickupStatus } from './pickup-status.enum.js';
export type PickupEventDocument = HydratedDocument<PickupEvent>;
export declare class EventActor {
    userId?: string | null;
    role: string;
    name?: string | null;
}
export declare const EventActorSchema: MongooseSchema<EventActor, import("mongoose").Model<EventActor, any, any, any, any, any, EventActor>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, EventActor, import("mongoose").Document<unknown, {}, EventActor, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<EventActor & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    userId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EventActor, import("mongoose").Document<unknown, {}, EventActor, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EventActor & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    role?: import("mongoose").SchemaDefinitionProperty<string, EventActor, import("mongoose").Document<unknown, {}, EventActor, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EventActor & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    name?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EventActor, import("mongoose").Document<unknown, {}, EventActor, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EventActor & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, EventActor>;
export declare class PickupEvent {
    pickupId: string;
    eventType: string;
    fromStatus: PickupStatus;
    toStatus: PickupStatus;
    actor: EventActor;
    payload?: Record<string, any>;
    occurredAt?: Date;
}
export declare const PickupEventSchema: MongooseSchema<PickupEvent, import("mongoose").Model<PickupEvent, any, any, any, any, any, PickupEvent>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupEvent, import("mongoose").Document<unknown, {}, PickupEvent, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupEvent & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    pickupId?: import("mongoose").SchemaDefinitionProperty<string, PickupEvent, import("mongoose").Document<unknown, {}, PickupEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    eventType?: import("mongoose").SchemaDefinitionProperty<string, PickupEvent, import("mongoose").Document<unknown, {}, PickupEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    fromStatus?: import("mongoose").SchemaDefinitionProperty<PickupStatus, PickupEvent, import("mongoose").Document<unknown, {}, PickupEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    toStatus?: import("mongoose").SchemaDefinitionProperty<PickupStatus, PickupEvent, import("mongoose").Document<unknown, {}, PickupEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    actor?: import("mongoose").SchemaDefinitionProperty<EventActor, PickupEvent, import("mongoose").Document<unknown, {}, PickupEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    payload?: import("mongoose").SchemaDefinitionProperty<Record<string, any> | undefined, PickupEvent, import("mongoose").Document<unknown, {}, PickupEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    occurredAt?: import("mongoose").SchemaDefinitionProperty<Date | undefined, PickupEvent, import("mongoose").Document<unknown, {}, PickupEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupEvent>;
