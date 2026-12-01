import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { CustomerReportingService } from './customer-reporting.service.js';
declare class CreateCustomerSupportTicketDto {
    subject: string;
    category: string;
    priority: string;
    description: string;
}
export declare class CustomerReportingController {
    private readonly reports;
    constructor(reports: CustomerReportingService);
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
    summary(id: string, user: CurrentUserPayload): Promise<{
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
    tickets(id: string, page?: string, limit?: string, status?: string): Promise<{
        items: (import("./schemas/support-ticket.schema.js").SupportTicket & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        })[];
        total: number;
        page: number;
        limit: number;
        summary: any;
    }>;
    createTicket(id: string, body: CreateCustomerSupportTicketDto, user: CurrentUserPayload): Promise<import("mongoose").Document<unknown, {}, import("./schemas/support-ticket.schema.js").SupportTicket, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/support-ticket.schema.js").SupportTicket & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
}
export {};
