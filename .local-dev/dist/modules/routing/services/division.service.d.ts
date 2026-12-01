import { OnModuleInit } from '@nestjs/common';
import { Model } from 'mongoose';
import { Division, DivisionDocument } from '../schemas/division.schema.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { SequenceService } from '../../../common/database/sequence.service.js';
export declare class DivisionService implements OnModuleInit {
    private readonly divisionModel;
    private readonly transactionRunner?;
    private readonly sequenceService?;
    private readonly logger;
    constructor(divisionModel: Model<DivisionDocument>, transactionRunner?: TransactionRunner | undefined, sequenceService?: SequenceService | undefined);
    private checkOverlap;
    private validateInput;
    onModuleInit(): Promise<void>;
    create(data: {
        name: string;
        code: string;
        pincodes?: string[];
        boundary?: any;
        isActive?: boolean;
    }): Promise<DivisionDocument>;
    findAll(onlyActive?: boolean): Promise<DivisionDocument[]>;
    findById(id: string): Promise<DivisionDocument>;
    update(id: string, data: Partial<Division>): Promise<DivisionDocument>;
    delete(id: string): Promise<{
        success: boolean;
    }>;
    findDivisionForAddress(address: {
        pincode?: string;
        location?: {
            coordinates: number[];
        };
    }): Promise<DivisionDocument | null>;
}
