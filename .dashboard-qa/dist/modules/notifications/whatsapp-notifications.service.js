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
var WhatsappNotificationsService_1;
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Interval } from '@nestjs/schedule';
import { createHash } from 'node:crypto';
import { Model, Types, isValidObjectId } from 'mongoose';
import { OutboxEvent, OutboxStatus } from '../../common/outbox/outbox-event.schema.js';
import { Pickup } from '../pickups/schemas/pickup.schema.js';
import { User } from '../identity/schemas/user.schema.js';
import { CustomerProfile } from '../customers/schemas/customer-profile.schema.js';
import { Settlement, SettlementStatus } from '../settlements/schemas/settlement.schema.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
import { SMS_SERVICE } from '../identity/sms/sms.interface.js';
import { whatsappKeysForEvent, whatsappVariables } from './whatsapp-notification-plan.js';
import { whatsappSetupReport } from './whatsapp-setup.js';
export const WHATSAPP_JOB = 'whatsapp.notification';
let WhatsappNotificationsService = WhatsappNotificationsService_1 = class WhatsappNotificationsService {
    jobs;
    pickups;
    users;
    profiles;
    settlements;
    config;
    sms;
    logger = new Logger(WhatsappNotificationsService_1.name);
    constructor(jobs, pickups, users, profiles, settlements, config, sms) {
        this.jobs = jobs;
        this.pickups = pickups;
        this.users = users;
        this.profiles = profiles;
        this.settlements = settlements;
        this.config = config;
        this.sms = sms;
    }
    onModuleInit() {
        const report = whatsappSetupReport((key) => this.config.get(key));
        if (!report.channelOn)
            return;
        const state = [
            `login OTP ${report.otpReady ? 'ready' : 'NOT ready'}`,
            `customer updates ${report.customerUpdatesOn ? 'ON' : 'OFF'}`,
        ].join(', ');
        if (report.missing.length === 0)
            this.logger.log(`WhatsApp: ${state}. All templates configured.`);
        else
            this.logger.warn(`WhatsApp: ${state}. Not set in .env: ${report.missing.join(', ')}`);
    }
    enabled() {
        return this.config.get('FAST2SMS_WA_NOTIFICATIONS_ENABLED') === 'true' &&
            this.config.get('SMS_PROVIDER') === 'fast2sms' && this.config.get('FAST2SMS_CHANNEL') === 'whatsapp' &&
            !!this.config.get('FAST2SMS_WA_API_KEY')?.trim() &&
            Number.isFinite(Date.parse(this.config.get('FAST2SMS_WA_NOTIFICATIONS_SINCE', '')));
    }
    async handleDomainEvent(type, payload, occurredAt) {
        if (!this.enabled() || !occurredAt || new Date(occurredAt).getTime() < Date.parse(this.config.get('FAST2SMS_WA_NOTIFICATIONS_SINCE', '')) ||
            !isValidObjectId(payload.pickupId))
            return;
        try {
            const keys = whatsappKeysForEvent(type, payload);
            if (!keys.length)
                return;
            const pickup = await this.pickups.findById(payload.pickupId);
            if (!pickup)
                return;
            for (const key of keys) {
                if (key === 'PICKUP_COMPLETED_PAYMENT' && (pickup.status !== 'COMPLETED' ||
                    !await this.settlements.findOne({ pickupId: String(pickup._id), status: SettlementStatus.COMPLETED })))
                    continue;
                if (key === 'PICKUP_CANCELLED' && pickup.status !== 'CANCELLED')
                    continue;
                if (['PICKUP_REQUEST_RECEIVED', 'PICKUP_CONFIRMED', 'EMPLOYEE_ASSIGNED'].includes(key) &&
                    ['CANCELLED', 'FAILED', 'COMPLETED'].includes(pickup.status))
                    continue;
                if (['PICKUP_CONFIRMED', 'EMPLOYEE_ASSIGNED'].includes(key) && !pickup.assignment)
                    continue;
                const assignment = key === 'EMPLOYEE_ASSIGNED' ? `${pickup.assignment?.employeeProfileId}:${pickup.assignment?.assignedAt?.toISOString()}` : '';
                const id = new Types.ObjectId(createHash('sha256').update(`whatsapp:v1:${pickup._id}:${key}:${assignment}`).digest('hex').slice(0, 24));
                try {
                    await this.jobs.create({ _id: id, eventType: WHATSAPP_JOB, status: OutboxStatus.PENDING, retryCount: 0,
                        payload: { pickupId: String(pickup._id), key, assignment, delivery: { state: 'QUEUED' } } });
                }
                catch (error) {
                    if (error?.code !== 11000)
                        throw error;
                }
            }
        }
        catch {
            this.logger.warn('WhatsApp job preparation failed; business operation remains committed.');
            throw new Error('WhatsApp job preparation failed');
        }
    }
    async processPending() {
        if (!this.enabled())
            return;
        const pending = await this.jobs.find({ eventType: WHATSAPP_JOB, status: OutboxStatus.PENDING }).sort({ occurredAt: 1 }).limit(25);
        for (const candidate of pending)
            await this.deliver(String(candidate._id));
    }
    async deliver(id) {
        if (!this.enabled())
            return;
        const job = await this.jobs.findOneAndUpdate({ _id: id, eventType: WHATSAPP_JOB, status: OutboxStatus.PENDING }, { $set: { status: OutboxStatus.PROCESSING, 'payload.delivery.state': 'DISPATCHING' } }, { returnDocument: 'after' });
        if (!job)
            return;
        let result = { accepted: false, errorCode: 'VALIDATION' };
        try {
            const pickup = await this.pickups.findById(job.payload.pickupId);
            if (pickup) {
                const [user, profile, settlement] = await Promise.all([
                    this.users.findById(pickup.customerId), this.profiles.findOne({ userId: pickup.customerId }),
                    job.payload.key === 'PICKUP_COMPLETED_PAYMENT' ? this.settlements.findOne({ pickupId: String(pickup._id), status: SettlementStatus.COMPLETED }) : null,
                ]);
                const variables = whatsappVariables(job.payload.key, pickup, profile?.fullName || '', settlement);
                const assignment = `${pickup.assignment?.employeeProfileId}:${pickup.assignment?.assignedAt?.toISOString()}`;
                if (variables && user?.status === 'ACTIVE' && user.roles.includes(UserRole.CUSTOMER) &&
                    (job.payload.key !== 'EMPLOYEE_ASSIGNED' || assignment === job.payload.assignment) && this.sms.sendTemplate) {
                    result = await this.sms.sendTemplate(user.mobile, { key: job.payload.key, variables, correlationId: String(job._id) });
                }
            }
        }
        catch {
            result = { accepted: false, errorCode: 'NETWORK', ambiguous: true };
        }
        await this.jobs.updateOne({ _id: job._id, status: OutboxStatus.PROCESSING }, { $set: {
                status: result.accepted ? OutboxStatus.PUBLISHED : OutboxStatus.FAILED,
                error: result.accepted ? null : result.errorCode || 'PROVIDER',
                'payload.delivery.state': result.accepted ? 'ACCEPTED' : result.ambiguous ? 'UNKNOWN' : 'REJECTED',
                ...(result.requestId ? { 'payload.delivery.requestId': result.requestId } : {}),
                'payload.delivery.httpStatus': result.httpStatus, 'payload.delivery.errorCode': result.errorCode,
            } });
    }
    async recordDelivery(requestId, status, correlationId) {
        const previous = status === 'sent' ? [null, 'sent'] : status === 'failed' ? [null, 'sent', 'failed'] :
            status === 'delivered' ? [null, 'sent', 'failed', 'delivered'] : [null, 'sent', 'failed', 'delivered', 'read'];
        const correlation = correlationId ? { _id: correlationId, $or: [
                { 'payload.delivery.requestId': { $exists: false } }, { 'payload.delivery.requestId': requestId },
            ] } : { 'payload.delivery.requestId': requestId };
        await this.jobs.updateOne({ eventType: WHATSAPP_JOB, ...correlation,
            'payload.delivery.providerStatus': { $in: previous } }, { $set: { 'payload.delivery.providerStatus': status, 'payload.delivery.updatedAt': new Date(),
                'payload.delivery.requestId': requestId,
                ...(['delivered', 'read'].includes(status) ? { status: OutboxStatus.PUBLISHED, error: null, 'payload.delivery.state': 'ACCEPTED' } : {}),
                ...(status === 'failed' ? { status: OutboxStatus.FAILED, error: 'DELIVERY_FAILED', 'payload.delivery.state': 'REJECTED' } : {}),
            } });
    }
};
__decorate([
    Interval(5000),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], WhatsappNotificationsService.prototype, "processPending", null);
WhatsappNotificationsService = WhatsappNotificationsService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(OutboxEvent.name)),
    __param(1, InjectModel(Pickup.name)),
    __param(2, InjectModel(User.name)),
    __param(3, InjectModel(CustomerProfile.name)),
    __param(4, InjectModel(Settlement.name)),
    __param(6, Inject(SMS_SERVICE)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model,
        Model,
        ConfigService, Object])
], WhatsappNotificationsService);
export { WhatsappNotificationsService };
//# sourceMappingURL=whatsapp-notifications.service.js.map