import { Model, type ClientSession } from 'mongoose';
import { DailyStatDocument } from './schemas/daily-stat.schema.js';
import { PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { SettlementDocument } from '../settlements/schemas/settlement.schema.js';
export declare class DailyStatsService {
    private readonly statModel;
    private readonly logger;
    constructor(statModel: Model<DailyStatDocument>);
    formatDateKey(date?: Date): string;
    recordPickupCompletion(pickup: PickupDocument, settlement: SettlementDocument, session?: ClientSession): Promise<void>;
    recordPickupCancellation(date?: Date, session?: ClientSession): Promise<void>;
    recordPickupFailure(date?: Date, session?: ClientSession): Promise<void>;
}
