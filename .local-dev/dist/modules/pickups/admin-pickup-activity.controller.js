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
import { Controller, Get, NotFoundException, BadRequestException, Param, Query, UseGuards, } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { Pickup } from './schemas/pickup.schema.js';
import { PickupEvent } from './schemas/pickup-event.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { Settlement } from '../settlements/schemas/settlement.schema.js';
function getEventDisplayInfo(event) {
    const actorName = event.actor?.name || event.actor?.role || 'System';
    const reason = event.payload?.reason || event.payload?.notes || '';
    switch (event.eventType) {
        case 'STATUS_REQUESTED':
        case 'PICKUP_CREATED':
            return {
                title: 'Pickup Requested',
                description: 'Customer submitted pickup booking request.',
                stageCategory: 'BOOKING',
            };
        case 'STATUS_SCHEDULED':
            return {
                title: 'Pickup Scheduled',
                description: 'Scheduled for collection window.',
                stageCategory: 'SCHEDULING',
            };
        case 'STATUS_ASSIGNED':
            return {
                title: 'Employee Assigned',
                description: event.payload?.employeeName
                    ? `Assigned to ${event.payload.employeeName} (${event.payload.employeeCode || ''}) with vehicle ${event.payload.vehicleNumber || 'Standard'}.`
                    : 'Assigned to field technician.',
                stageCategory: 'DISPATCH',
            };
        case 'ASSIGNMENT_REASSIGNED':
            return {
                title: 'Employee Reassigned',
                description: `Reassigned from ${event.payload?.previousEmployeeName || 'previous employee'} to ${event.payload?.employeeName || 'replacement employee'}.${reason ? ` Reason: ${reason}` : ''}`,
                stageCategory: 'DISPATCH',
            };
        case 'ASSIGNMENT_UNASSIGNED':
            return {
                title: 'Assignment Removed',
                description: `Assignment unassigned by admin.${reason ? ` Reason: ${reason}` : ''}`,
                stageCategory: 'DISPATCH',
            };
        case 'ROUTE_SEQUENCE_REORDERED':
            return {
                title: 'Route Sequence Adjusted',
                description: `Planned stop sequence reordered by dispatcher.${reason ? ` Reason: ${reason}` : ''}`,
                stageCategory: 'ROUTING',
            };
        case 'STATUS_ON_THE_WAY':
            return {
                title: 'Employee En Route',
                description: `${actorName} started journey towards customer doorstep.`,
                stageCategory: 'FIELD_OPS',
            };
        case 'STATUS_ARRIVED':
            return {
                title: 'Employee Arrived',
                description: `${actorName} arrived at customer doorstep location.`,
                stageCategory: 'FIELD_OPS',
            };
        case 'STATUS_VERIFIED':
            return {
                title: 'Doorstep QR Verified',
                description: 'Security QR token verified at customer doorstep.',
                stageCategory: 'FIELD_OPS',
            };
        case 'STATUS_IN_PROGRESS':
            return {
                title: 'Collection & Sorting Started',
                description: 'Scrap inspection and grade sorting underway.',
                stageCategory: 'FIELD_OPS',
            };
        case 'STATUS_MEASURED':
            return {
                title: 'Digital Weighing Completed',
                description: 'Scrap materials weighed with tare and deductions calculated.',
                stageCategory: 'FIELD_OPS',
            };
        case 'STATUS_SUMMARY_READY':
            return {
                title: 'Pickup Summary Generated',
                description: 'Itemized weight breakdown and settlement amount calculated.',
                stageCategory: 'FIELD_OPS',
            };
        case 'STATUS_CUSTOMER_CONFIRMED':
            return {
                title: 'Customer Approved Summary',
                description: 'Customer confirmed weights, rates, and final payment amount.',
                stageCategory: 'APPROVAL',
            };
        case 'STATUS_PAYMENT_PENDING':
            return {
                title: 'Payment Processing',
                description: 'Settlement payout initiated.',
                stageCategory: 'FINANCIAL',
            };
        case 'STATUS_SETTLED':
            return {
                title: 'Payment Settled',
                description: event.payload?.receiptNumber
                    ? `Paid via ${event.payload.type || 'standard settlement'} (Receipt: ${event.payload.receiptNumber}).`
                    : 'Payment settled successfully.',
                stageCategory: 'FINANCIAL',
            };
        case 'STATUS_OTP_VERIFIED':
            return {
                title: 'Closing Confirmation Code Verified',
                description: 'Customer verified collection completion OTP/code.',
                stageCategory: 'CLOSING',
            };
        case 'STATUS_INVOICED':
            return {
                title: 'Invoice & Voucher Issued',
                description: 'Official digital receipt and settlement voucher generated.',
                stageCategory: 'CLOSING',
            };
        case 'STATUS_COMPLETED':
            return {
                title: 'Pickup Successfully Completed',
                description: 'Pickup lifecycle finalized and closed.',
                stageCategory: 'CLOSING',
            };
        case 'STATUS_CANCELLED':
            return {
                title: 'Pickup Cancelled',
                description: reason ? `Cancelled. Reason: ${reason}` : 'Pickup was cancelled.',
                stageCategory: 'TERMINAL',
            };
        case 'STATUS_FAILED':
            return {
                title: 'Collection Failed',
                description: reason ? `Failed. Reason: ${reason}` : 'Doorstep collection could not be completed.',
                stageCategory: 'TERMINAL',
            };
        default:
            return {
                title: event.eventType.replace(/^STATUS_/, '').replace(/_/g, ' '),
                description: reason || `Operational transition to ${event.toStatus || 'next stage'}.`,
                stageCategory: 'GENERAL',
            };
    }
}
let AdminPickupActivityController = class AdminPickupActivityController {
    pickups;
    events;
    settlements;
    constructor(pickups, events, settlements) {
        this.pickups = pickups;
        this.events = events;
        this.settlements = settlements;
    }
    async findPickup(id) {
        const pickup = await (isValidObjectId(id)
            ? this.pickups.findById(id)
            : this.pickups.findOne({ pickupCode: id }))
            .select('_id pickupCode status customerId addressSnapshot timeSlotSnapshot estimatedWeightSnapshot assignment closure items totals timestamps createdAt updatedAt stopSequence')
            .lean();
        if (!pickup)
            throw new NotFoundException('Pickup not found');
        return pickup;
    }
    async getOperationalExceptions(date, type, employeeId, q, page, limit) {
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            throw new BadRequestException('Date must be in YYYY-MM-DD format.');
        }
        const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
        const pageSize = Math.min(100, Math.max(1, parseInt(limit || '20', 10) || 20));
        const now = new Date();
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(now);
        const currentTimeStr = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Kolkata',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }).format(now);
        const filter = {};
        if (date) {
            if (type === 'OVERDUE') {
                filter.scheduledDate = { $lt: today };
            }
            else {
                filter.scheduledDate = date;
            }
        }
        else if (type === 'OVERDUE') {
            filter.scheduledDate = { $lt: today };
        }
        if (employeeId) {
            filter['assignment.employeeProfileId'] = employeeId;
        }
        const candidatePickups = await this.pickups
            .find(filter)
            .select('_id pickupCode status scheduledDate timeSlotSnapshot addressSnapshot assignment items totals closure timestamps createdAt updatedAt')
            .sort({ scheduledDate: 1, 'timeSlotSnapshot.startTime': 1, createdAt: -1 })
            .limit(600)
            .lean();
        const exceptionItems = [];
        let overdueCount = 0;
        let unassignedCount = 0;
        let missedScheduleCount = 0;
        let stalledCount = 0;
        let paymentPendingCount = 0;
        let failedCount = 0;
        let cancelledCount = 0;
        for (const p of candidatePickups) {
            const pStatus = p.status;
            const pScheduledDate = p.scheduledDate;
            const isTerminal = [PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED].includes(pStatus);
            const lastActiveDate = p.updatedAt ? new Date(p.updatedAt) : p.createdAt ? new Date(p.createdAt) : now;
            const minutesSinceLastActivity = Math.max(0, Math.round((now.getTime() - lastActiveDate.getTime()) / 60000));
            const types = [];
            let severity = 'INFO';
            let reason = '';
            const isOverdue = pScheduledDate < today && !isTerminal;
            if (isOverdue) {
                types.push('OVERDUE');
                overdueCount++;
            }
            const isUnassigned = [PickupStatus.REQUESTED, PickupStatus.SCHEDULED].includes(pStatus) && !p.assignment?.employeeProfileId;
            if (isUnassigned) {
                types.push('UNASSIGNED');
                unassignedCount++;
            }
            const slotEndTime = p.timeSlotSnapshot?.endTime;
            const isPastSlot = pScheduledDate < today ||
                (pScheduledDate === today && slotEndTime && slotEndTime <= currentTimeStr);
            const isMissedSchedule = isPastSlot && [PickupStatus.REQUESTED, PickupStatus.SCHEDULED, PickupStatus.ASSIGNED].includes(pStatus);
            if (isMissedSchedule) {
                types.push('MISSED_SCHEDULE');
                missedScheduleCount++;
            }
            const inProgressStatuses = [
                PickupStatus.ON_THE_WAY,
                PickupStatus.ARRIVED,
                PickupStatus.VERIFIED,
                PickupStatus.IN_PROGRESS,
                PickupStatus.MEASURED,
                PickupStatus.SUMMARY_READY,
                PickupStatus.SETTLED,
            ];
            const isStalled = inProgressStatuses.includes(pStatus) && minutesSinceLastActivity > 120;
            if (isStalled) {
                types.push('STALLED');
                stalledCount++;
            }
            const isPaymentPending = pStatus === PickupStatus.PAYMENT_PENDING ||
                (pStatus === PickupStatus.CUSTOMER_CONFIRMED && !p.timestamps?.settledAt);
            if (isPaymentPending) {
                types.push('PAYMENT_PENDING');
                paymentPendingCount++;
            }
            const isFailed = pStatus === PickupStatus.FAILED;
            if (isFailed) {
                types.push('FAILED');
                failedCount++;
            }
            const isCancelled = pStatus === PickupStatus.CANCELLED;
            if (isCancelled) {
                types.push('CANCELLED');
                cancelledCount++;
            }
            if (types.length === 0)
                continue;
            let primaryException = types[0];
            if (types.includes('OVERDUE')) {
                primaryException = 'OVERDUE';
                severity = 'CRITICAL';
                reason = `Scheduled for ${pScheduledDate}, but pickup is still open in stage ${pStatus}.`;
            }
            else if (types.includes('MISSED_SCHEDULE')) {
                primaryException = 'MISSED_SCHEDULE';
                severity = 'CRITICAL';
                reason = `Scheduled slot (${p.timeSlotSnapshot?.displayLabel || pScheduledDate}) has passed, but collection has not started.`;
            }
            else if (types.includes('FAILED')) {
                primaryException = 'FAILED';
                severity = 'CRITICAL';
                reason = p.closure?.reason ? `Collection failed: ${p.closure.reason}` : 'Doorstep collection failed.';
            }
            else if (types.includes('STALLED')) {
                primaryException = 'STALLED';
                severity = 'WARNING';
                reason = `Stalled for ${minutesSinceLastActivity} mins in stage ${pStatus} without progress update.`;
            }
            else if (types.includes('PAYMENT_PENDING')) {
                primaryException = 'PAYMENT_PENDING';
                severity = 'WARNING';
                reason = 'Customer confirmed scrap weight; payment settlement pending.';
            }
            else if (types.includes('UNASSIGNED')) {
                primaryException = 'UNASSIGNED';
                severity = 'WARNING';
                reason = `Awaiting employee assignment for slot ${p.timeSlotSnapshot?.displayLabel || pScheduledDate}.`;
            }
            else if (types.includes('CANCELLED')) {
                primaryException = 'CANCELLED';
                severity = 'INFO';
                reason = p.closure?.reason ? `Cancelled: ${p.closure.reason}` : 'Pickup cancelled.';
            }
            exceptionItems.push({
                id: String(p._id),
                pickupCode: p.pickupCode,
                status: p.status,
                customerName: p.customerName || p.addressSnapshot?.name || 'Customer',
                customerPhone: p.customerPhone || p.addressSnapshot?.phone || '—',
                address: [p.addressSnapshot?.houseNumber, p.addressSnapshot?.line1, p.addressSnapshot?.line2, p.addressSnapshot?.city]
                    .filter(Boolean)
                    .join(', ') || 'Address unavailable',
                city: p.addressSnapshot?.city || 'Vijayawada',
                scheduledDate: p.scheduledDate,
                preferredSlot: p.timeSlotSnapshot?.displayLabel || 'Standard Window',
                timeSlotId: p.timeSlotId ? String(p.timeSlotId) : undefined,
                assignedEmployee: p.assignment?.employeeProfileId
                    ? {
                        id: String(p.assignment.employeeProfileId),
                        name: p.assignment.employeeName || 'Assigned Driver',
                        code: p.assignment.employeeCode || '',
                        vehicleNumber: p.assignment.vehicleNumber,
                        vehicleType: p.assignment.vehicleType,
                    }
                    : null,
                primaryException,
                exceptionTypes: types,
                severity,
                reason,
                lastActivityAt: lastActiveDate.toISOString(),
                minutesSinceLastActivity,
                netWeightKg: p.totals?.netWeightGrams ? p.totals.netWeightGrams / 1000 : undefined,
                totalAmount: p.totals?.totalAmount,
            });
        }
        let filtered = exceptionItems;
        if (type && type !== 'ALL') {
            filtered = filtered.filter((item) => item.exceptionTypes.includes(type));
        }
        if (q?.trim()) {
            const searchLower = q.trim().toLowerCase();
            filtered = filtered.filter((item) => item.pickupCode.toLowerCase().includes(searchLower) ||
                item.customerName.toLowerCase().includes(searchLower) ||
                item.customerPhone.includes(searchLower) ||
                (item.assignedEmployee?.name && item.assignedEmployee.name.toLowerCase().includes(searchLower)) ||
                item.address.toLowerCase().includes(searchLower));
        }
        const total = filtered.length;
        const startIndex = (pageNum - 1) * pageSize;
        const paginatedItems = filtered.slice(startIndex, startIndex + pageSize);
        return {
            counts: {
                totalExceptions: exceptionItems.length,
                overdue: overdueCount,
                unassigned: unassignedCount,
                missedSchedule: missedScheduleCount,
                stalled: stalledCount,
                paymentPending: paymentPendingCount,
                failed: failedCount,
                cancelled: cancelledCount,
            },
            items: paginatedItems,
            pagination: {
                page: pageNum,
                limit: pageSize,
                total,
                totalPages: Math.ceil(total / pageSize) || 1,
            },
        };
    }
    async getOperationalHistory(date, employeeId, status, page, limit) {
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            throw new BadRequestException('Date must be in YYYY-MM-DD format.');
        }
        const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
        const pageSize = Math.min(100, Math.max(1, parseInt(limit || '20', 10) || 20));
        const eventFilter = {};
        if (status) {
            eventFilter.toStatus = status;
        }
        if (date) {
            const startOfDay = new Date(`${date}T00:00:00.000Z`);
            const endOfDay = new Date(`${date}T23:59:59.999Z`);
            eventFilter.occurredAt = { $gte: startOfDay, $lte: endOfDay };
        }
        if (employeeId) {
            eventFilter.$or = [
                { 'payload.employeeProfileId': employeeId },
                { 'actor.userId': employeeId },
            ];
        }
        const total = await this.events.countDocuments(eventFilter);
        const rows = await this.events
            .find(eventFilter)
            .select('pickupId eventType fromStatus toStatus occurredAt actor payload')
            .sort({ occurredAt: -1, _id: -1 })
            .skip((pageNum - 1) * pageSize)
            .limit(pageSize)
            .lean();
        const items = rows.map((r) => {
            const display = getEventDisplayInfo(r);
            return {
                id: String(r._id),
                pickupId: r.pickupId,
                eventType: r.eventType,
                fromStatus: r.fromStatus,
                toStatus: r.toStatus,
                occurredAt: r.occurredAt || r.createdAt,
                actor: {
                    role: r.actor?.role || 'SYSTEM',
                    name: r.actor?.name || null,
                    userId: r.actor?.userId || null,
                },
                payload: r.payload || {},
                displayTitle: display.title,
                displayDescription: display.description,
                stageCategory: display.stageCategory,
            };
        });
        return {
            items,
            pagination: {
                page: pageNum,
                limit: pageSize,
                total,
                totalPages: Math.ceil(total / pageSize) || 1,
            },
        };
    }
    async activity(id) {
        const pickup = await this.findPickup(id);
        const pickupIdStr = String(pickup._id);
        const rawEvents = await this.events
            .find({ pickupId: pickupIdStr })
            .select('eventType fromStatus toStatus occurredAt actor payload')
            .sort({ occurredAt: 1, _id: 1 })
            .limit(500)
            .lean();
        const eventsList = [...rawEvents];
        const hasInitial = eventsList.some((e) => e.eventType === 'STATUS_REQUESTED' || e.eventType === 'PICKUP_CREATED');
        if (!hasInitial && pickup.createdAt) {
            eventsList.unshift({
                _id: `synth-created-${pickupIdStr}`,
                pickupId: pickupIdStr,
                eventType: 'STATUS_REQUESTED',
                fromStatus: null,
                toStatus: PickupStatus.REQUESTED,
                occurredAt: pickup.createdAt,
                actor: {
                    role: 'CUSTOMER',
                    name: pickup.customerName || pickup.addressSnapshot?.name || 'Customer',
                    userId: pickup.customerId ? String(pickup.customerId) : null,
                },
                payload: {
                    scheduledDate: pickup.scheduledDate,
                    preferredSlot: pickup.timeSlotSnapshot?.displayLabel,
                },
            });
        }
        const formattedEvents = eventsList.map((e) => {
            const display = getEventDisplayInfo(e);
            return {
                _id: String(e._id),
                eventType: e.eventType,
                fromStatus: e.fromStatus,
                toStatus: e.toStatus,
                occurredAt: e.occurredAt || e.createdAt,
                actor: {
                    role: e.actor?.role || 'SYSTEM',
                    name: e.actor?.name || null,
                    userId: e.actor?.userId || null,
                },
                payload: e.payload || {},
                displayTitle: display.title,
                displayDescription: display.description,
                stageCategory: display.stageCategory,
            };
        });
        const settlement = await this.settlements
            .findOne({ pickupId: pickupIdStr })
            .select('type amount status settledAt receiptNumber')
            .lean();
        const items = (pickup.items || []).map((item) => ({
            categoryId: item.categoryId,
            productName: item.productName || item.categoryId || 'Scrap Material',
            grossWeightGrams: item.grossWeightGrams,
            wastageGrams: item.wastageGrams,
            netWeightGrams: item.netWeightGrams,
            ratePerKgSnapshot: item.ratePerKgSnapshot,
            amount: item.amount,
        }));
        const now = new Date();
        const lastActiveAt = formattedEvents.length > 0
            ? new Date(formattedEvents[formattedEvents.length - 1].occurredAt)
            : pickup.updatedAt
                ? new Date(pickup.updatedAt)
                : now;
        const minutesSinceLastActivity = Math.max(0, Math.round((now.getTime() - lastActiveAt.getTime()) / 60000));
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(now);
        const exceptions = [];
        const isTerminal = [PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED].includes(pickup.status);
        if (pickup.scheduledDate < today && !isTerminal)
            exceptions.push('OVERDUE');
        if ([PickupStatus.REQUESTED, PickupStatus.SCHEDULED].includes(pickup.status) &&
            !pickup.assignment?.employeeProfileId) {
            exceptions.push('UNASSIGNED');
        }
        if (pickup.status === PickupStatus.FAILED)
            exceptions.push('FAILED');
        if (pickup.status === PickupStatus.CANCELLED)
            exceptions.push('CANCELLED');
        if (pickup.status === PickupStatus.PAYMENT_PENDING ||
            (pickup.status === PickupStatus.CUSTOMER_CONFIRMED && !settlement?.settledAt)) {
            exceptions.push('PAYMENT_PENDING');
        }
        return {
            pickup: {
                id: pickupIdStr,
                pickupCode: pickup.pickupCode,
                status: pickup.status,
                scheduledDate: pickup.scheduledDate,
                preferredSlot: pickup.timeSlotSnapshot?.displayLabel || 'Standard Window',
                timeSlotId: pickup.timeSlotId ? String(pickup.timeSlotId) : undefined,
                customerName: pickup.customerName || pickup.addressSnapshot?.name || 'Customer',
                customerPhone: pickup.customerPhone || pickup.addressSnapshot?.phone || '—',
                address: [
                    pickup.addressSnapshot?.houseNumber,
                    pickup.addressSnapshot?.line1,
                    pickup.addressSnapshot?.line2,
                    pickup.addressSnapshot?.city,
                ]
                    .filter(Boolean)
                    .join(', ') || 'Address unavailable',
                pincode: pickup.addressSnapshot?.pincode,
                assignment: pickup.assignment
                    ? {
                        employeeProfileId: pickup.assignment.employeeProfileId,
                        employeeName: pickup.assignment.employeeName,
                        employeeCode: pickup.assignment.employeeCode,
                        vehicleType: pickup.assignment.vehicleType,
                        vehicleNumber: pickup.assignment.vehicleNumber,
                        assignedAt: pickup.assignment.assignedAt,
                    }
                    : null,
                stopSequence: pickup.stopSequence ?? null,
                closure: pickup.closure ?? null,
                timestamps: pickup.timestamps ?? null,
                createdAt: pickup.createdAt,
                updatedAt: pickup.updatedAt,
                minutesSinceLastActivity,
                exceptions,
            },
            events: formattedEvents,
            items,
            totals: {
                grossWeightGrams: pickup.totals?.grossWeightGrams,
                wastageGrams: pickup.totals?.wastageGrams,
                netWeightGrams: pickup.totals?.netWeightGrams,
                totalAmount: pickup.totals?.totalAmount,
            },
            settlement: settlement || null,
        };
    }
    async assignmentHistory(id) {
        const pickup = await this.findPickup(id);
        const rows = await this.events
            .find({
            pickupId: String(pickup._id),
            $or: [
                { toStatus: PickupStatus.ASSIGNED },
                { 'payload.action': 'UNASSIGNED' },
                { 'payload.action': 'REASSIGNED' },
            ],
        })
            .select('eventType fromStatus toStatus occurredAt actor.role payload.employeeName payload.employeeCode payload.previousEmployeeProfileId payload.action payload.reason payload.previousEmployeeName')
            .sort({ occurredAt: -1, _id: -1 })
            .limit(200)
            .lean();
        return { items: rows, limit: 200 };
    }
    async payment(id) {
        const pickup = await this.findPickup(id);
        const settlement = await this.settlements
            .findOne({ pickupId: String(pickup._id) })
            .select('type amount status settledAt receiptNumber')
            .lean();
        return { settlement: settlement || null };
    }
};
__decorate([
    Get('exceptions'),
    StaffAccess({ read: [StaffRole.DISPATCHER] }),
    __param(0, Query('date')),
    __param(1, Query('type')),
    __param(2, Query('employeeId')),
    __param(3, Query('q')),
    __param(4, Query('page')),
    __param(5, Query('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String, String, String]),
    __metadata("design:returntype", Promise)
], AdminPickupActivityController.prototype, "getOperationalExceptions", null);
__decorate([
    Get('history'),
    StaffAccess({ read: [StaffRole.DISPATCHER] }),
    __param(0, Query('date')),
    __param(1, Query('employeeId')),
    __param(2, Query('status')),
    __param(3, Query('page')),
    __param(4, Query('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String, String]),
    __metadata("design:returntype", Promise)
], AdminPickupActivityController.prototype, "getOperationalHistory", null);
__decorate([
    Get(':id/activity'),
    StaffAccess({ read: [StaffRole.DISPATCHER] }),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminPickupActivityController.prototype, "activity", null);
__decorate([
    Get(':id/assignment-history'),
    StaffAccess({ read: [StaffRole.DISPATCHER] }),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminPickupActivityController.prototype, "assignmentHistory", null);
__decorate([
    Get(':id/payment'),
    StaffAccess({ read: [StaffRole.ACCOUNTANT] }),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminPickupActivityController.prototype, "payment", null);
AdminPickupActivityController = __decorate([
    Controller(['admin/pickups', 'api/v1/admin/pickups']),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    __param(0, InjectModel(Pickup.name)),
    __param(1, InjectModel(PickupEvent.name)),
    __param(2, InjectModel(Settlement.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model])
], AdminPickupActivityController);
export { AdminPickupActivityController };
//# sourceMappingURL=admin-pickup-activity.controller.js.map