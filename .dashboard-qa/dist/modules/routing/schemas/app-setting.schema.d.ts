import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type AppSettingDocument = HydratedDocument<AppSetting>;
export declare class AppSetting {
    key: string;
    value: any;
    description?: string;
}
export declare const AppSettingSchema: MongooseSchema<AppSetting, import("mongoose").Model<AppSetting, any, any, any, any, any, AppSetting>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, AppSetting, import("mongoose").Document<unknown, {}, AppSetting, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<AppSetting & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    key?: import("mongoose").SchemaDefinitionProperty<string, AppSetting, import("mongoose").Document<unknown, {}, AppSetting, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AppSetting & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    value?: import("mongoose").SchemaDefinitionProperty<any, AppSetting, import("mongoose").Document<unknown, {}, AppSetting, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AppSetting & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    description?: import("mongoose").SchemaDefinitionProperty<string | undefined, AppSetting, import("mongoose").Document<unknown, {}, AppSetting, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AppSetting & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, AppSetting>;
