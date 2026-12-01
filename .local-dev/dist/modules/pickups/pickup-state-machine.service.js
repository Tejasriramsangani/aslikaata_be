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
var PickupStateMachineService_1;
import { Injectable, BadRequestException, ForbiddenException, Logger, Optional, } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PickupEvent } from './schemas/pickup-event.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
import { OutboxService } from '../outbox/outbox.service.js';
let PickupStateMachineService = PickupStateMachineService_1 = class PickupStateMachineService {
    eventModel;
    outboxService;
    logger = new Logger(PickupStateMachineService_1.name);
    constructor(eventModel, outboxService) {
        this.eventModel = eventModel;
        this.outboxService = outboxService;
    }
    allowedTransitions = {
        [PickupStatus.REQUESTED]: [PickupStatus.SCHEDULED, PickupStatus.ASSIGNED, PickupStatus.CANCELLED],
        [PickupStatus.SCHEDULED]: [PickupStatus.ASSIGNED, PickupStatus.CANCELLED],
        [PickupStatus.ASSIGNED]: [PickupStatus.SCHEDULED, PickupStatus.ON_THE_WAY, PickupStatus.CANCELLED],
        [PickupStatus.ON_THE_WAY]: [PickupStatus.ARRIVED, PickupStatus.CANCELLED],
        [PickupStatus.ARRIVED]: [PickupStatus.VERIFIED, PickupStatus.FAILED, PickupStatus.CANCELLED],
        [PickupStatus.VERIFIED]: [PickupStatus.IN_PROGRESS, PickupStatus.FAILED],
        [PickupStatus.IN_PROGRESS]: [PickupStatus.MEASURED, PickupStatus.FAILED],
        [PickupStatus.MEASURED]: [PickupStatus.SUMMARY_READY, PickupStatus.FAILED],
        [PickupStatus.SUMMARY_READY]: [PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.MEASURED, PickupStatus.FAILED],
        [PickupStatus.CUSTOMER_CONFIRMED]: [PickupStatus.SETTLED, PickupStatus.PAYMENT_PENDING, PickupStatus.MEASURED],
        [PickupStatus.PAYMENT_PENDING]: [PickupStatus.SETTLED, PickupStatus.FAILED],
        [PickupStatus.SETTLED]: [PickupStatus.OTP_VERIFIED],
        [PickupStatus.OTP_VERIFIED]: [PickupStatus.INVOICED],
        [PickupStatus.INVOICED]: [PickupStatus.COMPLETED],
        [PickupStatus.COMPLETED]: [],
        [PickupStatus.CANCELLED]: [],
        [PickupStatus.FAILED]: [],
    };
    validateTransition(ctx) {
        const { pickup, toStatus, actor, payload } = ctx;
        const fromStatus = pickup.status;
        const allowedNext = this.allowedTransitions[fromStatus] || [];
        if (!allowedNext.includes(toStatus)) {
            throw new BadRequestException(`Invalid status transition: Cannot move pickup from ${fromStatus} to ${toStatus}`);
        }
        switch (toStatus) {
            case PickupStatus.SCHEDULED:
                if (actor.role !== UserRole.ADMIN && actor.role !== 'SYSTEM') {
                    throw new ForbiddenException('Only system or admin can schedule pickups');
                }
                if (fromStatus === PickupStatus.ASSIGNED && (actor.role !== UserRole.ADMIN || !ctx.reason?.trim()))
                    throw new ForbiddenException('Only an admin can remove an assignment with a reason');
                if (fromStatus === PickupStatus.ASSIGNED && pickup.assignment)
                    throw new BadRequestException('Clear the assignment before returning a pickup to the queue');
                break;
            case PickupStatus.ASSIGNED:
                if (actor.role !== UserRole.ADMIN && actor.role !== 'SYSTEM') {
                    throw new ForbiddenException('Only operations admin can assign employees');
                }
                break;
            case PickupStatus.ON_THE_WAY:
            case PickupStatus.ARRIVED:
            case PickupStatus.VERIFIED:
            case PickupStatus.IN_PROGRESS:
            case PickupStatus.MEASURED:
            case PickupStatus.SETTLED:
                if (actor.role !== UserRole.EMPLOYEE && actor.role !== 'SYSTEM') {
                    throw new ForbiddenException('Only the assigned employee can perform this field action');
                }
                if (actor.role === UserRole.EMPLOYEE && (!pickup.assignment?.employeeProfileId || !payload?.employeeProfileId || pickup.assignment.employeeProfileId.toString() !== payload.employeeProfileId.toString())) {
                    throw new ForbiddenException('Only the assigned employee for this pickup can take action');
                }
                break;
            case PickupStatus.OTP_VERIFIED:
            case PickupStatus.INVOICED:
            case PickupStatus.COMPLETED:
                if (actor.role !== UserRole.EMPLOYEE && actor.role !== 'SYSTEM') {
                    throw new ForbiddenException('Only the assigned employee or system can complete the pickup');
                }
                if (actor.role === UserRole.EMPLOYEE && (!pickup.assignment?.employeeProfileId || !payload?.employeeProfileId || pickup.assignment.employeeProfileId.toString() !== payload.employeeProfileId.toString())) {
                    throw new ForbiddenException('Only the assigned employee for this pickup can take action');
                }
                break;
            case PickupStatus.CUSTOMER_CONFIRMED:
                if (actor.role !== UserRole.CUSTOMER) {
                    throw new ForbiddenException('Only the customer can approve the pickup summary');
                }
                if (pickup.customerId.toString() !== actor.userId) {
                    throw new ForbiddenException('You can only approve summaries for your own pickups');
                }
                break;
            case PickupStatus.CANCELLED:
                const isPastOnTheWay = [
                    PickupStatus.ON_THE_WAY,
                    PickupStatus.ARRIVED,
                    PickupStatus.VERIFIED,
                    PickupStatus.IN_PROGRESS,
                ].includes(fromStatus);
                if (isPastOnTheWay && actor.role !== UserRole.ADMIN) {
                    throw new ForbiddenException('Pickup cannot be cancelled by customer once the employee is on the way. Please contact support.');
                }
                if (!ctx.reason) {
                    throw new BadRequestException('A reason is required to cancel a pickup');
                }
                break;
            case PickupStatus.FAILED:
                if (!ctx.reason) {
                    throw new BadRequestException('A reason is required to mark a pickup as failed');
                }
                break;
        }
    }
    async transition(ctx) {
        this.validateTransition(ctx);
        const { pickup, toStatus, actor, payload, reason } = ctx;
        const session = ctx.session ?? undefined;
        const fromStatus = pickup.status;
        const now = new Date();
        pickup.status = toStatus;
        this.updateTimestamps(pickup, toStatus, now);
        if (toStatus === PickupStatus.CANCELLED || toStatus === PickupStatus.FAILED) {
            pickup.closure = {
                reason: reason || 'Closed',
                notes: payload?.notes || null,
                closedBy: actor.userId || null,
            };
        }
        await (session ? pickup.save({ session }) : pickup.save());
        const eventRow = {
            pickupId: pickup._id.toString(),
            eventType: `STATUS_${toStatus}`,
            fromStatus,
            toStatus,
            actor: {
                userId: actor.userId || null,
                role: actor.role,
                name: actor.name || null,
            },
            payload: { ...payload, reason },
        };
        if (session)
            await this.eventModel.create([eventRow], { session });
        else
            await this.eventModel.create(eventRow);
        this.logger.log(`Pickup ${pickup.pickupCode} transitioned from ${fromStatus} -> ${toStatus} by ${actor.role}`);
        if (this.outboxService) {
            const outboxPayload = {
                pickupId: pickup._id.toString(),
                pickupCode: pickup.pickupCode,
                customerId: pickup.customerId,
                fromStatus,
                toStatus,
                actorRole: actor.role,
                reason: reason || null,
            };
            if (session)
                await this.outboxService.createEvent('pickup.status_changed', outboxPayload, session);
            else
                await this.outboxService.createEvent('pickup.status_changed', outboxPayload);
        }
        return pickup;
    }
    updateTimestamps(pickup, status, now) {
        if (!pickup.timestamps) {
            pickup.timestamps = {};
        }
        switch (status) {
            case PickupStatus.SCHEDULED:
                pickup.timestamps.scheduledAt = now;
                break;
            case PickupStatus.ASSIGNED:
                pickup.timestamps.assignedAt = now;
                break;
            case PickupStatus.ON_THE_WAY:
                pickup.timestamps.onTheWayAt = now;
                break;
            case PickupStatus.ARRIVED:
                pickup.timestamps.arrivedAt = now;
                break;
            case PickupStatus.VERIFIED:
                pickup.timestamps.verifiedAt = now;
                break;
            case PickupStatus.IN_PROGRESS:
                pickup.timestamps.startedAt = now;
                break;
            case PickupStatus.MEASURED:
                pickup.timestamps.measuredAt = now;
                break;
            case PickupStatus.CUSTOMER_CONFIRMED:
                pickup.timestamps.confirmedAt = now;
                break;
            case PickupStatus.SETTLED:
                pickup.timestamps.settledAt = now;
                break;
            case PickupStatus.OTP_VERIFIED:
                pickup.timestamps.otpVerifiedAt = now;
                break;
            case PickupStatus.INVOICED:
                pickup.timestamps.invoicedAt = now;
                break;
            case PickupStatus.COMPLETED:
                pickup.timestamps.completedAt = now;
                break;
            case PickupStatus.CANCELLED:
                pickup.timestamps.cancelledAt = now;
                break;
            case PickupStatus.FAILED:
                pickup.timestamps.failedAt = now;
                break;
        }
    }
};
PickupStateMachineService = PickupStateMachineService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(PickupEvent.name)),
    __param(1, Optional()),
    __metadata("design:paramtypes", [Model,
        OutboxService])
], PickupStateMachineService);
export { PickupStateMachineService };
//# sourceMappingURL=pickup-state-machine.service.js.map