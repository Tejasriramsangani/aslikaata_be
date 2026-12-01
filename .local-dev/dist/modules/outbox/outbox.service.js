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
var OutboxService_1;
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Interval } from '@nestjs/schedule';
import { Model } from 'mongoose';
import { OutboxEvent, OutboxStatus } from '../../common/outbox/outbox-event.schema.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { Pickup } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { EmployeeProfile } from '../employees/schemas/employee-profile.schema.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationType } from '../notifications/schemas/notification.schema.js';
import { planNotifications } from '../notifications/notification-templates.js';
import { WhatsappNotificationsService, WHATSAPP_JOB } from '../notifications/whatsapp-notifications.service.js';
let OutboxService = OutboxService_1 = class OutboxService {
    outboxModel;
    realtimeGateway;
    pickupModel;
    employeeProfileModel;
    notificationsService;
    whatsapp;
    logger = new Logger(OutboxService_1.name);
    isProcessing = false;
    constructor(outboxModel, realtimeGateway, pickupModel, employeeProfileModel, notificationsService, whatsapp) {
        this.outboxModel = outboxModel;
        this.realtimeGateway = realtimeGateway;
        this.pickupModel = pickupModel;
        this.employeeProfileModel = employeeProfileModel;
        this.notificationsService = notificationsService;
        this.whatsapp = whatsapp;
    }
    async createEvent(eventType, payload, session) {
        const [event] = await this.outboxModel.create([
            {
                eventType,
                payload,
                status: OutboxStatus.PENDING,
                retryCount: 0,
            },
        ], { session });
        return event;
    }
    async handleScheduledProcessing() {
        if (this.isProcessing)
            return;
        this.isProcessing = true;
        try {
            await this.processPendingEvents();
        }
        catch (err) {
            this.logger.error(`Scheduled outbox processing encountered an error: ${err.message}`);
        }
        finally {
            this.isProcessing = false;
        }
    }
    async processPendingEvents() {
        const pendingEvents = await this.outboxModel
            .find({ status: OutboxStatus.PENDING, eventType: { $ne: WHATSAPP_JOB } })
            .sort({ occurredAt: 1 })
            .limit(50);
        let processedCount = 0;
        let failedCount = 0;
        for (const event of pendingEvents) {
            try {
                event.status = OutboxStatus.PROCESSING;
                await event.save();
                await this.dispatchEvent(event.eventType, event.payload, event.occurredAt);
                event.status = OutboxStatus.PUBLISHED;
                event.error = undefined;
                await event.save();
                processedCount++;
            }
            catch (err) {
                this.logger.error(`Error processing outbox event ${event._id}: ${err.message}`, err.stack);
                event.retryCount += 1;
                event.error = err.message || 'Unknown processing error';
                if (event.retryCount >= 5) {
                    event.status = OutboxStatus.FAILED;
                }
                else {
                    event.status = OutboxStatus.PENDING;
                }
                await event.save();
                failedCount++;
            }
        }
        return { processed: processedCount, failed: failedCount };
    }
    async dispatchEvent(eventType, payload, occurredAt) {
        switch (eventType) {
            case 'pickup.requested':
                await this.realtimeGateway.emitToAdminQueue('pickup.requested', payload);
                break;
            case 'pickup.assigned':
                if (payload.employeeUserId) {
                    await this.realtimeGateway.emitToEmployee(payload.employeeUserId, 'pickup.assigned', payload);
                }
                if (payload.customerId) {
                    await this.realtimeGateway.emitToUser(payload.customerId, 'pickup.assigned', payload);
                }
                await this.realtimeGateway.emitToAdminDashboard('pickup.assigned', payload);
                break;
            case 'pickup.status_changed':
                if (payload.pickupId) {
                    await this.realtimeGateway.emitToPickup(payload.pickupId, 'pickup.status_changed', payload);
                }
                await this.realtimeGateway.emitToAdminDashboard('pickup.status_changed', payload);
                await this.notifyEmployeeOfPickupChange(payload);
                await this.sendPlannedNotifications(eventType, payload);
                break;
            case 'summary.ready':
                if (payload.customerId) {
                    await this.realtimeGateway.emitToUser(payload.customerId, 'summary.ready', payload);
                }
                if (payload.pickupId) {
                    await this.realtimeGateway.emitToPickup(payload.pickupId, 'summary.ready', payload);
                }
                await this.sendPlannedNotifications(eventType, payload);
                break;
            case 'settlement.completed':
            case 'otp.verified':
                if (payload.pickupId) {
                    await this.realtimeGateway.emitToPickup(payload.pickupId, eventType, payload);
                }
                break;
            case 'pickup.completed':
                if (payload.pickupId) {
                    await this.realtimeGateway.emitToPickup(payload.pickupId, 'pickup.completed', payload);
                }
                await this.realtimeGateway.emitToAdminDashboard('pickup.completed', payload);
                break;
            case 'employee.approved':
            case 'employee.document_rejected':
                if (payload.employeeUserId) {
                    await this.realtimeGateway.emitToEmployee(payload.employeeUserId, eventType, payload);
                }
                await this.realtimeGateway.emitToAdminDashboard(eventType, payload);
                await this.sendPlannedNotifications(eventType, payload);
                break;
            default:
                this.logger.log(`Default event dispatch: ${eventType}`);
                if (payload.pickupId) {
                    await this.realtimeGateway.emitToPickup(payload.pickupId, eventType, payload);
                }
        }
        await this.whatsapp?.handleDomainEvent(eventType, payload, occurredAt);
    }
    async notifyEmployeeOfPickupChange(payload) {
        try {
            const isAssigned = payload.toStatus === PickupStatus.ASSIGNED;
            const isRescheduled = payload.action === 'RESCHEDULED';
            const isCancelled = payload.toStatus === PickupStatus.CANCELLED;
            if (!payload.pickupId || (!isAssigned && !isRescheduled && !isCancelled))
                return;
            const pickup = await this.pickupModel.findById(payload.pickupId);
            const profileId = pickup?.assignment?.employeeProfileId;
            if (!pickup || !profileId)
                return;
            if (isRescheduled && pickup.status !== PickupStatus.ASSIGNED)
                return;
            const profile = await this.employeeProfileModel.findById(profileId);
            if (!profile)
                return;
            const slot = pickup.timeSlotSnapshot?.displayLabel;
            const when = [pickup.scheduledDate, slot].filter(Boolean).join(', ');
            const where = [pickup.addressSnapshot?.line1, pickup.addressSnapshot?.city].filter(Boolean).join(', ');
            const data = { pickupId: pickup._id.toString(), pickupCode: pickup.pickupCode };
            if (isCancelled) {
                await this.notificationsService.notify({
                    userId: profile.userId.toString(),
                    type: NotificationType.PICKUP_CANCELLED,
                    title: 'Pickup cancelled',
                    body: `${pickup.pickupCode} (${when}) was cancelled. It has been removed from your route.`,
                    data,
                });
            }
            else if (isRescheduled) {
                await this.notificationsService.notify({
                    userId: profile.userId.toString(),
                    type: NotificationType.PICKUP_RESCHEDULED,
                    title: 'Pickup rescheduled',
                    body: `${pickup.pickupCode} moved to ${when}.${where ? ` Address: ${where}.` : ''}`,
                    data,
                });
            }
            else {
                await this.notificationsService.notify({
                    userId: profile.userId.toString(),
                    type: NotificationType.PICKUP_ASSIGNED,
                    title: 'New pickup assigned',
                    body: `${pickup.pickupCode} • ${when}${where ? ` • ${where}` : ''}`,
                    data,
                });
            }
        }
        catch (err) {
            this.logger.warn(`Could not notify employee for pickup ${payload.pickupId}: ${err.message}`);
        }
    }
    async sendPlannedNotifications(eventType, payload) {
        try {
            let employeeName;
            if (eventType === 'pickup.status_changed' &&
                [PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED].includes(payload.toStatus) &&
                payload.customerId &&
                payload.pickupId) {
                const pickup = await this.pickupModel.findById(payload.pickupId);
                employeeName = pickup?.assignment?.employeeName;
            }
            for (const n of planNotifications(eventType, payload, { employeeName })) {
                await this.notificationsService.notify(n);
            }
        }
        catch (err) {
            this.logger.warn(`Could not send notifications for ${eventType}: ${err.message}`);
        }
    }
    async listEvents(status, limit = 50) {
        const filter = {};
        if (status)
            filter.status = status;
        return this.outboxModel.find(filter).sort({ occurredAt: -1 }).limit(limit);
    }
};
__decorate([
    Interval(5000),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], OutboxService.prototype, "handleScheduledProcessing", null);
OutboxService = OutboxService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(OutboxEvent.name)),
    __param(2, InjectModel(Pickup.name)),
    __param(3, InjectModel(EmployeeProfile.name)),
    __param(5, Optional()),
    __metadata("design:paramtypes", [Model,
        RealtimeGateway,
        Model,
        Model,
        NotificationsService,
        WhatsappNotificationsService])
], OutboxService);
export { OutboxService };
//# sourceMappingURL=outbox.service.js.map