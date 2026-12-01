import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type YardStockDocument = HydratedDocument<YardStock>;
export declare class YardStock {
    divisionId?: string | null;
    categoryName: string;
    productName: string;
    stage: string;
    yardLocation: string;
    currentTonnageKg: number;
    averageInwardCostPerKgRupees: number;
    marketWholesaleRatePerKgRupees: number;
    unrealizedGrossMarginRupees: number;
    lastUpdated: string;
}
export declare const YardStockSchema: MongooseSchema<YardStock, import("mongoose").Model<YardStock, any, any, any, any, any, YardStock>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    divisionId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    categoryName?: import("mongoose").SchemaDefinitionProperty<string, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    productName?: import("mongoose").SchemaDefinitionProperty<string, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    stage?: import("mongoose").SchemaDefinitionProperty<string, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    yardLocation?: import("mongoose").SchemaDefinitionProperty<string, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    currentTonnageKg?: import("mongoose").SchemaDefinitionProperty<number, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    averageInwardCostPerKgRupees?: import("mongoose").SchemaDefinitionProperty<number, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    marketWholesaleRatePerKgRupees?: import("mongoose").SchemaDefinitionProperty<number, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    unrealizedGrossMarginRupees?: import("mongoose").SchemaDefinitionProperty<number, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    lastUpdated?: import("mongoose").SchemaDefinitionProperty<string, YardStock, import("mongoose").Document<unknown, {}, YardStock, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardStock & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, YardStock>;
