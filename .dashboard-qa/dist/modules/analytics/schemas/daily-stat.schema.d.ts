import { HydratedDocument } from 'mongoose';
export type DailyStatDocument = HydratedDocument<DailyStat>;
export declare enum DailyStatScope {
    OVERALL = "OVERALL",
    CATEGORY = "CATEGORY",
    PRODUCT = "PRODUCT",
    EMPLOYEE = "EMPLOYEE",
    PINCODE = "PINCODE"
}
export declare class DailyStat {
    date: string;
    scope: DailyStatScope;
    refId?: string | null;
    refKey?: string | null;
    pickupsCompleted: number;
    pickupsCancelled: number;
    pickupsFailed: number;
    grossWeightGrams: number;
    wastageGrams: number;
    netWeightGrams: number;
    totalAmount: number;
    cashAmount: number;
    upiAmount: number;
    donationAmount: number;
    durationSecondsTotal: number;
    estimateVarianceGrams: number;
}
export declare const DailyStatSchema: import("mongoose").Schema<DailyStat, import("mongoose").Model<DailyStat, any, any, any, any, any, DailyStat>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    date?: import("mongoose").SchemaDefinitionProperty<string, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    scope?: import("mongoose").SchemaDefinitionProperty<DailyStatScope, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    refId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    refKey?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pickupsCompleted?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pickupsCancelled?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pickupsFailed?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    grossWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    wastageGrams?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    netWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totalAmount?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    cashAmount?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    upiAmount?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    donationAmount?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    durationSecondsTotal?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    estimateVarianceGrams?: import("mongoose").SchemaDefinitionProperty<number, DailyStat, import("mongoose").Document<unknown, {}, DailyStat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DailyStat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, DailyStat>;
