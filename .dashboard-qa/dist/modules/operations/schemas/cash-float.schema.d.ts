import { HydratedDocument } from 'mongoose';
export type CashFloatDocument = HydratedDocument<CashFloat>;
export declare class CashFloat {
    date: string;
    employeeCode: string;
    employeeName: string;
    vehicleReg: string;
    openingFloatRupees: number;
    issuedTime: string;
    issuedByAdmin: string;
    verifiedCustomerCashPayoutsRupees: number;
    approvedRouteExpensesRupees: number;
    expectedCashReturnRupees: number;
    actualPhysicalCashReturnedRupees: number;
    varianceRupees: number;
    reconciledTime: string;
    reconciledByAdmin: string;
    status: string;
    auditNotes: string;
}
export declare const CashFloatSchema: import("mongoose").Schema<CashFloat, import("mongoose").Model<CashFloat, any, any, any, any, any, CashFloat>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    date?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    employeeCode?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    employeeName?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleReg?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    openingFloatRupees?: import("mongoose").SchemaDefinitionProperty<number, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    issuedTime?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    issuedByAdmin?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    verifiedCustomerCashPayoutsRupees?: import("mongoose").SchemaDefinitionProperty<number, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    approvedRouteExpensesRupees?: import("mongoose").SchemaDefinitionProperty<number, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    expectedCashReturnRupees?: import("mongoose").SchemaDefinitionProperty<number, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    actualPhysicalCashReturnedRupees?: import("mongoose").SchemaDefinitionProperty<number, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    varianceRupees?: import("mongoose").SchemaDefinitionProperty<number, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    reconciledTime?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    reconciledByAdmin?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    auditNotes?: import("mongoose").SchemaDefinitionProperty<string, CashFloat, import("mongoose").Document<unknown, {}, CashFloat, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CashFloat & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, CashFloat>;
