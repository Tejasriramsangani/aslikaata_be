import { Model } from 'mongoose';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
export interface AuditQueryOptions {
    actorId?: string;
    action?: string;
    resource?: string;
    resourceId?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}
export declare class AuditService {
    private readonly auditLogModel;
    private readonly logger;
    constructor(auditLogModel: Model<AuditLogDocument>);
    recordLog(data: {
        actorId?: string | null;
        actorRole: string;
        action: string;
        resource: string;
        resourceId?: string | null;
        ipAddress?: string | null;
        userAgent?: string | null;
        metadata?: Record<string, any>;
    }): Promise<AuditLogDocument>;
    queryLogs(options?: AuditQueryOptions): Promise<{
        total: number;
        page: number;
        limit: number;
        totalPages: number;
        logs: (import("mongoose").Document<unknown, {}, import("mongoose").Document<unknown, {}, AuditLog, {}, import("mongoose").DefaultSchemaOptions> & AuditLog & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        }, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").Document<unknown, {}, AuditLog, {}, import("mongoose").DefaultSchemaOptions> & AuditLog & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        } & Required<{
            _id: import("mongoose").Types.ObjectId;
        }>)[];
    }>;
}
