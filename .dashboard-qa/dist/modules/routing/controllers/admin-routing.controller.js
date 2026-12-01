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
import { Controller, Get, Post, Put, Patch, Delete, Body, Param, Query, UseGuards, BadRequestException, } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, ALL_STAFF } from '../../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { DivisionService } from '../services/division.service.js';
import { VehicleService } from '../services/vehicle.service.js';
import { RouteScheduleService } from '../services/route-schedule.service.js';
import { HolidayService } from '../services/holiday.service.js';
import { RouteRunsService } from '../services/route-runs.service.js';
import { AppSettingsService } from '../services/app-settings.service.js';
import { OrderClassificationService } from '../services/order-classification.service.js';
import { AvailabilityService } from '../services/availability.service.js';
import { CatalogService } from '../../catalog/catalog.service.js';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Pickup } from '../../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../../pickups/schemas/pickup-status.enum.js';
let AdminRoutingController = class AdminRoutingController {
    divisionService;
    vehicleService;
    routeScheduleService;
    holidayService;
    routeRunsService;
    appSettingsService;
    classificationService;
    availabilityService;
    catalogService;
    pickupModel;
    constructor(divisionService, vehicleService, routeScheduleService, holidayService, routeRunsService, appSettingsService, classificationService, availabilityService, catalogService, pickupModel) {
        this.divisionService = divisionService;
        this.vehicleService = vehicleService;
        this.routeScheduleService = routeScheduleService;
        this.holidayService = holidayService;
        this.routeRunsService = routeRunsService;
        this.appSettingsService = appSettingsService;
        this.classificationService = classificationService;
        this.availabilityService = availabilityService;
        this.catalogService = catalogService;
        this.pickupModel = pickupModel;
    }
    async employeeAvailability(employeeProfileId, date, excludePickupId) {
        if (!date)
            throw new BadRequestException('Date is required.');
        return this.availabilityService.getEmployeeAvailability(employeeProfileId, date, excludePickupId);
    }
    async getOrderRules() {
        const rules = await this.appSettingsService.getOrderRules();
        const weightRanges = await this.catalogService.listWeightRanges(false);
        const formattedRanges = weightRanges.map((w) => ({
            id: w._id.toString(),
            name: w.name,
            displayLabel: w.displayLabel,
            minGrams: w.minGrams,
            maxGrams: w.maxGrams,
        }));
        const preview = this.classificationService.previewClassification(rules.bulkLimitKg, formattedRanges);
        return {
            rules,
            rangesPreview: preview,
        };
    }
    async updateOrderRules(body) {
        return this.appSettingsService.updateOrderRules(body);
    }
    async getPickupWorkingDays() {
        return { days: await this.appSettingsService.getWorkingDays() };
    }
    async updatePickupWorkingDays(body) {
        return { days: await this.appSettingsService.updateWorkingDays(body?.days) };
    }
    async listDivisions() {
        return this.divisionService.findAll();
    }
    async createDivision(body) {
        if (!body.name || !body.code) {
            throw new BadRequestException('Name and code are required for division');
        }
        return this.divisionService.create(body);
    }
    async updateDivision(id, body) {
        return this.divisionService.update(id, body);
    }
    async deleteDivision(id) {
        return this.divisionService.delete(id);
    }
    async listVehicles() {
        return this.vehicleService.findAll();
    }
    async createVehicle(body) {
        return this.vehicleService.create(body);
    }
    async updateVehicle(id, body) {
        return this.vehicleService.update(id, body);
    }
    async deleteVehicle(id) {
        return this.vehicleService.delete(id);
    }
    async listRouteSchedules() {
        return this.routeScheduleService.findAll();
    }
    async createRouteSchedule(body) {
        return this.routeScheduleService.create(body);
    }
    async updateRouteSchedule(id, body) {
        return this.routeScheduleService.update(id, body);
    }
    async deleteRouteSchedule(id) {
        return this.routeScheduleService.delete(id);
    }
    async listHolidays() {
        return this.holidayService.findAll();
    }
    async previewHoliday(body) {
        if (!body.date) {
            throw new BadRequestException('Date is required for preview');
        }
        return this.holidayService.previewHoliday(body);
    }
    async createHoliday(body, user) {
        if (!body.date || !body.name) {
            throw new BadRequestException('Date and name are required for holiday');
        }
        return this.holidayService.createHoliday(body, user?._id?.toString());
    }
    async deleteHoliday(id) {
        return this.holidayService.delete(id);
    }
    async listRouteRuns(date) {
        const targetDate = date || new Date().toISOString().split('T')[0];
        return this.routeRunsService.findRunsByDate(targetDate);
    }
    async generateRuns() {
        return this.routeRunsService.generateRunsForNext14Days();
    }
    async finalizeRuns(date) {
        const targetDate = date || new Date().toISOString().split('T')[0];
        return this.routeRunsService.finalizeRunsForDate(targetDate);
    }
    async patchRouteRun(id, body) {
        return this.routeRunsService.patchRun(id, body);
    }
    async getDailyDispatchSummary(date) {
        const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        return this.availabilityService.getDailyDispatchSummary(targetDate);
    }
    async getEmployeeWorkloads(date) {
        const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        return this.availabilityService.getEmployeeWorkloads(targetDate);
    }
    async getDailyPickups(date, status, timeSlotId, employeeId, q, includeOverdue) {
        const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        return this.availabilityService.getDailyPickups({
            date: targetDate,
            status,
            timeSlotId,
            employeeId,
            q: q?.trim(),
            includeOverdue: includeOverdue === 'true',
        });
    }
    async getEmployeeDailyRoute(employeeId, date) {
        if (!employeeId)
            throw new BadRequestException('Employee ID is required.');
        const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        return this.routeRunsService.getEmployeeDailyRoute(employeeId, targetDate);
    }
    async updateEmployeeRouteSequence(body, admin) {
        if (!body?.employeeId || !body?.date || !Array.isArray(body?.pickupIds)) {
            throw new BadRequestException('employeeId, date and pickupIds are required.');
        }
        return this.routeRunsService.updateEmployeeRouteSequence(body.employeeId, body.date, body.pickupIds, admin?.userId, body.reason);
    }
    async getFleetSummary(date) {
        const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        return this.routeRunsService.getFleetSummary(targetDate);
    }
    async getUnassignedQueue(date) {
        const filter = {
            status: { $in: [PickupStatus.REQUESTED, PickupStatus.SCHEDULED] },
            $or: [
                { unassigned: true },
                { needsAdminReview: true },
                { 'assignment.employeeProfileId': { $exists: false } },
                { 'assignment.employeeProfileId': null },
            ],
        };
        if (date) {
            filter.scheduledDate = date;
        }
        return this.pickupModel
            .find(filter)
            .populate('categories')
            .sort({ scheduledDate: 1, createdAt: -1 });
    }
    async getAssignedQueue(date) {
        const filter = {
            status: PickupStatus.ASSIGNED,
            'assignment.employeeProfileId': { $exists: true, $ne: null },
        };
        if (date) {
            filter.scheduledDate = date;
        }
        return this.pickupModel
            .find(filter)
            .populate('categories')
            .sort({ scheduledDate: 1, createdAt: -1 });
    }
};
__decorate([
    Get('employees/:id/availability'),
    __param(0, Param('id')),
    __param(1, Query('date')),
    __param(2, Query('excludePickupId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "employeeAvailability", null);
__decorate([
    Get('order-rules'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "getOrderRules", null);
__decorate([
    Put('order-rules'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "updateOrderRules", null);
__decorate([
    Get('scheduling/working-days'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "getPickupWorkingDays", null);
__decorate([
    Put('scheduling/working-days'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "updatePickupWorkingDays", null);
__decorate([
    Get('divisions'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "listDivisions", null);
__decorate([
    Post('divisions'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "createDivision", null);
__decorate([
    Put('divisions/:id'),
    __param(0, Param('id')),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "updateDivision", null);
__decorate([
    Delete('divisions/:id'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "deleteDivision", null);
__decorate([
    Get('vehicles'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "listVehicles", null);
__decorate([
    Post('vehicles'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "createVehicle", null);
__decorate([
    Put('vehicles/:id'),
    __param(0, Param('id')),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "updateVehicle", null);
__decorate([
    Delete('vehicles/:id'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "deleteVehicle", null);
__decorate([
    Get('route-schedules'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "listRouteSchedules", null);
__decorate([
    Post('route-schedules'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "createRouteSchedule", null);
__decorate([
    Put('route-schedules/:id'),
    __param(0, Param('id')),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "updateRouteSchedule", null);
__decorate([
    Delete('route-schedules/:id'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "deleteRouteSchedule", null);
__decorate([
    Get('holidays'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "listHolidays", null);
__decorate([
    Post('holidays/preview'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "previewHoliday", null);
__decorate([
    Post('holidays'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "createHoliday", null);
__decorate([
    Delete('holidays/:id'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "deleteHoliday", null);
__decorate([
    Get('route-runs'),
    __param(0, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "listRouteRuns", null);
__decorate([
    Post('route-runs/generate'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "generateRuns", null);
__decorate([
    Post('route-runs/finalize'),
    __param(0, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "finalizeRuns", null);
__decorate([
    Patch('route-runs/:id'),
    __param(0, Param('id')),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "patchRouteRun", null);
__decorate([
    Get('dispatch/daily-summary'),
    __param(0, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "getDailyDispatchSummary", null);
__decorate([
    Get('dispatch/workload'),
    __param(0, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "getEmployeeWorkloads", null);
__decorate([
    Get('dispatch/daily-pickups'),
    __param(0, Query('date')),
    __param(1, Query('status')),
    __param(2, Query('timeSlotId')),
    __param(3, Query('employeeId')),
    __param(4, Query('q')),
    __param(5, Query('includeOverdue')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String, String, String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "getDailyPickups", null);
__decorate([
    Get('dispatch/employee-route'),
    __param(0, Query('employeeId')),
    __param(1, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "getEmployeeDailyRoute", null);
__decorate([
    Post('dispatch/employee-route/sequence'),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "updateEmployeeRouteSequence", null);
__decorate([
    Get('dispatch/fleet'),
    __param(0, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "getFleetSummary", null);
__decorate([
    Get('pickups/unassigned'),
    __param(0, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "getUnassignedQueue", null);
__decorate([
    Get('pickups/assigned'),
    __param(0, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminRoutingController.prototype, "getAssignedQueue", null);
AdminRoutingController = __decorate([
    Controller(['admin', 'api/v1/admin']),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ read: ALL_STAFF, write: [StaffRole.DISPATCHER] }),
    __param(9, InjectModel(Pickup.name)),
    __metadata("design:paramtypes", [DivisionService,
        VehicleService,
        RouteScheduleService,
        HolidayService,
        RouteRunsService,
        AppSettingsService,
        OrderClassificationService,
        AvailabilityService,
        CatalogService,
        Model])
], AdminRoutingController);
export { AdminRoutingController };
//# sourceMappingURL=admin-routing.controller.js.map