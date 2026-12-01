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
var BulkAutoAssignService_1;
import { Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Pickup } from '../../pickups/schemas/pickup.schema.js';
import { PickupEvent } from '../../pickups/schemas/pickup-event.schema.js';
import { PickupStatus } from '../../pickups/schemas/pickup-status.enum.js';
import { EmployeeProfile, EmployeeStatus } from '../../employees/schemas/employee-profile.schema.js';
import { EmployeeDocument, DocumentStatus } from '../../employees/schemas/employee-document.schema.js';
import { AppSettingsService } from './app-settings.service.js';
import { RealtimeGateway } from '../../realtime/realtime.gateway.js';
const automaticAssignmentTransactionReady = () => false;
let BulkAutoAssignService = BulkAutoAssignService_1 = class BulkAutoAssignService {
    pickupModel;
    eventModel;
    employeeProfileModel;
    employeeDocModel;
    appSettingsService;
    realtimeGateway;
    logger = new Logger(BulkAutoAssignService_1.name);
    constructor(pickupModel, eventModel, employeeProfileModel, employeeDocModel, appSettingsService, realtimeGateway) {
        this.pickupModel = pickupModel;
        this.eventModel = eventModel;
        this.employeeProfileModel = employeeProfileModel;
        this.employeeDocModel = employeeDocModel;
        this.appSettingsService = appSettingsService;
        this.realtimeGateway = realtimeGateway;
    }
    async tryAutoAssign(pickup) {
        if (!automaticAssignmentTransactionReady())
            throw new ServiceUnavailableException('Automatic assignment is unavailable until transactional safety is implemented.');
        const rules = await this.appSettingsService.getOrderRules();
        const maxPickupsPerSlot = rules.maxPickupsPerEmployeeSlot;
        const approvedEmployees = await this.employeeProfileModel.find({
            status: EmployeeStatus.APPROVED,
        });
        if (!approvedEmployees.length) {
            return this.handleNoCandidates(pickup, 'No approved employees found in system');
        }
        const qualifiedCandidates = [];
        for (const emp of approvedEmployees) {
            const hasExpiredDocs = await this.employeeDocModel.exists({
                employeeProfileId: emp._id.toString(),
                status: { $ne: DocumentStatus.VERIFIED },
            });
            if (hasExpiredDocs) {
                continue;
            }
            const assignedCountInSlot = await this.pickupModel.countDocuments({
                'assignment.employeeProfileId': emp._id.toString(),
                scheduledDate: pickup.scheduledDate,
                timeSlotId: pickup.timeSlotId,
                status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] },
            });
            if (assignedCountInSlot >= maxPickupsPerSlot) {
                continue;
            }
            qualifiedCandidates.push(emp);
        }
        if (!qualifiedCandidates.length) {
            return this.handleNoCandidates(pickup, 'All qualified employees are at capacity for this slot');
        }
        const employeeWorkload = await Promise.all(qualifiedCandidates.map(async (emp) => {
            const todayCount = await this.pickupModel.countDocuments({
                'assignment.employeeProfileId': emp._id.toString(),
                scheduledDate: pickup.scheduledDate,
                status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] },
            });
            return { emp, todayCount };
        }));
        employeeWorkload.sort((a, b) => a.todayCount - b.todayCount);
        const chosenEmployee = employeeWorkload[0].emp;
        pickup.assignment = {
            employeeProfileId: chosenEmployee._id.toString(),
            employeeCode: chosenEmployee.employeeCode,
            employeeName: chosenEmployee.fullName,
            vehicleType: chosenEmployee.vehicleType || 'VAN',
            vehicleNumber: chosenEmployee.vehicleNumber || 'AP 16 TE 4092',
            assignedAt: new Date(),
            assignedBy: 'SYSTEM_AUTO_ASSIGN',
            method: 'AUTO',
        };
        pickup.status = PickupStatus.ASSIGNED;
        pickup.timestamps.assignedAt = new Date();
        pickup.unassigned = false;
        await pickup.save();
        await this.eventModel.create({
            pickupId: pickup._id.toString(),
            eventType: 'auto_assigned',
            fromStatus: PickupStatus.REQUESTED,
            toStatus: PickupStatus.ASSIGNED,
            actor: {
                userId: null,
                role: 'SYSTEM',
                name: 'Bulk Instant Auto-Assigner',
            },
            payload: {
                employeeProfileId: chosenEmployee._id.toString(),
                employeeCode: chosenEmployee.employeeCode,
                employeeName: chosenEmployee.fullName,
                method: 'AUTO',
            },
        });
        if (this.realtimeGateway) {
            this.realtimeGateway.notifyPickupStatusChanged(pickup._id.toString(), PickupStatus.ASSIGNED, `Assigned to ${chosenEmployee.fullName}`);
        }
        this.logger.log(`[AutoAssign] Successfully auto-assigned BULK pickup ${pickup.pickupCode} to ${chosenEmployee.employeeCode}`);
        return { assigned: true, employee: chosenEmployee };
    }
    async handleNoCandidates(pickup, reason) {
        pickup.unassigned = true;
        await pickup.save();
        await this.eventModel.create({
            pickupId: pickup._id.toString(),
            eventType: 'assignment_failed',
            fromStatus: pickup.status,
            toStatus: pickup.status,
            actor: {
                userId: null,
                role: 'SYSTEM',
                name: 'Bulk Instant Auto-Assigner',
            },
            payload: { reason },
        });
        if (this.realtimeGateway) {
            this.realtimeGateway.notifyUnassignedAlert(pickup.pickupCode, reason);
        }
        this.logger.warn(`[AutoAssign] Bulk pickup ${pickup.pickupCode} unassigned: ${reason}`);
        return { assigned: false };
    }
    async retryUnassignedPickups() {
        const unassigned = await this.pickupModel.find({
            unassigned: true,
            status: PickupStatus.REQUESTED,
        });
        let assignedCount = 0;
        for (const p of unassigned) {
            const res = await this.tryAutoAssign(p);
            if (res.assigned)
                assignedCount++;
        }
        return { retried: unassigned.length, assignedCount };
    }
};
BulkAutoAssignService = BulkAutoAssignService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(Pickup.name)),
    __param(1, InjectModel(PickupEvent.name)),
    __param(2, InjectModel(EmployeeProfile.name)),
    __param(3, InjectModel(EmployeeDocument.name)),
    __param(5, Optional()),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model,
        AppSettingsService,
        RealtimeGateway])
], BulkAutoAssignService);
export { BulkAutoAssignService };
//# sourceMappingURL=bulk-auto-assign.service.js.map