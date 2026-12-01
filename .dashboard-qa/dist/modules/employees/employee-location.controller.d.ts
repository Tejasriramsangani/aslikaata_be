import { Types } from 'mongoose';
import type { Connection } from 'mongoose';
import { type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { SequenceService } from '../../common/database/sequence.service.js';
declare class AllocationDto {
    divisionId: string;
    fullName?: string;
    mobile?: string;
}
export declare class EmployeeLocationController {
    private readonly connection;
    private readonly transactions;
    private readonly sequence;
    constructor(connection: Connection, transactions: TransactionRunner, sequence: SequenceService);
    private allowed;
    list(user: CurrentUserPayload, location?: string): Promise<import("mongodb").WithId<import("bson").Document>[]>;
    create(user: CurrentUserPayload, dto: AllocationDto): Promise<{
        _id: Types.ObjectId;
        userId: import("mongodb").ObjectId;
        fullName: string;
        employeeCode: string;
        divisionId: Types.ObjectId;
        status: string;
        onDuty: boolean;
        createdAt: Date;
        updatedAt: Date;
    }>;
    edit(user: CurrentUserPayload, id: string, dto: AllocationDto): Promise<{
        updatedAt: Date;
        fullName?: string | undefined;
        divisionId: Types.ObjectId;
        _id: import("mongodb").ObjectId;
    }>;
}
export {};
