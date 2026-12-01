import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { PickupStatus, SettlementPreference } from './pickup-status.enum.js';
export type PickupDocument = HydratedDocument<Pickup>;
export declare class AddressSnapshot {
    line1: string;
    line2?: string;
    houseNumber?: string;
    city: string;
    state: string;
    pincode: string;
    location: {
        type: string;
        coordinates: number[];
    };
    landmark?: string | null;
}
export declare const AddressSnapshotSchema: MongooseSchema<AddressSnapshot, import("mongoose").Model<AddressSnapshot, any, any, any, any, any, AddressSnapshot>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, AddressSnapshot, import("mongoose").Document<unknown, {}, AddressSnapshot, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<AddressSnapshot & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    line1?: import("mongoose").SchemaDefinitionProperty<string, AddressSnapshot, import("mongoose").Document<unknown, {}, AddressSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AddressSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    line2?: import("mongoose").SchemaDefinitionProperty<string | undefined, AddressSnapshot, import("mongoose").Document<unknown, {}, AddressSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AddressSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    houseNumber?: import("mongoose").SchemaDefinitionProperty<string | undefined, AddressSnapshot, import("mongoose").Document<unknown, {}, AddressSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AddressSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    city?: import("mongoose").SchemaDefinitionProperty<string, AddressSnapshot, import("mongoose").Document<unknown, {}, AddressSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AddressSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    state?: import("mongoose").SchemaDefinitionProperty<string, AddressSnapshot, import("mongoose").Document<unknown, {}, AddressSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AddressSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pincode?: import("mongoose").SchemaDefinitionProperty<string, AddressSnapshot, import("mongoose").Document<unknown, {}, AddressSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AddressSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    location?: import("mongoose").SchemaDefinitionProperty<{
        type: string;
        coordinates: number[];
    }, AddressSnapshot, import("mongoose").Document<unknown, {}, AddressSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AddressSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    landmark?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, AddressSnapshot, import("mongoose").Document<unknown, {}, AddressSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<AddressSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, AddressSnapshot>;
export declare class TimeSlotSnapshot {
    startTime: string;
    endTime: string;
    displayLabel: string;
}
export declare const TimeSlotSnapshotSchema: MongooseSchema<TimeSlotSnapshot, import("mongoose").Model<TimeSlotSnapshot, any, any, any, any, any, TimeSlotSnapshot>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, TimeSlotSnapshot, import("mongoose").Document<unknown, {}, TimeSlotSnapshot, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlotSnapshot & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    startTime?: import("mongoose").SchemaDefinitionProperty<string, TimeSlotSnapshot, import("mongoose").Document<unknown, {}, TimeSlotSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlotSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    endTime?: import("mongoose").SchemaDefinitionProperty<string, TimeSlotSnapshot, import("mongoose").Document<unknown, {}, TimeSlotSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlotSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    displayLabel?: import("mongoose").SchemaDefinitionProperty<string, TimeSlotSnapshot, import("mongoose").Document<unknown, {}, TimeSlotSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<TimeSlotSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, TimeSlotSnapshot>;
export declare class WeightRangeSnapshot {
    name: string;
    displayLabel: string;
    minGrams: number;
    maxGrams: number;
}
export declare const WeightRangeSnapshotSchema: MongooseSchema<WeightRangeSnapshot, import("mongoose").Model<WeightRangeSnapshot, any, any, any, any, any, WeightRangeSnapshot>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, WeightRangeSnapshot, import("mongoose").Document<unknown, {}, WeightRangeSnapshot, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<WeightRangeSnapshot & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    name?: import("mongoose").SchemaDefinitionProperty<string, WeightRangeSnapshot, import("mongoose").Document<unknown, {}, WeightRangeSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRangeSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    displayLabel?: import("mongoose").SchemaDefinitionProperty<string, WeightRangeSnapshot, import("mongoose").Document<unknown, {}, WeightRangeSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRangeSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    minGrams?: import("mongoose").SchemaDefinitionProperty<number, WeightRangeSnapshot, import("mongoose").Document<unknown, {}, WeightRangeSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRangeSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    maxGrams?: import("mongoose").SchemaDefinitionProperty<number, WeightRangeSnapshot, import("mongoose").Document<unknown, {}, WeightRangeSnapshot, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<WeightRangeSnapshot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, WeightRangeSnapshot>;
export declare class PickupAssignment {
    employeeProfileId: string;
    employeeCode: string;
    employeeName: string;
    employeePhone?: string | null;
    vehicleType: string;
    vehicleNumber: string;
    assignedAt: Date;
    assignedBy: string;
    method?: string;
}
export declare const PickupAssignmentSchema: MongooseSchema<PickupAssignment, import("mongoose").Model<PickupAssignment, any, any, any, any, any, PickupAssignment>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    employeeProfileId?: import("mongoose").SchemaDefinitionProperty<string, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    employeeCode?: import("mongoose").SchemaDefinitionProperty<string, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    employeeName?: import("mongoose").SchemaDefinitionProperty<string, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    employeePhone?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleType?: import("mongoose").SchemaDefinitionProperty<string, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    vehicleNumber?: import("mongoose").SchemaDefinitionProperty<string, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    assignedAt?: import("mongoose").SchemaDefinitionProperty<Date, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    assignedBy?: import("mongoose").SchemaDefinitionProperty<string, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    method?: import("mongoose").SchemaDefinitionProperty<string | undefined, PickupAssignment, import("mongoose").Document<unknown, {}, PickupAssignment, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupAssignment & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupAssignment>;
export declare class OrderMeta {
    orderType: 'BULK' | 'WEEKLY';
    limitKgApplied: number;
    rangeMinKg: number;
    rangeMaxKg: number;
    decidedAt: Date;
}
export declare const OrderMetaSchema: MongooseSchema<OrderMeta, import("mongoose").Model<OrderMeta, any, any, any, any, any, OrderMeta>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, OrderMeta, import("mongoose").Document<unknown, {}, OrderMeta, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<OrderMeta & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    orderType?: import("mongoose").SchemaDefinitionProperty<"BULK" | "WEEKLY", OrderMeta, import("mongoose").Document<unknown, {}, OrderMeta, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OrderMeta & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    limitKgApplied?: import("mongoose").SchemaDefinitionProperty<number, OrderMeta, import("mongoose").Document<unknown, {}, OrderMeta, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OrderMeta & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    rangeMinKg?: import("mongoose").SchemaDefinitionProperty<number, OrderMeta, import("mongoose").Document<unknown, {}, OrderMeta, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OrderMeta & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    rangeMaxKg?: import("mongoose").SchemaDefinitionProperty<number, OrderMeta, import("mongoose").Document<unknown, {}, OrderMeta, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OrderMeta & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    decidedAt?: import("mongoose").SchemaDefinitionProperty<Date, OrderMeta, import("mongoose").Document<unknown, {}, OrderMeta, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<OrderMeta & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, OrderMeta>;
export declare class PickupTimestamps {
    requestedAt: Date;
    scheduledAt?: Date | null;
    assignedAt?: Date | null;
    onTheWayAt?: Date | null;
    arrivedAt?: Date | null;
    verifiedAt?: Date | null;
    startedAt?: Date | null;
    measuredAt?: Date | null;
    confirmedAt?: Date | null;
    settledAt?: Date | null;
    otpVerifiedAt?: Date | null;
    invoicedAt?: Date | null;
    completedAt?: Date | null;
    cancelledAt?: Date | null;
    failedAt?: Date | null;
}
export declare const PickupTimestampsSchema: MongooseSchema<PickupTimestamps, import("mongoose").Model<PickupTimestamps, any, any, any, any, any, PickupTimestamps>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    requestedAt?: import("mongoose").SchemaDefinitionProperty<Date, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    scheduledAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    assignedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    onTheWayAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    arrivedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    verifiedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    startedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    measuredAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    confirmedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    settledAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    otpVerifiedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    invoicedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    completedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    cancelledAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    failedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupTimestamps, import("mongoose").Document<unknown, {}, PickupTimestamps, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTimestamps & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupTimestamps>;
export declare class PickupItem {
    productId: string;
    productName: string;
    categoryId: string;
    grossWeightGrams: number;
    wastageGrams: number;
    netWeightGrams: number;
    wastageReason?: string | null;
    rateId: string;
    ratePerKgSnapshot: number;
    amount: number;
}
export declare const PickupItemSchema: MongooseSchema<PickupItem, import("mongoose").Model<PickupItem, any, any, any, any, any, PickupItem>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    productId?: import("mongoose").SchemaDefinitionProperty<string, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    productName?: import("mongoose").SchemaDefinitionProperty<string, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    categoryId?: import("mongoose").SchemaDefinitionProperty<string, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    grossWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    wastageGrams?: import("mongoose").SchemaDefinitionProperty<number, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    netWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    wastageReason?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    rateId?: import("mongoose").SchemaDefinitionProperty<string, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    ratePerKgSnapshot?: import("mongoose").SchemaDefinitionProperty<number, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    amount?: import("mongoose").SchemaDefinitionProperty<number, PickupItem, import("mongoose").Document<unknown, {}, PickupItem, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupItem & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupItem>;
export declare class PickupTotals {
    grossWeightGrams: number;
    wastageGrams: number;
    netWeightGrams: number;
    totalAmount: number;
}
export declare const PickupTotalsSchema: MongooseSchema<PickupTotals, import("mongoose").Model<PickupTotals, any, any, any, any, any, PickupTotals>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupTotals, import("mongoose").Document<unknown, {}, PickupTotals, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupTotals & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    grossWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, PickupTotals, import("mongoose").Document<unknown, {}, PickupTotals, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTotals & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    wastageGrams?: import("mongoose").SchemaDefinitionProperty<number, PickupTotals, import("mongoose").Document<unknown, {}, PickupTotals, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTotals & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    netWeightGrams?: import("mongoose").SchemaDefinitionProperty<number, PickupTotals, import("mongoose").Document<unknown, {}, PickupTotals, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTotals & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totalAmount?: import("mongoose").SchemaDefinitionProperty<number, PickupTotals, import("mongoose").Document<unknown, {}, PickupTotals, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupTotals & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupTotals>;
export declare class PickupConfirmation {
    confirmedBy?: string | null;
    method: string;
    summaryHash?: string | null;
    confirmedAt?: Date | null;
}
export declare const PickupConfirmationSchema: MongooseSchema<PickupConfirmation, import("mongoose").Model<PickupConfirmation, any, any, any, any, any, PickupConfirmation>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupConfirmation, import("mongoose").Document<unknown, {}, PickupConfirmation, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupConfirmation & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    confirmedBy?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickupConfirmation, import("mongoose").Document<unknown, {}, PickupConfirmation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupConfirmation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    method?: import("mongoose").SchemaDefinitionProperty<string, PickupConfirmation, import("mongoose").Document<unknown, {}, PickupConfirmation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupConfirmation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    summaryHash?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickupConfirmation, import("mongoose").Document<unknown, {}, PickupConfirmation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupConfirmation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    confirmedAt?: import("mongoose").SchemaDefinitionProperty<Date | null | undefined, PickupConfirmation, import("mongoose").Document<unknown, {}, PickupConfirmation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupConfirmation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupConfirmation>;
export declare class PickupClosure {
    reason?: string | null;
    notes?: string | null;
    closedBy?: string | null;
}
export declare const PickupClosureSchema: MongooseSchema<PickupClosure, import("mongoose").Model<PickupClosure, any, any, any, any, any, PickupClosure>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupClosure, import("mongoose").Document<unknown, {}, PickupClosure, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupClosure & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    reason?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickupClosure, import("mongoose").Document<unknown, {}, PickupClosure, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupClosure & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    notes?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickupClosure, import("mongoose").Document<unknown, {}, PickupClosure, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupClosure & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    closedBy?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, PickupClosure, import("mongoose").Document<unknown, {}, PickupClosure, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupClosure & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupClosure>;
export declare class PickupPreparation {
    tools: string[];
    remarks: string;
}
export declare const PickupPreparationSchema: MongooseSchema<PickupPreparation, import("mongoose").Model<PickupPreparation, any, any, any, any, any, PickupPreparation>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupPreparation, import("mongoose").Document<unknown, {}, PickupPreparation, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupPreparation & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    tools?: import("mongoose").SchemaDefinitionProperty<string[], PickupPreparation, import("mongoose").Document<unknown, {}, PickupPreparation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupPreparation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    remarks?: import("mongoose").SchemaDefinitionProperty<string, PickupPreparation, import("mongoose").Document<unknown, {}, PickupPreparation, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupPreparation & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupPreparation>;
export declare class PickupPhoto {
    fileUrl: string;
    uploadedAt: Date;
}
export declare const PickupPhotoSchema: MongooseSchema<PickupPhoto, import("mongoose").Model<PickupPhoto, any, any, any, any, any, PickupPhoto>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, PickupPhoto, import("mongoose").Document<unknown, {}, PickupPhoto, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<PickupPhoto & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    fileUrl?: import("mongoose").SchemaDefinitionProperty<string, PickupPhoto, import("mongoose").Document<unknown, {}, PickupPhoto, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupPhoto & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    uploadedAt?: import("mongoose").SchemaDefinitionProperty<Date, PickupPhoto, import("mongoose").Document<unknown, {}, PickupPhoto, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<PickupPhoto & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, PickupPhoto>;
export declare class Pickup {
    pickupSize?: 'SMALL' | 'LARGE' | null;
    pickupCode: string;
    customerId: string;
    addressSnapshot: AddressSnapshot;
    scheduledDate: string;
    timeSlotId: string;
    timeSlotSnapshot: TimeSlotSnapshot;
    estimatedWeightRangeId: string;
    estimatedWeightSnapshot: WeightRangeSnapshot;
    categories: string[];
    requestedProducts: string[];
    settlementPreference: SettlementPreference;
    status: PickupStatus;
    assignment?: PickupAssignment | null;
    timestamps: PickupTimestamps;
    preparation: PickupPreparation;
    photos: PickupPhoto[];
    items: PickupItem[];
    totals: PickupTotals;
    confirmation: PickupConfirmation;
    closure: PickupClosure;
    orderMeta: OrderMeta;
    divisionId?: string | null;
    routeRunId?: string | null;
    stopSequence?: number | null;
    unassigned: boolean;
    needsAdminReview: boolean;
    createdAt?: Date;
    updatedAt?: Date;
}
export declare const PickupSchema: MongooseSchema<Pickup, import("mongoose").Model<Pickup, any, any, any, any, any, Pickup>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & import("mongoose").HydratedDocumentOverrides<{
    id: string;
}>, {
    pickupSize?: import("mongoose").SchemaDefinitionProperty<"SMALL" | "LARGE" | null | undefined, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    pickupCode?: import("mongoose").SchemaDefinitionProperty<string, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    customerId?: import("mongoose").SchemaDefinitionProperty<string, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    addressSnapshot?: import("mongoose").SchemaDefinitionProperty<AddressSnapshot, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    scheduledDate?: import("mongoose").SchemaDefinitionProperty<string, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    timeSlotId?: import("mongoose").SchemaDefinitionProperty<string, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    timeSlotSnapshot?: import("mongoose").SchemaDefinitionProperty<TimeSlotSnapshot, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    estimatedWeightRangeId?: import("mongoose").SchemaDefinitionProperty<string, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    estimatedWeightSnapshot?: import("mongoose").SchemaDefinitionProperty<WeightRangeSnapshot, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    categories?: import("mongoose").SchemaDefinitionProperty<string[], Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    requestedProducts?: import("mongoose").SchemaDefinitionProperty<string[], Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    settlementPreference?: import("mongoose").SchemaDefinitionProperty<SettlementPreference, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    status?: import("mongoose").SchemaDefinitionProperty<PickupStatus, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    assignment?: import("mongoose").SchemaDefinitionProperty<PickupAssignment | null | undefined, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    timestamps?: import("mongoose").SchemaDefinitionProperty<PickupTimestamps, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    preparation?: import("mongoose").SchemaDefinitionProperty<PickupPreparation, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    photos?: import("mongoose").SchemaDefinitionProperty<PickupPhoto[], Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    items?: import("mongoose").SchemaDefinitionProperty<PickupItem[], Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    totals?: import("mongoose").SchemaDefinitionProperty<PickupTotals, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    confirmation?: import("mongoose").SchemaDefinitionProperty<PickupConfirmation, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    closure?: import("mongoose").SchemaDefinitionProperty<PickupClosure, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    orderMeta?: import("mongoose").SchemaDefinitionProperty<OrderMeta, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    divisionId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    routeRunId?: import("mongoose").SchemaDefinitionProperty<string | null | undefined, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    stopSequence?: import("mongoose").SchemaDefinitionProperty<number | null | undefined, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    unassigned?: import("mongoose").SchemaDefinitionProperty<boolean, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    needsAdminReview?: import("mongoose").SchemaDefinitionProperty<boolean, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    createdAt?: import("mongoose").SchemaDefinitionProperty<Date | undefined, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
    updatedAt?: import("mongoose").SchemaDefinitionProperty<Date | undefined, Pickup, import("mongoose").Document<unknown, {}, Pickup, {
        id: string;
    }, import("mongoose").DefaultSchemaOptions> & Omit<Pickup & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    }, "id"> & import("mongoose").HydratedDocumentOverrides<{
        id: string;
    }>> | undefined;
}, Pickup>;
