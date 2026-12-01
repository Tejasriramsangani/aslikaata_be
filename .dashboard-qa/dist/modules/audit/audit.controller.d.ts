import { AuditService } from './audit.service.js';
export declare class AuditController {
    private readonly auditService;
    constructor(auditService: AuditService);
    getAuditLogs(actorId?: string, action?: string, resource?: string, resourceId?: string, startDate?: string, endDate?: string, page?: string, limit?: string): Promise<{
        total: number;
        page: number;
        limit: number;
        totalPages: number;
        logs: (import("mongoose").Document<unknown, {}, import("mongoose").Document<unknown, {}, import("../../common/audit/audit-log.schema.js").AuditLog, {}, import("mongoose").DefaultSchemaOptions> & import("../../common/audit/audit-log.schema.js").AuditLog & {
            _id: import("mongoose").Types.ObjectId;
        } & {
            __v: number;
        } & {
            id: string;
        }, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").Document<unknown, {}, import("../../common/audit/audit-log.schema.js").AuditLog, {}, import("mongoose").DefaultSchemaOptions> & import("../../common/audit/audit-log.schema.js").AuditLog & {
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
