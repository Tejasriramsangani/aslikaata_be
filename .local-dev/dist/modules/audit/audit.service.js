var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var AuditService_1;
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AuditLog } from '../../common/audit/audit-log.schema.js';
let AuditService = AuditService_1 = class AuditService {
    auditLogModel;
    logger = new Logger(AuditService_1.name);
    constructor(auditLogModel) {
        this.auditLogModel = auditLogModel;
    }
    async recordLog(data) {
        return this.auditLogModel.create({
            actorId: data.actorId || null,
            actorRole: data.actorRole,
            action: data.action,
            resource: data.resource,
            resourceId: data.resourceId || null,
            ipAddress: data.ipAddress || null,
            userAgent: data.userAgent || null,
            metadata: data.metadata || {},
        });
    }
    async queryLogs(options = {}) {
        const filter = {};
        if (options.actorId)
            filter.actorId = options.actorId;
        if (options.action)
            filter.action = options.action;
        if (options.resource)
            filter.resource = options.resource;
        if (options.resourceId)
            filter.resourceId = options.resourceId;
        if (options.startDate || options.endDate) {
            filter.createdAt = {};
            if (options.startDate)
                filter.createdAt.$gte = new Date(options.startDate);
            if (options.endDate)
                filter.createdAt.$lte = new Date(options.endDate);
        }
        const page = Math.max(1, options.page || 1);
        const limit = Math.min(100, options.limit || 50);
        const skip = (page - 1) * limit;
        const [total, logs] = await Promise.all([
            this.auditLogModel.countDocuments(filter),
            this.auditLogModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
        ]);
        return {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
            logs,
        };
    }
};
AuditService = AuditService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(AuditLog.name)),
    __metadata("design:paramtypes", [Model])
], AuditService);
export { AuditService };
//# sourceMappingURL=audit.service.js.map