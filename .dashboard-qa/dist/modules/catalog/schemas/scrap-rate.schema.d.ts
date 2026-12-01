import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type ScrapRateDocument = HydratedDocument<ScrapRate>;
export declare class ScrapRate {
    productId: string;
    ratePerKg: number;
    effectiveFrom: Date;
    effectiveTo?: Date | null;
    marketBenchmarkRate?: number;
    marginDelta?: number;
    marginType?: string;
    createdById: string;
}
export declare const ScrapRateSchema: MongooseSchema<ScrapRate, import("mongoose").Model<ScrapRate, any, any, any, any, any, ScrapRate>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, ScrapRate, import("mongoose").Document<unknown, {}, ScrapRate, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<ScrapRate & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    productId?: import("mongoose").SchemaDefinitionProperty<string, ScrapRate, import("mongoose").Document<unknown, {}, ScrapRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    ratePerKg?: import("mongoose").SchemaDefinitionProperty<number, ScrapRate, import("mongoose").Document<unknown, {}, ScrapRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    effectiveFrom?: import("mongoose").SchemaDefinitionProperty<Date, ScrapRate, import("mongoose").Document<unknown, {}, ScrapRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    effectiveTo?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, ScrapRate, import("mongoose").Document<unknown, {}, ScrapRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    marketBenchmarkRate?: import("mongoose").SchemaDefinitionProperty<number | undefined, ScrapRate, import("mongoose").Document<unknown, {}, ScrapRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    marginDelta?: import("mongoose").SchemaDefinitionProperty<number | undefined, ScrapRate, import("mongoose").Document<unknown, {}, ScrapRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    marginType?: import("mongoose").SchemaDefinitionProperty<string | undefined, ScrapRate, import("mongoose").Document<unknown, {}, ScrapRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    createdById?: import("mongoose").SchemaDefinitionProperty<string, ScrapRate, import("mongoose").Document<unknown, {}, ScrapRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, ScrapRate>;
