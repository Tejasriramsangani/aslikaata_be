import { HydratedDocument } from 'mongoose';
export type WeightRangeDocument = HydratedDocument<WeightRange>;
export declare class WeightRange {
    name: string;
    displayLabel: string;
    minGrams: number;
    maxGrams: number;
    displayOrder: number;
    isActive: boolean;
}
export declare const WeightRangeSchema: import("mongoose").Schema<WeightRange, import("mongoose").Model<WeightRange, any, any, any, any, any, WeightRange>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, WeightRange, import("mongoose").Document<unknown, {}, WeightRange, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<WeightRange & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    name?: import("mongoose").SchemaDefinitionProperty<string, WeightRange, import("mongoose").Document<unknown, {}, WeightRange, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRange & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    displayLabel?: import("mongoose").SchemaDefinitionProperty<string, WeightRange, import("mongoose").Document<unknown, {}, WeightRange, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRange & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    minGrams?: import("mongoose").SchemaDefinitionProperty<number, WeightRange, import("mongoose").Document<unknown, {}, WeightRange, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRange & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    maxGrams?: import("mongoose").SchemaDefinitionProperty<number, WeightRange, import("mongoose").Document<unknown, {}, WeightRange, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRange & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    displayOrder?: import("mongoose").SchemaDefinitionProperty<number, WeightRange, import("mongoose").Document<unknown, {}, WeightRange, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRange & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isActive?: import("mongoose").SchemaDefinitionProperty<boolean, WeightRange, import("mongoose").Document<unknown, {}, WeightRange, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRange & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, WeightRange>;
