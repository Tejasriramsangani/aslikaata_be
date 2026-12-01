import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
export type AddressDocument = HydratedDocument<Address>;
export declare class GeoLocation {
    type: string;
    coordinates: number[];
}
export declare const GeoLocationSchema: MongooseSchema<GeoLocation, import("mongoose").Model<GeoLocation, any, any, any, any, any, GeoLocation>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, GeoLocation, import("mongoose").Document<unknown, {}, GeoLocation, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<GeoLocation & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    type?: import("mongoose").SchemaDefinitionProperty<string, GeoLocation, import("mongoose").Document<unknown, {}, GeoLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<GeoLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    coordinates?: import("mongoose").SchemaDefinitionProperty<number[], GeoLocation, import("mongoose").Document<unknown, {}, GeoLocation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<GeoLocation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, GeoLocation>;
export declare class Address {
    userId: string;
    line1: string;
    line2?: string | null;
    label?: 'HOME' | 'WORK' | 'OTHER';
    labelName?: string;
    houseNumber?: string;
    city: string;
    state: string;
    pincode: string;
    location: GeoLocation;
    isDefault: boolean;
    landmark?: string | null;
}
export declare const AddressSchema: MongooseSchema<Address, import("mongoose").Model<Address, any, any, any, any, any, Address>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, Address, import("mongoose").Document<unknown, {}, Address, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    userId?: import("mongoose").SchemaDefinitionProperty<string, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    line1?: import("mongoose").SchemaDefinitionProperty<string, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    line2?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    label?: import("mongoose").SchemaDefinitionProperty<"HOME" | "WORK" | "OTHER" | undefined, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    labelName?: import("mongoose").SchemaDefinitionProperty<string | undefined, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    houseNumber?: import("mongoose").SchemaDefinitionProperty<string | undefined, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    city?: import("mongoose").SchemaDefinitionProperty<string, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    state?: import("mongoose").SchemaDefinitionProperty<string, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pincode?: import("mongoose").SchemaDefinitionProperty<string, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    location?: import("mongoose").SchemaDefinitionProperty<GeoLocation, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isDefault?: import("mongoose").SchemaDefinitionProperty<boolean, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    landmark?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Address, import("mongoose").Document<unknown, {}, Address, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Address & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, Address>;
