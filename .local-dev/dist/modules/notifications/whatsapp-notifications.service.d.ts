import { OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { OutboxEventDocument } from '../../common/outbox/outbox-event.schema.js';
import { PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { UserDocument } from '../identity/schemas/user.schema.js';
import { CustomerProfileDocument } from '../customers/schemas/customer-profile.schema.js';
import { SettlementDocument } from '../settlements/schemas/settlement.schema.js';
import type { ISmsService } from '../identity/sms/sms.interface.js';
export declare const WHATSAPP_JOB = "whatsapp.notification";
export declare class WhatsappNotificationsService implements OnModuleInit {
    private readonly jobs;
    private readonly pickups;
    private readonly users;
    private readonly profiles;
    private readonly settlements;
    private readonly config;
    private readonly sms;
    private readonly logger;
    constructor(jobs: Model<OutboxEventDocument>, pickups: Model<PickupDocument>, users: Model<UserDocument>, profiles: Model<CustomerProfileDocument>, settlements: Model<SettlementDocument>, config: ConfigService, sms: ISmsService);
    onModuleInit(): void;
    private enabled;
    handleDomainEvent(type: string, payload: Record<string, any>, occurredAt?: Date): Promise<void>;
    processPending(): Promise<void>;
    deliver(id: string): Promise<void>;
    recordDelivery(requestId: string, status: string, correlationId?: string): Promise<void>;
}
