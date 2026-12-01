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
import { Controller, Get, Post, Body, Param, Query, UseGuards, BadRequestException, NotFoundException, } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { OutboxService } from './outbox.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { LocationUpdateDto } from './dto/location-update.dto.js';
import { OutboxStatus } from '../../common/outbox/outbox-event.schema.js';
import { Pickup } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { EmployeeProfile } from '../employees/schemas/employee-profile.schema.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
let OutboxController = class OutboxController {
    outboxService;
    realtimeGateway;
    pickupModel;
    employeeProfileModel;
    constructor(outboxService, realtimeGateway, pickupModel, employeeProfileModel) {
        this.outboxService = outboxService;
        this.realtimeGateway = realtimeGateway;
        this.pickupModel = pickupModel;
        this.employeeProfileModel = employeeProfileModel;
    }
    async reportEmployeeLocation(user, pickupId, dto) {
        const employee = await this.employeeProfileModel.findOne({ userId: user.userId });
        if (!employee) {
            throw new NotFoundException('Employee profile not found');
        }
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        if (!pickup.assignment?.employeeProfileId || String(pickup.assignment.employeeProfileId) !== String(employee._id)) {
            throw new NotFoundException('Pickup not found');
        }
        if (pickup.status !== PickupStatus.ON_THE_WAY) {
            throw new BadRequestException(`Location can only be streamed while pickup is ON_THE_WAY. Current status is ${pickup.status}.`);
        }
        const locationPayload = {
            pickupId,
            employeeId: employee._id.toString(),
            employeeName: employee.fullName,
            coordinates: [dto.longitude, dto.latitude],
            speed: dto.speed || null,
            heading: dto.heading || null,
            updatedAt: new Date(),
        };
        await this.realtimeGateway.emitEmployeeLocation(pickupId, locationPayload);
        return { success: true, message: 'Location broadcasted successfully' };
    }
    async listOutboxEvents(status) {
        return this.outboxService.listEvents(status);
    }
    async triggerProcessing() {
        return this.outboxService.processPendingEvents();
    }
};
__decorate([
    Roles(UserRole.EMPLOYEE),
    Post('employee/pickups/:id/location'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, LocationUpdateDto]),
    __metadata("design:returntype", Promise)
], OutboxController.prototype, "reportEmployeeLocation", null);
__decorate([
    Roles(UserRole.ADMIN),
    Get('admin/outbox'),
    __param(0, Query('status')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], OutboxController.prototype, "listOutboxEvents", null);
__decorate([
    Roles(UserRole.ADMIN),
    Post('admin/outbox/process'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], OutboxController.prototype, "triggerProcessing", null);
OutboxController = __decorate([
    Controller('api/v1'),
    UseGuards(JwtAuthGuard, RolesGuard),
    __param(2, InjectModel(Pickup.name)),
    __param(3, InjectModel(EmployeeProfile.name)),
    __metadata("design:paramtypes", [OutboxService,
        RealtimeGateway,
        Model,
        Model])
], OutboxController);
export { OutboxController };
//# sourceMappingURL=outbox.controller.js.map