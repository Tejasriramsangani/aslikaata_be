import { HydratedDocument } from 'mongoose';
export type IncidentalLogDocument = HydratedDocument<IncidentalLog>;
export declare class IncidentalLog {
    vehicleReg: string;
    driverName: string;
    expenseType: string;
    amountRupees: number;
    notes: string;
    incurredAt: string;
}
export declare const IncidentalLogSchema: import("mongoose").Schema<IncidentalLog, import("mongoose").Model<IncidentalLog, any, any, any, any, any, IncidentalLog>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, IncidentalLog, import("mongoose").Document<unknown, {}, IncidentalLog, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<IncidentalLog & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    vehicleReg?: import("mongoose").SchemaDefinitionProperty<string, IncidentalLog, import("mongoose").Document<unknown, {}, IncidentalLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<IncidentalLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    driverName?: import("mongoose").SchemaDefinitionProperty<string, IncidentalLog, import("mongoose").Document<unknown, {}, IncidentalLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<IncidentalLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    expenseType?: import("mongoose").SchemaDefinitionProperty<string, IncidentalLog, import("mongoose").Document<unknown, {}, IncidentalLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<IncidentalLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    amountRupees?: import("mongoose").SchemaDefinitionProperty<number, IncidentalLog, import("mongoose").Document<unknown, {}, IncidentalLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<IncidentalLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    notes?: import("mongoose").SchemaDefinitionProperty<string, IncidentalLog, import("mongoose").Document<unknown, {}, IncidentalLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<IncidentalLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    incurredAt?: import("mongoose").SchemaDefinitionProperty<string, IncidentalLog, import("mongoose").Document<unknown, {}, IncidentalLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<IncidentalLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, IncidentalLog>;
