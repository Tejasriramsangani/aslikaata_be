import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type EmployeeProfileDocument = HydratedDocument<EmployeeProfile>;
export declare enum EmployeeStatus {
    ONBOARDING = "ONBOARDING",
    PENDING_REVIEW = "PENDING_REVIEW",
    APPROVED = "APPROVED",
    SUSPENDED = "SUSPENDED",
    REJECTED = "REJECTED"
}
export declare class EmployeeProfile {
    divisionId?: string | null;
    userId: string;
    employeeCode: string;
    fullName: string;
    dateOfBirth?: Date | null;
    gender?: string | null;
    status: EmployeeStatus;
    onDuty: boolean;
    dutyChangedAt?: Date | null;
    vehicleType?: string | null;
    vehicleNumber?: string | null;
    approvedAt?: Date | null;
    approvedBy?: string | null;
    suspendedReason?: string | null;
    activeDeviceId?: string | null;
    address?: Record<string, any> | null;
    pickerRequestId?: string | null;
}
export declare const EmployeeProfileSchema: MongooseSchema<EmployeeProfile, import("mongoose").Model<EmployeeProfile, any, any, any, any, any, EmployeeProfile>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    divisionId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    userId?: import("mongoose").SchemaDefinitionProperty<string, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    employeeCode?: import("mongoose").SchemaDefinitionProperty<string, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    fullName?: import("mongoose").SchemaDefinitionProperty<string, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    dateOfBirth?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    gender?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<EmployeeStatus, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    onDuty?: import("mongoose").SchemaDefinitionProperty<boolean, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    dutyChangedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleType?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleNumber?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    approvedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    approvedBy?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    suspendedReason?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    activeDeviceId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    address?: import("mongoose").SchemaDefinitionProperty<Record<string, any> | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pickerRequestId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeProfile, import("mongoose").Document<unknown, {}, EmployeeProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, EmployeeProfile>;
