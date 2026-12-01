import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type HolidayDocument = HydratedDocument<Holiday>;
export declare enum HolidayScope {
    ALL = "ALL",
    VEHICLES = "VEHICLES",
    DIVISIONS = "DIVISIONS"
}
export declare enum HolidayHandling {
    NEXT_WORKING_DAY = "NEXT_WORKING_DAY",
    NEXT_WEEK_SAME_DAY = "NEXT_WEEK_SAME_DAY"
}
export declare class Holiday {
    date: string;
    name: string;
    scope: HolidayScope;
    vehicleIds: string[];
    divisionIds: string[];
    handling: HolidayHandling;
    createdBy?: string | null;
}
export declare const HolidaySchema: MongooseSchema<Holiday, import("mongoose").Model<Holiday, any, any, any, any, any, Holiday>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, Holiday, import("mongoose").Document<unknown, {}, Holiday, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<Holiday & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    date?: import("mongoose").SchemaDefinitionProperty<string, Holiday, import("mongoose").Document<unknown, {}, Holiday, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Holiday & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    name?: import("mongoose").SchemaDefinitionProperty<string, Holiday, import("mongoose").Document<unknown, {}, Holiday, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Holiday & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    scope?: import("mongoose").SchemaDefinitionProperty<HolidayScope, Holiday, import("mongoose").Document<unknown, {}, Holiday, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Holiday & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleIds?: import("mongoose").SchemaDefinitionProperty<string[], Holiday, import("mongoose").Document<unknown, {}, Holiday, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Holiday & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    divisionIds?: import("mongoose").SchemaDefinitionProperty<string[], Holiday, import("mongoose").Document<unknown, {}, Holiday, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Holiday & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    handling?: import("mongoose").SchemaDefinitionProperty<HolidayHandling, Holiday, import("mongoose").Document<unknown, {}, Holiday, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Holiday & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    createdBy?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Holiday, import("mongoose").Document<unknown, {}, Holiday, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Holiday & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, Holiday>;
