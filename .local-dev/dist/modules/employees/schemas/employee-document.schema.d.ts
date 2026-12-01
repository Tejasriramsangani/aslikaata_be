import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type EmployeeDocumentDocument = HydratedDocument<EmployeeDocument>;
export declare enum DocType {
    AADHAAR = "AADHAAR",
    DRIVING_LICENSE = "DRIVING_LICENSE",
    VEHICLE_RC = "VEHICLE_RC"
}
export declare enum DocumentStatus {
    PENDING = "PENDING",
    VERIFIED = "VERIFIED",
    REJECTED = "REJECTED"
}
export declare class EmployeeDocument {
    employeeProfileId: string;
    docType: DocType;
    identifierEnc: string;
    identifierMasked: string;
    fileUrl: string;
    version: number;
    isCurrent: boolean;
    status: DocumentStatus;
    rejectionReason?: string | null;
    expiresOn?: Date | null;
    reviewedBy?: string | null;
    reviewedAt?: Date | null;
}
export declare const EmployeeDocumentSchema: MongooseSchema<EmployeeDocument, import("mongoose").Model<EmployeeDocument, any, any, any, any, any, EmployeeDocument>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    employeeProfileId?: import("mongoose").SchemaDefinitionProperty<string, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    docType?: import("mongoose").SchemaDefinitionProperty<DocType, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    identifierEnc?: import("mongoose").SchemaDefinitionProperty<string, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    identifierMasked?: import("mongoose").SchemaDefinitionProperty<string, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    fileUrl?: import("mongoose").SchemaDefinitionProperty<string, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    version?: import("mongoose").SchemaDefinitionProperty<number, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isCurrent?: import("mongoose").SchemaDefinitionProperty<boolean, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<DocumentStatus, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    rejectionReason?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    expiresOn?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    reviewedBy?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    reviewedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, EmployeeDocument, import("mongoose").Document<unknown, {}, EmployeeDocument, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<EmployeeDocument & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, EmployeeDocument>;
