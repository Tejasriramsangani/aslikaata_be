import { HydratedDocument } from 'mongoose';
export type DonationRecipientDocument = HydratedDocument<DonationRecipient>;
export declare class DonationRecipient {
    name: string;
    registrationNumber: string;
    causeDescription: string;
    accountDetails?: Record<string, any>;
    displayOrder: number;
    isActive: boolean;
}
export declare const DonationRecipientSchema: import("mongoose").Schema<DonationRecipient, import("mongoose").Model<DonationRecipient, any, any, any, any, any, DonationRecipient>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, DonationRecipient, import("mongoose").Document<unknown, {}, DonationRecipient, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<DonationRecipient & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    name?: import("mongoose").SchemaDefinitionProperty<string, DonationRecipient, import("mongoose").Document<unknown, {}, DonationRecipient, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DonationRecipient & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    registrationNumber?: import("mongoose").SchemaDefinitionProperty<string, DonationRecipient, import("mongoose").Document<unknown, {}, DonationRecipient, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DonationRecipient & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    causeDescription?: import("mongoose").SchemaDefinitionProperty<string, DonationRecipient, import("mongoose").Document<unknown, {}, DonationRecipient, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DonationRecipient & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    accountDetails?: import("mongoose").SchemaDefinitionProperty<Record<string, any> | undefined, DonationRecipient, import("mongoose").Document<unknown, {}, DonationRecipient, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DonationRecipient & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    displayOrder?: import("mongoose").SchemaDefinitionProperty<number, DonationRecipient, import("mongoose").Document<unknown, {}, DonationRecipient, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DonationRecipient & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isActive?: import("mongoose").SchemaDefinitionProperty<boolean, DonationRecipient, import("mongoose").Document<unknown, {}, DonationRecipient, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<DonationRecipient & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, DonationRecipient>;
