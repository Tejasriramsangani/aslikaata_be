import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type InwardVoucherDocument = HydratedDocument<InwardVoucher>;
export interface InwardItemSubdoc {
    productId: string;
    categoryName: string;
    productName: string;
    ratePerKgRupees: number;
    grossWeightKg: number;
    deductionKg: number;
    deductionReason: string;
    netWeightKg: number;
    lineTotalRupees: number;
}
export declare class InwardVoucher {
    voucherNumber: string;
    channel: string;
    divisionId: string;
    divisionName: string;
    sellerName: string;
    sellerPhone: string;
    sellerType: string;
    vehicleReg: string;
    assignedCollectorName: string;
    truckGrossWeightKg: number;
    truckTareWeightKg: number;
    gstin: string;
    eWayBillNumber: string;
    items: InwardItemSubdoc[];
    totalGrossKg: number;
    totalDeductionKg: number;
    totalNetKg: number;
    grandTotalRupees: number;
    paymentMethod: string;
    paymentStatus: string;
    operatorName: string;
    status: string;
    reconciliationNotes: string;
    timestamp: string;
}
export declare const InwardVoucherSchema: MongooseSchema<InwardVoucher, import("mongoose").Model<InwardVoucher, any, any, any, any, any, InwardVoucher>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    voucherNumber?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    channel?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    divisionId?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    divisionName?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    sellerName?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    sellerPhone?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    sellerType?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleReg?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    assignedCollectorName?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    truckGrossWeightKg?: import("mongoose").SchemaDefinitionProperty<number, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    truckTareWeightKg?: import("mongoose").SchemaDefinitionProperty<number, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    gstin?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    eWayBillNumber?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    items?: import("mongoose").SchemaDefinitionProperty<InwardItemSubdoc[], InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totalGrossKg?: import("mongoose").SchemaDefinitionProperty<number, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totalDeductionKg?: import("mongoose").SchemaDefinitionProperty<number, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totalNetKg?: import("mongoose").SchemaDefinitionProperty<number, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    grandTotalRupees?: import("mongoose").SchemaDefinitionProperty<number, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    paymentMethod?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    paymentStatus?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    operatorName?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    reconciliationNotes?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    timestamp?: import("mongoose").SchemaDefinitionProperty<string, InwardVoucher, import("mongoose").Document<unknown, {}, InwardVoucher, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InwardVoucher & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, InwardVoucher>;
