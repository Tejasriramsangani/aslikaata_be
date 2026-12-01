import { HydratedDocument } from 'mongoose';
export type MaintenanceLogDocument = HydratedDocument<MaintenanceLog>;
export declare class MaintenanceLog {
    vehicleReg: string;
    maintenanceType: string;
    garageName: string;
    odometer: number;
    costRupees: number;
    description: string;
    downtimeHours: number;
    serviceDate: string;
    invoiceNumber: string;
}
export declare const MaintenanceLogSchema: import("mongoose").Schema<MaintenanceLog, import("mongoose").Model<MaintenanceLog, any, any, any, any, any, MaintenanceLog>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    vehicleReg?: import("mongoose").SchemaDefinitionProperty<string, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    maintenanceType?: import("mongoose").SchemaDefinitionProperty<string, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    garageName?: import("mongoose").SchemaDefinitionProperty<string, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    odometer?: import("mongoose").SchemaDefinitionProperty<number, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    costRupees?: import("mongoose").SchemaDefinitionProperty<number, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    description?: import("mongoose").SchemaDefinitionProperty<string, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    downtimeHours?: import("mongoose").SchemaDefinitionProperty<number, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    serviceDate?: import("mongoose").SchemaDefinitionProperty<string, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    invoiceNumber?: import("mongoose").SchemaDefinitionProperty<string, MaintenanceLog, import("mongoose").Document<unknown, {}, MaintenanceLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<MaintenanceLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, MaintenanceLog>;
