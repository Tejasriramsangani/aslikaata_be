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
import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards, } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, ALL_STAFF } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { OperationsService } from './operations.service.js';
let OperationsController = class OperationsController {
    operationsService;
    constructor(operationsService) {
        this.operationsService = operationsService;
    }
    async getFuelLogs() {
        return this.operationsService.getFuelLogs();
    }
    async createFuelLog(body) {
        return this.operationsService.createFuelLog(body);
    }
    async getMaintenanceLogs() {
        return this.operationsService.getMaintenanceLogs();
    }
    async createMaintenanceLog(body) {
        return this.operationsService.createMaintenanceLog(body);
    }
    async getIncidentalLogs() {
        return this.operationsService.getIncidentalLogs();
    }
    async createIncidentalLog(body) {
        return this.operationsService.createIncidentalLog(body);
    }
    async getInwardPickups(location, user) {
        return this.operationsService.getInwardPickups(await this.operationsService.inventoryScope(user, location || 'all'));
    }
    async getInwardVouchers(channel, location, user) {
        return this.operationsService.getInwardVouchers(channel, await this.operationsService.inventoryScope(user, location || 'all'));
    }
    async createInwardVoucher(body, user) {
        await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
        return this.operationsService.createInwardVoucher(body);
    }
    async getYardReconciliations(location, user) {
        return this.operationsService.getYardReconciliations(await this.operationsService.inventoryScope(user, location || 'all'));
    }
    async signOffReconciliation(id, notes, user) {
        return this.operationsService.signOffReconciliation(id, notes, user);
    }
    async getCashFloats(date) {
        return this.operationsService.getCashFloats(date);
    }
    async issueCashFloat(body, user) {
        return this.operationsService.issueCashFloat({
            ...body,
            issuedByAdmin: user?.name || user?.email || 'Operations Admin',
        });
    }
    async settleCashFloat(id, body) {
        return this.operationsService.settleCashFloat(id, body);
    }
    async getYardStock(location, user) {
        return this.operationsService.getYardStock(await this.operationsService.inventoryScope(user, location || 'all'));
    }
    async createOrUpdateYardStock(body, user) {
        await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
        return this.operationsService.createOrUpdateYardStock(body);
    }
    async getOutwardDispatches(location, user) {
        return this.operationsService.getOutwardDispatches(await this.operationsService.inventoryScope(user, location || 'all'));
    }
    async createOutwardDispatch(body, user) {
        await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
        return this.operationsService.createOutwardDispatch({
            ...body,
            authorizedBy: user?.name || user?.email || 'Yard In-charge',
        });
    }
    async getEmployees() {
        return this.operationsService.getEmployees();
    }
    async updateKycStatus(id, status) {
        return this.operationsService.updateKycStatus(id, status);
    }
    async getUnitEconomicsAndPnL(timeWindow) {
        return this.operationsService.getUnitEconomicsAndPnL(timeWindow);
    }
    async getFraudAlerts() {
        return this.operationsService.getFraudAlerts();
    }
    async updateFraudAlertStatus(id, status, notes) {
        return this.operationsService.updateFraudAlertStatus(id, status, notes);
    }
};
__decorate([
    StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('fuel-logs'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getFuelLogs", null);
__decorate([
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Post('fuel-logs'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "createFuelLog", null);
__decorate([
    StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('maintenance-logs'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getMaintenanceLogs", null);
__decorate([
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Post('maintenance-logs'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "createMaintenanceLog", null);
__decorate([
    StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('incidental-logs'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getIncidentalLogs", null);
__decorate([
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Post('incidental-logs'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "createIncidentalLog", null);
__decorate([
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] }),
    Get('inward-pickups'),
    __param(0, Query('divisionId')),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getInwardPickups", null);
__decorate([
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] }),
    Get('inward-vouchers'),
    __param(0, Query('channel')),
    __param(1, Query('divisionId')),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getInwardVouchers", null);
__decorate([
    StaffAccess({ write: [StaffRole.YARD_MANAGER] }),
    Post('inward-vouchers'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "createInwardVoucher", null);
__decorate([
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] }),
    Get('yard-reconciliations'),
    __param(0, Query('divisionId')),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getYardReconciliations", null);
__decorate([
    StaffAccess({ write: [StaffRole.YARD_MANAGER] }),
    Patch('yard-reconciliations/:id/sign-off'),
    __param(0, Param('id')),
    __param(1, Body('notes')),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "signOffReconciliation", null);
__decorate([
    StaffAccess({ read: ALL_STAFF }),
    Get('cash-floats'),
    __param(0, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getCashFloats", null);
__decorate([
    StaffAccess({ write: [StaffRole.ACCOUNTANT] }),
    Post('cash-floats/issue'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "issueCashFloat", null);
__decorate([
    StaffAccess({ write: [StaffRole.ACCOUNTANT] }),
    Patch('cash-floats/:id/settle'),
    __param(0, Param('id')),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "settleCashFloat", null);
__decorate([
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] }),
    Get('yard-stock'),
    __param(0, Query('divisionId')),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getYardStock", null);
__decorate([
    StaffAccess({ write: [StaffRole.YARD_MANAGER] }),
    Post('yard-stock'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "createOrUpdateYardStock", null);
__decorate([
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] }),
    Get('outward-dispatches'),
    __param(0, Query('divisionId')),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getOutwardDispatches", null);
__decorate([
    StaffAccess({ write: [StaffRole.YARD_MANAGER] }),
    Post('outward-dispatches'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "createOutwardDispatch", null);
__decorate([
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('employees'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getEmployees", null);
__decorate([
    Patch('employees/:id/kyc'),
    __param(0, Param('id')),
    __param(1, Body('status')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "updateKycStatus", null);
__decorate([
    StaffAccess({ read: [StaffRole.ACCOUNTANT] }),
    Get('unit-economics-pnl'),
    __param(0, Query('timeWindow')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getUnitEconomicsAndPnL", null);
__decorate([
    StaffAccess({ read: [StaffRole.ACCOUNTANT] }),
    Get('fraud-alerts'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "getFraudAlerts", null);
__decorate([
    StaffAccess({ write: [StaffRole.ACCOUNTANT] }),
    Patch('fraud-alerts/:id'),
    __param(0, Param('id')),
    __param(1, Body('status')),
    __param(2, Body('notes')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String]),
    __metadata("design:returntype", Promise)
], OperationsController.prototype, "updateFraudAlertStatus", null);
OperationsController = __decorate([
    Controller('api/v1/admin/operations'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    __metadata("design:paramtypes", [OperationsService])
], OperationsController);
export { OperationsController };
//# sourceMappingURL=operations.controller.js.map