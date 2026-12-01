import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type RouteRunDocument = HydratedDocument<RouteRun>;
export declare enum RouteRunStatus {
    PLANNED = "PLANNED",
    FINALIZED = "FINALIZED",
    IN_PROGRESS = "IN_PROGRESS",
    COMPLETED = "COMPLETED",
    CANCELLED = "CANCELLED"
}
export declare class RouteStop {
    pickupId: string;
    sequence: number;
    plannedMaxKg: number;
    status: string;
}
export declare const RouteStopSchema: MongooseSchema<RouteStop, import("mongoose").Model<RouteStop, any, any, any, any, any, RouteStop>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, RouteStop, import("mongoose").Document<unknown, {}, RouteStop, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<RouteStop & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    pickupId?: import("mongoose").SchemaDefinitionProperty<string, RouteStop, import("mongoose").Document<unknown, {}, RouteStop, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteStop & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    sequence?: import("mongoose").SchemaDefinitionProperty<number, RouteStop, import("mongoose").Document<unknown, {}, RouteStop, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteStop & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    plannedMaxKg?: import("mongoose").SchemaDefinitionProperty<number, RouteStop, import("mongoose").Document<unknown, {}, RouteStop, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteStop & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<string, RouteStop, import("mongoose").Document<unknown, {}, RouteStop, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteStop & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, RouteStop>;
export declare class RouteRun {
    date: string;
    vehicleId: string;
    divisionId: string;
    employeeProfileId?: string | null;
    status: RouteRunStatus;
    windowStart: string;
    windowEnd: string;
    stops: RouteStop[];
    usedKg: number;
    usedStops: number;
    originalDate?: string | null;
}
export declare const RouteRunSchema: MongooseSchema<RouteRun, import("mongoose").Model<RouteRun, any, any, any, any, any, RouteRun>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    date?: import("mongoose").SchemaDefinitionProperty<string, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleId?: import("mongoose").SchemaDefinitionProperty<string, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    divisionId?: import("mongoose").SchemaDefinitionProperty<string, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    employeeProfileId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<RouteRunStatus, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    windowStart?: import("mongoose").SchemaDefinitionProperty<string, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    windowEnd?: import("mongoose").SchemaDefinitionProperty<string, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    stops?: import("mongoose").SchemaDefinitionProperty<RouteStop[], RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    usedKg?: import("mongoose").SchemaDefinitionProperty<number, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    usedStops?: import("mongoose").SchemaDefinitionProperty<number, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    originalDate?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, RouteRun, import("mongoose").Document<unknown, {}, RouteRun, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<RouteRun & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, RouteRun>;
