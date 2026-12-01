import { HydratedDocument } from 'mongoose';
export type DivisionDocument = HydratedDocument<Division>;
export declare class GeoPolygon {
    type: string;
    coordinates: number[][][];
}
export declare const GeoPolygonSchema: import("mongoose").Schema<GeoPolygon, import("mongoose").Model<GeoPolygon, any, any, any, any, any, GeoPolygon>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, GeoPolygon, import("mongoose").Document<unknown, {}, GeoPolygon, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<GeoPolygon & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    type?: import("mongoose").SchemaDefinitionProperty<string, GeoPolygon, import("mongoose").Document<unknown, {}, GeoPolygon, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<GeoPolygon & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    coordinates?: import("mongoose").SchemaDefinitionProperty<number[][][], GeoPolygon, import("mongoose").Document<unknown, {}, GeoPolygon, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<GeoPolygon & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, GeoPolygon>;
export declare class Division {
    name: string;
    code: string;
    boundary?: GeoPolygon;
    pincodes: string[];
    isActive: boolean;
}
export declare const DivisionSchema: import("mongoose").Schema<Division, import("mongoose").Model<Division, any, any, any, any, any, Division>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, Division, import("mongoose").Document<unknown, {}, Division, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<Division & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    name?: import("mongoose").SchemaDefinitionProperty<string, Division, import("mongoose").Document<unknown, {}, Division, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Division & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    code?: import("mongoose").SchemaDefinitionProperty<string, Division, import("mongoose").Document<unknown, {}, Division, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Division & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    boundary?: import("mongoose").SchemaDefinitionProperty<GeoPolygon | undefined, Division, import("mongoose").Document<unknown, {}, Division, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Division & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pincodes?: import("mongoose").SchemaDefinitionProperty<string[], Division, import("mongoose").Document<unknown, {}, Division, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Division & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isActive?: import("mongoose").SchemaDefinitionProperty<boolean, Division, import("mongoose").Document<unknown, {}, Division, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Division & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, Division>;
