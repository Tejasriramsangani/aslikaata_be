import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type RouteScheduleDocument = HydratedDocument<RouteSchedule>;
export declare class RouteSchedule {
    vehicleId: string;
    divisionId: string;
    weekday: number;
    windowStart: string;
    windowEnd: string;
    defaultEmployeeId?: string | null;
    isActive: boolean;
    effectiveFrom: Date;
    effectiveTo?: Date | null;
}
export declare const RouteScheduleSchema: MongooseSchema<RouteSchedule, import("mongoose").Model<RouteSchedule, any, any, any, any, any, RouteSchedule>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    vehicleId?: import("mongoose").SchemaDefinitionProperty<string, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    divisionId?: import("mongoose").SchemaDefinitionProperty<string, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    weekday?: import("mongoose").SchemaDefinitionProperty<number, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    windowStart?: import("mongoose").SchemaDefinitionProperty<string, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    windowEnd?: import("mongoose").SchemaDefinitionProperty<string, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    defaultEmployeeId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isActive?: import("mongoose").SchemaDefinitionProperty<boolean, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    effectiveFrom?: import("mongoose").SchemaDefinitionProperty<Date, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    effectiveTo?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, RouteSchedule, import("mongoose").Document<unknown, {}, RouteSchedule, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteSchedule & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, RouteSchedule>;
