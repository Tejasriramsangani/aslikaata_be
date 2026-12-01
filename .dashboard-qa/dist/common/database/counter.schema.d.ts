import { HydratedDocument } from 'mongoose';
export type CounterDocument = HydratedDocument<Counter>;
export declare class Counter {
    _id: string;
    seq: number;
}
export declare const CounterSchema: import("mongoose").Schema<Counter, import("mongoose").Model<Counter, any, any, any, any, any, Counter>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, Counter, import("mongoose").Document<unknown, {}, Counter, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<Counter & Required<{
    _id: string;
}> & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    _id?: import("mongoose").SchemaDefinitionProperty<string, Counter, import("mongoose").Document<unknown, {}, Counter, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Counter & Required<{
        _id: string;
    }> & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    seq?: import("mongoose").SchemaDefinitionProperty<number, Counter, import("mongoose").Document<unknown, {}, Counter, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Counter & Required<{
        _id: string;
    }> & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, Counter>;
