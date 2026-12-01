import { HydratedDocument } from 'mongoose';
export type MarketRateDocument = HydratedDocument<MarketRate>;
export type MarketRateSource = 'SEED' | 'MANUAL' | 'FEED';
export declare class MarketRate {
    marketKey: string;
    code: string;
    name: string;
    categoryCode: string;
    categoryName: string;
    ratePerKgPaise: number;
    previousRatePerKgPaise: number;
    source: MarketRateSource;
    rateUpdatedAt?: Date | null;
}
export declare const MarketRateSchema: import("mongoose").Schema<MarketRate, import("mongoose").Model<MarketRate, any, any, any, any, any, MarketRate>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    marketKey?: import("mongoose").SchemaDefinitionProperty<string, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    code?: import("mongoose").SchemaDefinitionProperty<string, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    name?: import("mongoose").SchemaDefinitionProperty<string, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    categoryCode?: import("mongoose").SchemaDefinitionProperty<string, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    categoryName?: import("mongoose").SchemaDefinitionProperty<string, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    ratePerKgPaise?: import("mongoose").SchemaDefinitionProperty<number, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    previousRatePerKgPaise?: import("mongoose").SchemaDefinitionProperty<number, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    source?: import("mongoose").SchemaDefinitionProperty<MarketRateSource, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    rateUpdatedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, MarketRate, import("mongoose").Document<unknown, {}, MarketRate, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MarketRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, MarketRate>;
