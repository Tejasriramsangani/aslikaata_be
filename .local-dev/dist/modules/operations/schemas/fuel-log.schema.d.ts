import { HydratedDocument } from 'mongoose';
export type FuelLogDocument = HydratedDocument<FuelLog>;
export declare class FuelLog {
    vehicleReg: string;
    driverName: string;
    fuelType: string;
    quantity: number;
    ratePerUnit: number;
    totalCostRupees: number;
    odometerReading: number;
    kmSinceLastRefuel: number;
    calculatedMileage: string;
    stationName: string;
    incurredAt: string;
}
export declare const FuelLogSchema: import("mongoose").Schema<FuelLog, import("mongoose").Model<FuelLog, any, any, any, any, any, FuelLog>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    vehicleReg?: import("mongoose").SchemaDefinitionProperty<string, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    driverName?: import("mongoose").SchemaDefinitionProperty<string, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    fuelType?: import("mongoose").SchemaDefinitionProperty<string, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    quantity?: import("mongoose").SchemaDefinitionProperty<number, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    ratePerUnit?: import("mongoose").SchemaDefinitionProperty<number, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totalCostRupees?: import("mongoose").SchemaDefinitionProperty<number, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    odometerReading?: import("mongoose").SchemaDefinitionProperty<number, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    kmSinceLastRefuel?: import("mongoose").SchemaDefinitionProperty<number, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    calculatedMileage?: import("mongoose").SchemaDefinitionProperty<string, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    stationName?: import("mongoose").SchemaDefinitionProperty<string, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    incurredAt?: import("mongoose").SchemaDefinitionProperty<string, FuelLog, import("mongoose").Document<unknown, {}, FuelLog, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<FuelLog & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, FuelLog>;
