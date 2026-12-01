import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type CustomerProfileDocument = HydratedDocument<CustomerProfile>;
export declare class SavedLocation {
    latitude: number;
    longitude: number;
    areaName: string;
    city: string;
    state: string;
    pincode: string;
    formattedAddress: string;
    houseNumber: string;
    landmark: string;
    updatedAt: Date;
}
export declare const SavedLocationSchema: MongooseSchema<SavedLocation, import("mongoose").Model<SavedLocation, any, any, any, any, any, SavedLocation>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    latitude?: import("mongoose").SchemaDefinitionProperty<number, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    longitude?: import("mongoose").SchemaDefinitionProperty<number, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    areaName?: import("mongoose").SchemaDefinitionProperty<string, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    city?: import("mongoose").SchemaDefinitionProperty<string, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    state?: import("mongoose").SchemaDefinitionProperty<string, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pincode?: import("mongoose").SchemaDefinitionProperty<string, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    formattedAddress?: import("mongoose").SchemaDefinitionProperty<string, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    houseNumber?: import("mongoose").SchemaDefinitionProperty<string, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    landmark?: import("mongoose").SchemaDefinitionProperty<string, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    updatedAt?: import("mongoose").SchemaDefinitionProperty<Date, SavedLocation, import("mongoose").Document<unknown, {}, SavedLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<SavedLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, SavedLocation>;
export declare class CustomerProfile {
    userId: string;
    fullName: string;
    email?: string | null;
    dateOfBirth?: Date | null;
    lastLocation?: SavedLocation | null;
}
export declare const CustomerProfileSchema: MongooseSchema<CustomerProfile, import("mongoose").Model<CustomerProfile, any, any, any, any, any, CustomerProfile>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, CustomerProfile, import("mongoose").Document<unknown, {}, CustomerProfile, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<CustomerProfile & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    userId?: import("mongoose").SchemaDefinitionProperty<string, CustomerProfile, import("mongoose").Document<unknown, {}, CustomerProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CustomerProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    fullName?: import("mongoose").SchemaDefinitionProperty<string, CustomerProfile, import("mongoose").Document<unknown, {}, CustomerProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CustomerProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    email?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, CustomerProfile, import("mongoose").Document<unknown, {}, CustomerProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CustomerProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    dateOfBirth?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, CustomerProfile, import("mongoose").Document<unknown, {}, CustomerProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CustomerProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    lastLocation?: import("mongoose").SchemaDefinitionProperty<SavedLocation | null | undefined, CustomerProfile, import("mongoose").Document<unknown, {}, CustomerProfile, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<CustomerProfile & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, CustomerProfile>;
