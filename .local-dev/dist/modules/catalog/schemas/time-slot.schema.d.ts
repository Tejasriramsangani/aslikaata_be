import { HydratedDocument } from 'mongoose';
export type TimeSlotDocument = HydratedDocument<TimeSlot>;
export declare class TimeSlot {
    startTime: string;
    endTime: string;
    displayLabel: string;
    maxPickups: number;
    displayOrder: number;
    isActive: boolean;
}
export declare const TimeSlotSchema: import("mongoose").Schema<TimeSlot, import("mongoose").Model<TimeSlot, any, any, any, any, any, TimeSlot>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, TimeSlot, import("mongoose").Document<unknown, {}, TimeSlot, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlot & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    startTime?: import("mongoose").SchemaDefinitionProperty<string, TimeSlot, import("mongoose").Document<unknown, {}, TimeSlot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    endTime?: import("mongoose").SchemaDefinitionProperty<string, TimeSlot, import("mongoose").Document<unknown, {}, TimeSlot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    displayLabel?: import("mongoose").SchemaDefinitionProperty<string, TimeSlot, import("mongoose").Document<unknown, {}, TimeSlot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    maxPickups?: import("mongoose").SchemaDefinitionProperty<number, TimeSlot, import("mongoose").Document<unknown, {}, TimeSlot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    displayOrder?: import("mongoose").SchemaDefinitionProperty<number, TimeSlot, import("mongoose").Document<unknown, {}, TimeSlot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    isActive?: import("mongoose").SchemaDefinitionProperty<boolean, TimeSlot, import("mongoose").Document<unknown, {}, TimeSlot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, TimeSlot>;
