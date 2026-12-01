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
var NotificationsService_1;
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { AppNotification, } from './schemas/notification.schema.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { PushService } from './push.service.js';
let NotificationsService = NotificationsService_1 = class NotificationsService {
    notificationModel;
    realtimeGateway;
    pushService;
    logger = new Logger(NotificationsService_1.name);
    constructor(notificationModel, realtimeGateway, pushService) {
        this.notificationModel = notificationModel;
        this.realtimeGateway = realtimeGateway;
        this.pushService = pushService;
    }
    toView(n) {
        return {
            id: n._id.toString(),
            type: n.type,
            title: n.title,
            body: n.body,
            data: n.data || {},
            readAt: n.readAt ?? null,
            createdAt: n.createdAt,
        };
    }
    async notify(input) {
        try {
            if (!isValidObjectId(input.userId))
                return null;
            const doc = await this.notificationModel.create({
                userId: input.userId,
                type: input.type,
                title: input.title,
                body: input.body,
                data: input.data || {},
            });
            const view = this.toView(doc);
            await this.realtimeGateway.emitToUser(input.userId, 'notification.new', view);
            await this.pushService.sendToUser(input.userId, {
                title: input.title,
                body: input.body,
                data: { ...input.data, notificationId: view.id },
            });
            return view;
        }
        catch (err) {
            this.logger.error(`Could not create notification for ${input.userId}: ${err.message}`);
            return null;
        }
    }
    async list(userId, opts = {}) {
        const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), 100);
        const filter = { userId };
        if (opts.unreadOnly)
            filter.readAt = null;
        const [items, unreadCount] = await Promise.all([
            this.notificationModel.find(filter).sort({ createdAt: -1 }).limit(limit),
            this.notificationModel.countDocuments({ userId, readAt: null }),
        ]);
        return { items: items.map((n) => this.toView(n)), unreadCount };
    }
    async unreadCount(userId) {
        return { unreadCount: await this.notificationModel.countDocuments({ userId, readAt: null }) };
    }
    async markRead(userId, id) {
        if (!isValidObjectId(id))
            throw new NotFoundException('Notification not found');
        const n = await this.notificationModel.findOneAndUpdate({ _id: id, userId, readAt: null }, { $set: { readAt: new Date() } }, { returnDocument: 'after' });
        if (!n) {
            const exists = await this.notificationModel.exists({ _id: id, userId });
            if (!exists)
                throw new NotFoundException('Notification not found');
        }
        return this.unreadCount(userId);
    }
    async markAllRead(userId) {
        await this.notificationModel.updateMany({ userId, readAt: null }, { $set: { readAt: new Date() } });
        return { unreadCount: 0 };
    }
};
NotificationsService = NotificationsService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(AppNotification.name)),
    __metadata("design:paramtypes", [Model,
        RealtimeGateway,
        PushService])
], NotificationsService);
export { NotificationsService };
//# sourceMappingURL=notifications.service.js.map