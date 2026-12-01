import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type YardReconciliationDocument = HydratedDocument<YardReconciliation>;
export declare class YardReconciliation {
    divisionId?: string | null;
    date: string;
    vehicleReg: string;
    collectorCode: string;
    collectorName: string;
    routeDivision: string;
    expectedFieldPickupsCount: number;
    reportedFieldTotalKg: number;
    physicalYardScaleKg: number;
    weightVarianceKg: number;
    variancePercentage: number;
    status: string;
    verifiedAt: string;
    supervisorName: string;
    auditNotes: string;
}
export declare const YardReconciliationSchema: MongooseSchema<YardReconciliation, import("mongoose").Model<YardReconciliation, any, any, any, any, any, YardReconciliation>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    divisionId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    date?: import("mongoose").SchemaDefinitionProperty<string, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleReg?: import("mongoose").SchemaDefinitionProperty<string, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    collectorCode?: import("mongoose").SchemaDefinitionProperty<string, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    collectorName?: import("mongoose").SchemaDefinitionProperty<string, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    routeDivision?: import("mongoose").SchemaDefinitionProperty<string, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    expectedFieldPickupsCount?: import("mongoose").SchemaDefinitionProperty<number, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    reportedFieldTotalKg?: import("mongoose").SchemaDefinitionProperty<number, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    physicalYardScaleKg?: import("mongoose").SchemaDefinitionProperty<number, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    weightVarianceKg?: import("mongoose").SchemaDefinitionProperty<number, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    variancePercentage?: import("mongoose").SchemaDefinitionProperty<number, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<string, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    verifiedAt?: import("mongoose").SchemaDefinitionProperty<string, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    supervisorName?: import("mongoose").SchemaDefinitionProperty<string, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    auditNotes?: import("mongoose").SchemaDefinitionProperty<string, YardReconciliation, import("mongoose").Document<unknown, {}, YardReconciliation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<YardReconciliation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, YardReconciliation>;
