import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type { CatalogImageAsset } from '../../../common/utils/cloudinary.util.js';
export type ScrapProductDocument = HydratedDocument<ScrapProduct>;
export declare class ScrapProduct {
    categoryId: string;
    name: string;
    code: string;
    description?: string | null;
    imageUrl?: string | null;
    imageAsset?: CatalogImageAsset | null;
    emoji?: string;
    isActive: boolean;
}
export declare const ScrapProductSchema: MongooseSchema<ScrapProduct, import("mongoose").Model<ScrapProduct, any, any, any, any, any, ScrapProduct>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, ScrapProduct, import("mongoose").Document<unknown, {}, ScrapProduct, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<ScrapProduct & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    categoryId?: import("mongoose").SchemaDefinitionProperty<string, ScrapProduct, import("mongoose").Document<unknown, {}, ScrapProduct, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    name?: import("mongoose").SchemaDefinitionProperty<string, ScrapProduct, import("mongoose").Document<unknown, {}, ScrapProduct, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    code?: import("mongoose").SchemaDefinitionProperty<string, ScrapProduct, import("mongoose").Document<unknown, {}, ScrapProduct, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    description?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, ScrapProduct, import("mongoose").Document<unknown, {}, ScrapProduct, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    imageUrl?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, ScrapProduct, import("mongoose").Document<unknown, {}, ScrapProduct, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    imageAsset?: import("mongoose").SchemaDefinitionProperty<CatalogImageAsset | null | undefined, ScrapProduct, import("mongoose").Document<unknown, {}, ScrapProduct, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    emoji?: import("mongoose").SchemaDefinitionProperty<string | undefined, ScrapProduct, import("mongoose").Document<unknown, {}, ScrapProduct, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isActive?: import("mongoose").SchemaDefinitionProperty<boolean, ScrapProduct, import("mongoose").Document<unknown, {}, ScrapProduct, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, ScrapProduct>;
