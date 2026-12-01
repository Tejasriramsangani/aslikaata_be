import { Model, type ClientSession } from 'mongoose';
import { CounterDocument } from './counter.schema.js';
export type CodeTakenCheck = (code: string) => Promise<boolean>;
export declare class SequenceService {
    private readonly counterModel;
    constructor(counterModel: Model<CounterDocument>);
    getNextSequence(sequenceName: string, initialOffset?: number, session?: ClientSession): Promise<number>;
    generateUniqueCode(prefix: string, length: number, isTaken?: CodeTakenCheck): Promise<string>;
    generatePickupCode(isTaken?: CodeTakenCheck): Promise<string>;
    generateInvoiceNumber(session?: ClientSession): Promise<string>;
    generateEmployeeCode(isTaken?: CodeTakenCheck): Promise<string>;
}
