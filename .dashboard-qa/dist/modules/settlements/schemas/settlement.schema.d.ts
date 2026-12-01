import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type SettlementDocument = HydratedDocument<Settlement>;
export declare enum SettlementType {
    CASH = "CASH",
    UPI = "UPI",
    DONATE = "DONATE"
}
export declare enum SettlementStatus {
    COMPLETED = "COMPLETED",
    PENDING = "PENDING",
    FAILED = "FAILED"
}
export declare class Settlement {
    pickupId: string;
    type: SettlementType;
    amount: number;
    status: SettlementStatus;
    upiReference?: string | null;
    idempotencyKey: string;
    changedFromType?: string | null;
    changeReason?: string | null;
    donationRecipientId?: string | null;
    receiptNumber?: string | null;
    settledAt: Date;
}
export declare const SettlementSchema: MongooseSchema<Settlement, import("mongoose").Model<Settlement, any, any, any, any, any, Settlement>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    pickupId?: import("mongoose").SchemaDefinitionProperty<string, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    type?: import("mongoose").SchemaDefinitionProperty<SettlementType, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    amount?: import("mongoose").SchemaDefinitionProperty<number, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<SettlementStatus, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    upiReference?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    idempotencyKey?: import("mongoose").SchemaDefinitionProperty<string, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    changedFromType?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    changeReason?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    donationRecipientId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    receiptNumber?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    settledAt?: import("mongoose").SchemaDefinitionProperty<Date, Settlement, import("mongoose").Document<unknown, {}, Settlement, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Settlement & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, Settlement>;
