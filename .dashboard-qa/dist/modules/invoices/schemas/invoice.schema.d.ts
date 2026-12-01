import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type InvoiceDocument = HydratedDocument<Invoice>;
export declare enum InvoiceType {
    CUSTOMER_TAX_INVOICE = "CUSTOMER_TAX_INVOICE",
    DONATION_RECEIPT = "DONATION_RECEIPT"
}
export declare class InvoiceLineItem {
    productId: string;
    productName: string;
    grossWeightGrams: number;
    wastageGrams: number;
    netWeightGrams: number;
    ratePerKgSnapshot: number;
    amount: number;
}
export declare const InvoiceLineItemSchema: MongooseSchema<InvoiceLineItem, import("mongoose").Model<InvoiceLineItem, any, any, any, any, any, InvoiceLineItem>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, InvoiceLineItem, import("mongoose").Document<unknown, {}, InvoiceLineItem, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<InvoiceLineItem & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    productId?: import("mongoose").SchemaDefinitionProperty<string, InvoiceLineItem, import("mongoose").Document<unknown, {}, InvoiceLineItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InvoiceLineItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    productName?: import("mongoose").SchemaDefinitionProperty<string, InvoiceLineItem, import("mongoose").Document<unknown, {}, InvoiceLineItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InvoiceLineItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    grossWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, InvoiceLineItem, import("mongoose").Document<unknown, {}, InvoiceLineItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InvoiceLineItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    wastageGrams?: import("mongoose").SchemaDefinitionProperty<number, InvoiceLineItem, import("mongoose").Document<unknown, {}, InvoiceLineItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InvoiceLineItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    netWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, InvoiceLineItem, import("mongoose").Document<unknown, {}, InvoiceLineItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InvoiceLineItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    ratePerKgSnapshot?: import("mongoose").SchemaDefinitionProperty<number, InvoiceLineItem, import("mongoose").Document<unknown, {}, InvoiceLineItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InvoiceLineItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    amount?: import("mongoose").SchemaDefinitionProperty<number, InvoiceLineItem, import("mongoose").Document<unknown, {}, InvoiceLineItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<InvoiceLineItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, InvoiceLineItem>;
export declare class Invoice {
    pickupId: string;
    invoiceNumber: string;
    type: InvoiceType;
    pdfUrl?: string | null;
    lineItems: InvoiceLineItem[];
    grossWeightGrams: number;
    wastageGrams: number;
    netWeightGrams: number;
    totalAmount: number;
    settlementDetails?: Record<string, any>;
    issuedAt: Date;
}
export declare const InvoiceSchema: MongooseSchema<Invoice, import("mongoose").Model<Invoice, any, any, any, any, any, Invoice>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    pickupId?: import("mongoose").SchemaDefinitionProperty<string, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    invoiceNumber?: import("mongoose").SchemaDefinitionProperty<string, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    type?: import("mongoose").SchemaDefinitionProperty<InvoiceType, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pdfUrl?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    lineItems?: import("mongoose").SchemaDefinitionProperty<InvoiceLineItem[], Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    grossWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    wastageGrams?: import("mongoose").SchemaDefinitionProperty<number, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    netWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totalAmount?: import("mongoose").SchemaDefinitionProperty<number, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    settlementDetails?: import("mongoose").SchemaDefinitionProperty<Record<string, any> | undefined, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    issuedAt?: import("mongoose").SchemaDefinitionProperty<Date, Invoice, import("mongoose").Document<unknown, {}, Invoice, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Invoice & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, Invoice>;
