import type { Connection, ClientSession } from 'mongoose';
export declare class TransactionRunner {
    private readonly connection;
    private readonly logger;
    constructor(connection: Connection);
    private checkTransactionSupport;
    runInTransaction<T>(work: (session: ClientSession | null) => Promise<T>): Promise<T>;
}
