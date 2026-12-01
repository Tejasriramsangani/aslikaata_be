import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type AdminCredentialDocument = HydratedDocument<AdminCredential>;
export declare class AdminCredential {
    divisionId?: string | null;
    userId: string;
    email: string;
    passwordHash: string;
    name: string;
    role: string;
    assignedDivision: string;
    totpSecretEnc?: string | null;
    isTotpEnabled: boolean;
    failedLoginAttempts: number;
    lockedUntil?: Date | null;
}
export declare const AdminCredentialSchema: MongooseSchema<AdminCredential, import("mongoose").Model<AdminCredential, any, any, any, any, any, AdminCredential>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    divisionId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    userId?: import("mongoose").SchemaDefinitionProperty<string, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    email?: import("mongoose").SchemaDefinitionProperty<string, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    passwordHash?: import("mongoose").SchemaDefinitionProperty<string, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    name?: import("mongoose").SchemaDefinitionProperty<string, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    role?: import("mongoose").SchemaDefinitionProperty<string, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    assignedDivision?: import("mongoose").SchemaDefinitionProperty<string, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totpSecretEnc?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isTotpEnabled?: import("mongoose").SchemaDefinitionProperty<boolean, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    failedLoginAttempts?: import("mongoose").SchemaDefinitionProperty<number, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    lockedUntil?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, AdminCredential, import("mongoose").Document<unknown, {}, AdminCredential, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AdminCredential & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, AdminCredential>;
