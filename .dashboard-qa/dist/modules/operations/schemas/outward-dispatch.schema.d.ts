import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type OutwardDispatchDocument = HydratedDocument<OutwardDispatch>;
export declare class OutwardDispatch {
    divisionId?: string | null;
    gatePassNumber: string;
    destinationMillName: string;
    destinationCity: string;
    categoryName: string;
    productName: string;
    dispatchedWeightKg: number;
    agreedMillRatePerKgRupees: number;
    inwardCostPerKgRupees: number;
    grossRealizedMarginRupees: number;
    totalInvoiceValueRupees: number;
    vehicleReg: string;
    driverName: string;
    driverPhone: string;
    eWayBillNumber: string;
    paymentStatus: string;
    dispatchTimestamp: string;
    authorizedBy: string;
}
export declare const OutwardDispatchSchema: MongooseSchema<OutwardDispatch, import("mongoose").Model<OutwardDispatch, any, any, any, any, any, OutwardDispatch>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    divisionId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    gatePassNumber?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    destinationMillName?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    destinationCity?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    categoryName?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    productName?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    dispatchedWeightKg?: import("mongoose").SchemaDefinitionProperty<number, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    agreedMillRatePerKgRupees?: import("mongoose").SchemaDefinitionProperty<number, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    inwardCostPerKgRupees?: import("mongoose").SchemaDefinitionProperty<number, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    grossRealizedMarginRupees?: import("mongoose").SchemaDefinitionProperty<number, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totalInvoiceValueRupees?: import("mongoose").SchemaDefinitionProperty<number, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleReg?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    driverName?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    driverPhone?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    eWayBillNumber?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    paymentStatus?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    dispatchTimestamp?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    authorizedBy?: import("mongoose").SchemaDefinitionProperty<string, OutwardDispatch, import("mongoose").Document<unknown, {}, OutwardDispatch, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OutwardDispatch & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, OutwardDispatch>;
