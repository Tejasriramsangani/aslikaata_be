import { Model, type ClientSession } from 'mongoose';
import { PickupDocument } from './schemas/pickup.schema.js';
import { PickupEventDocument } from './schemas/pickup-event.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { OutboxService } from '../outbox/outbox.service.js';
export interface TransitionContext {
    pickup: PickupDocument;
    toStatus: PickupStatus;
    actor: {
        userId?: string | null;
        role: string;
        name?: string | null;
    };
    payload?: Record<string, any>;
    reason?: string;
    session?: ClientSession | null;
}
export declare class PickupStateMachineService {
    private readonly eventModel;
    private readonly outboxService?;
    private readonly logger;
    constructor(eventModel: Model<PickupEventDocument>, outboxService?: OutboxService | undefined);
    private readonly allowedTransitions;
    validateTransition(ctx: TransitionContext): void;
    transition(ctx: TransitionContext): Promise<PickupDocument>;
    private updateTimestamps;
}
