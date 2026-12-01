import { HydratedDocument } from 'mongoose';
import type { CatalogImageAsset } from '../../../common/utils/cloudinary.util.js';
export type ScrapCategoryDocument = HydratedDocument<ScrapCategory>;
export declare class ScrapCategory {
    name: string;
    code: string;
    iconUrl?: string | null;
    iconAsset?: CatalogImageAsset | null;
    emoji?: string;
    displayOrder: number;
    isActive: boolean;
}
export declare const ScrapCategorySchema: import("mongoose").Schema<ScrapCategory, import("mongoose").Model<ScrapCategory, any, any, any, any, any, ScrapCategory>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, ScrapCategory, import("mongoose").Document<unknown, {}, ScrapCategory, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<ScrapCategory & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    name?: import("mongoose").SchemaDefinitionProperty<string, ScrapCategory, import("mongoose").Document<unknown, {}, ScrapCategory, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    code?: import("mongoose").SchemaDefinitionProperty<string, ScrapCategory, import("mongoose").Document<unknown, {}, ScrapCategory, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    iconUrl?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, ScrapCategory, import("mongoose").Document<unknown, {}, ScrapCategory, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    iconAsset?: import("mongoose").SchemaDefinitionProperty<CatalogImageAsset | null | undefined, ScrapCategory, import("mongoose").Document<unknown, {}, ScrapCategory, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    emoji?: import("mongoose").SchemaDefinitionProperty<string | undefined, ScrapCategory, import("mongoose").Document<unknown, {}, ScrapCategory, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    displayOrder?: import("mongoose").SchemaDefinitionProperty<number, ScrapCategory, import("mongoose").Document<unknown, {}, ScrapCategory, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isActive?: import("mongoose").SchemaDefinitionProperty<boolean, ScrapCategory, import("mongoose").Document<unknown, {}, ScrapCategory, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, ScrapCategory>;
