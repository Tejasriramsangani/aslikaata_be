import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type VehicleDocument = HydratedDocument<Vehicle>;
export declare enum VehicleStatus {
    ACTIVE = "ACTIVE",
    MAINTENANCE = "MAINTENANCE",
    RETIRED = "RETIRED"
}
export declare class Vehicle {
    divisionId?: string | null;
    registrationNumber: string;
    name: string;
    vehicleType: string;
    capacityKg: number;
    maxStops: number;
    status: VehicleStatus;
    ownership: string;
    ownershipDetails: {
        vendorName?: string;
        vendorPhone?: string;
        rentBillingModel?: string;
        rentalChargeRupees?: number;
        contractValidUntil?: string;
        assetValueRupees?: number;
    };
    compliance: {
        fitnessValidUntil?: string;
        insuranceValidUntil?: string;
        pucValidUntil?: string;
        lastServiceOdometer?: number;
    };
    currentOdometer: number;
    assignedDivision: string;
    defaultDriver: {
        name?: string;
        phone?: string;
    };
    defaultEmployeeId?: string | null;
}
export declare const VehicleSchema: MongooseSchema<Vehicle, import("mongoose").Model<Vehicle, any, any, any, any, any, Vehicle>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    divisionId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    registrationNumber?: import("mongoose").SchemaDefinitionProperty<string, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    name?: import("mongoose").SchemaDefinitionProperty<string, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleType?: import("mongoose").SchemaDefinitionProperty<string, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    capacityKg?: import("mongoose").SchemaDefinitionProperty<number, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    maxStops?: import("mongoose").SchemaDefinitionProperty<number, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<VehicleStatus, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    ownership?: import("mongoose").SchemaDefinitionProperty<string, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    ownershipDetails?: import("mongoose").SchemaDefinitionProperty<{
        vendorName?: string;
        vendorPhone?: string;
        rentBillingModel?: string;
        rentalChargeRupees?: number;
        contractValidUntil?: string;
        assetValueRupees?: number;
    }, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    compliance?: import("mongoose").SchemaDefinitionProperty<{
        fitnessValidUntil?: string;
        insuranceValidUntil?: string;
        pucValidUntil?: string;
        lastServiceOdometer?: number;
    }, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    currentOdometer?: import("mongoose").SchemaDefinitionProperty<number, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    assignedDivision?: import("mongoose").SchemaDefinitionProperty<string, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    defaultDriver?: import("mongoose").SchemaDefinitionProperty<{
        name?: string;
        phone?: string;
    }, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    defaultEmployeeId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Vehicle, import("mongoose").Document<unknown, {}, Vehicle, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Vehicle & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, Vehicle>;
