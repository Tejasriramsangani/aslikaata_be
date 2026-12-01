import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type SupportTicketDocument = HydratedDocument<SupportTicket>;
export type SupportTicketEventDocument = HydratedDocument<SupportTicketEvent>;
export declare class SupportTicket {
    customerId: string;
    ticketCode: string;
    subject: string;
    category: string;
    priority: string;
    description: string;
    status: string;
    createdBy: string;
    assignedTo?: string | null;
}
export declare const SupportTicketSchema: MongooseSchema<SupportTicket, import("mongoose").Model<SupportTicket, any, any, any, any, any, SupportTicket>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    customerId?: import("mongoose").SchemaDefinitionProperty<string, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    ticketCode?: import("mongoose").SchemaDefinitionProperty<string, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    subject?: import("mongoose").SchemaDefinitionProperty<string, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    category?: import("mongoose").SchemaDefinitionProperty<string, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    priority?: import("mongoose").SchemaDefinitionProperty<string, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    description?: import("mongoose").SchemaDefinitionProperty<string, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<string, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    createdBy?: import("mongoose").SchemaDefinitionProperty<string, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    assignedTo?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, SupportTicket, import("mongoose").Document<unknown, {}, SupportTicket, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, SupportTicket>;
export declare class SupportTicketEvent {
    customerId: string;
    ticketId: string;
    eventType: string;
    actor: {
        userId?: string;
        name?: string;
        role: string;
    };
    changes?: Record<string, unknown>;
}
export declare const SupportTicketEventSchema: MongooseSchema<SupportTicketEvent, import("mongoose").Model<SupportTicketEvent, any, any, any, any, any, SupportTicketEvent>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, SupportTicketEvent, import("mongoose").Document<unknown, {}, SupportTicketEvent, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicketEvent & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    customerId?: import("mongoose").SchemaDefinitionProperty<string, SupportTicketEvent, import("mongoose").Document<unknown, {}, SupportTicketEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicketEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    ticketId?: import("mongoose").SchemaDefinitionProperty<string, SupportTicketEvent, import("mongoose").Document<unknown, {}, SupportTicketEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicketEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    eventType?: import("mongoose").SchemaDefinitionProperty<string, SupportTicketEvent, import("mongoose").Document<unknown, {}, SupportTicketEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicketEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    actor?: import("mongoose").SchemaDefinitionProperty<{
        userId?: string;
        name?: string;
        role: string;
    }, SupportTicketEvent, import("mongoose").Document<unknown, {}, SupportTicketEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicketEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    changes?: import("mongoose").SchemaDefinitionProperty<Record<string, unknown> | undefined, SupportTicketEvent, import("mongoose").Document<unknown, {}, SupportTicketEvent, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SupportTicketEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, SupportTicketEvent>;
