import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type OtpChallengeDocument = HydratedDocument<OtpChallenge>;
export declare enum OtpPurpose {
    LOGIN = "LOGIN",
    PICKUP_COMPLETION = "PICKUP_COMPLETION"
}
export declare class OtpChallenge {
    mobile: string;
    purpose: OtpPurpose;
    pickupId?: string | null;
    summaryHash?: string | null;
    codeHash: string;
    channel: string;
    codeEnc?: string | null;
    attempts: number;
    maxAttempts: number;
    expiresAt: Date;
    resendCooldownUntil: Date;
    consumedAt?: Date | null;
}
export declare const OtpChallengeSchema: MongooseSchema<OtpChallenge, import("mongoose").Model<OtpChallenge, any, any, any, any, any, OtpChallenge>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    mobile?: import("mongoose").SchemaDefinitionProperty<string, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    purpose?: import("mongoose").SchemaDefinitionProperty<OtpPurpose, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pickupId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    summaryHash?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    codeHash?: import("mongoose").SchemaDefinitionProperty<string, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    channel?: import("mongoose").SchemaDefinitionProperty<string, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    codeEnc?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    attempts?: import("mongoose").SchemaDefinitionProperty<number, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    maxAttempts?: import("mongoose").SchemaDefinitionProperty<number, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    expiresAt?: import("mongoose").SchemaDefinitionProperty<Date, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    resendCooldownUntil?: import("mongoose").SchemaDefinitionProperty<Date, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    consumedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, OtpChallenge, import("mongoose").Document<unknown, {}, OtpChallenge, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OtpChallenge & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, OtpChallenge>;
