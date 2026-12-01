import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type PickerRequestDocument = HydratedDocument<PickerRequest>;
export declare enum PickerRequestStatus {
    PENDING = "PENDING",
    APPROVED = "APPROVED",
    REJECTED = "REJECTED"
}
export declare enum PickerWorkType {
    FIELD_COLLECTOR = "FIELD_COLLECTOR",
    DRIVER = "DRIVER"
}
export declare enum PickerVehicleType {
    NONE = "NONE",
    BICYCLE = "BICYCLE",
    BIKE = "BIKE",
    E_RICKSHAW = "E_RICKSHAW",
    AUTO = "AUTO",
    MINI_TRUCK = "MINI_TRUCK"
}
export declare enum PickerAvailability {
    FULL_TIME = "FULL_TIME",
    PART_TIME = "PART_TIME",
    WEEKENDS = "WEEKENDS"
}
export declare const VEHICLE_LABELS: Record<PickerVehicleType, string>;
export declare class PickerRequest {
    requestCode: string;
    fullName: string;
    mobile: string;
    alternateMobile?: string | null;
    email?: string | null;
    address: {
        line1: string;
        area: string;
        landmark?: string | null;
        city: string;
        district?: string | null;
        state: string;
        pincode: string;
    };
    workType: PickerWorkType;
    vehicleType: PickerVehicleType;
    vehicleNumber?: string | null;
    experienceYears: number;
    availability: PickerAvailability;
    about?: string | null;
    status: PickerRequestStatus;
    reviewedBy?: string | null;
    reviewedByName?: string | null;
    reviewedAt?: Date | null;
    rejectionReason?: string | null;
    userId?: string | null;
    employeeProfileId?: string | null;
    employeeCode?: string | null;
}
export declare const PickerRequestSchema: MongooseSchema<PickerRequest, import("mongoose").Model<PickerRequest, any, any, any, any, any, PickerRequest>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    requestCode?: import("mongoose").SchemaDefinitionProperty<string, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    fullName?: import("mongoose").SchemaDefinitionProperty<string, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    mobile?: import("mongoose").SchemaDefinitionProperty<string, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    alternateMobile?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    email?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    address?: import("mongoose").SchemaDefinitionProperty<{
        line1: string;
        area: string;
        landmark?: string | null;
        city: string;
        district?: string | null;
        state: string;
        pincode: string;
    }, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    workType?: import("mongoose").SchemaDefinitionProperty<PickerWorkType, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleType?: import("mongoose").SchemaDefinitionProperty<PickerVehicleType, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleNumber?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    experienceYears?: import("mongoose").SchemaDefinitionProperty<number, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    availability?: import("mongoose").SchemaDefinitionProperty<PickerAvailability, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    about?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<PickerRequestStatus, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    reviewedBy?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    reviewedByName?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    reviewedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    rejectionReason?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    userId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    employeeProfileId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    employeeCode?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickerRequest, import("mongoose").Document<unknown, {}, PickerRequest, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickerRequest & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickerRequest>;
