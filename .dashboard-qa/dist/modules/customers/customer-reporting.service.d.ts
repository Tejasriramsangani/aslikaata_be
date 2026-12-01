import { Model, Types } from 'mongoose';
import { User } from '../identity/schemas/user.schema.js';
import { Pickup } from '../pickups/schemas/pickup.schema.js';
import { PickupEvent } from '../pickups/schemas/pickup-event.schema.js';
import { SupportTicket, SupportTicketEvent } from './schemas/support-ticket.schema.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
export declare function customerPeriod(from?: string, to?: string): {
    $lt?: Date | undefined;
    $gte?: Date | undefined;
};
export declare function customerPage(page?: string, limit?: string): {
    p: number;
    n: number;
};
export declare class CustomerReportingService {
    private readonly users;
    private readonly pickups;
    private readonly events;
    private readonly tickets;
    private readonly ticketEvents;
    private readonly transactions;
    constructor(users: Model<User>, pickups: Model<Pickup>, events: Model<PickupEvent>, tickets: Model<SupportTicket>, ticketEvents: Model<SupportTicketEvent>, transactions: TransactionRunner);
    directory(query: {
        page?: string;
        limit?: string;
        q?: string;
        status?: string;
        from?: string;
        to?: string;
        sort?: string;
    }): Promise<{
        items: any;
        total: any;
        summary: any;
        page: number;
        limit: number;
    }>;
    assertCustomer(id: string): Promise<void>;
    summary(id: string, financial: boolean): Promise<{
        total: any;
        completed: any;
        cancelled: any;
        scheduled: any;
        collectedKg: number | null;
        paidPaise: any;
        pendingPaise: any;
        firstRequest: any;
        lastRequest: any;
        openSupport: null;
    }>;
    activity(id: string, page?: string, limit?: string, type?: string): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
        coverage: string[];
    }>;
    ticketsForCustomer(id: string, page?: string, limit?: string, status?: string): Promise<{
        items: (SupportTicket & {
            _id: Types.ObjectId;
        } & {
            __v: number;
        })[];
        total: number;
        page: number;
        limit: number;
        summary: any;
    }>;
    createTicket(id: string, dto: {
        subject: string;
        category: string;
        priority: string;
        description: string;
    }, actor: {
        userId: string;
        role: string;
        name?: string;
    }): Promise<import("mongoose").Document<unknown, {}, SupportTicket, {}, import("mongoose").DefaultSchemaOptions> & SupportTicket & {
        _id: Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
}
