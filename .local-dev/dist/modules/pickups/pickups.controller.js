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
import { Controller, Optional, Get, Post, Patch, Body, Param, Query, UseGuards, BadRequestException, } from '@nestjs/common';
import { DispatchPermission, ProductionDispatchPermission } from '../../common/security/dispatch-permission.js';
import { PickupsService } from './pickups.service.js';
import { RequestPickupDto, AdminRequestPickupDto, UpdatePreparationDto, AssignPickupDto, CancelPickupDto, FailPickupDto, ReschedulePickupDto, UpdateCategoriesDto, UnassignPickupDto, ReassignPickupDto, } from './dto/pickup.dto.js';
import { VerifyQrDto, RecordItemsDto, ApproveSummaryDto, } from './dto/field-ops.dto.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, ALL_STAFF } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { operationalPickupView } from './admin-pickup-projection.js';
let PickupsController = class PickupsController {
    pickupsService;
    dispatchPermission;
    constructor(pickupsService, dispatchPermission) {
        this.pickupsService = pickupsService;
        this.dispatchPermission = dispatchPermission;
    }
    async requestPickup(user, dto) {
        return this.pickupsService.requestPickup(user.userId, dto);
    }
    async requestPickupForCustomer(admin, dto) {
        if (!dto.customerId)
            throw new BadRequestException('Select a valid customer.');
        return this.pickupsService.requestPickup(dto.customerId, dto, { userId: admin.userId, role: UserRole.ADMIN, name: admin.staffRole ? `Admin pickup request (${admin.staffRole})` : 'Admin pickup request' });
    }
    async updatePreparation(user, pickupId, dto) {
        return this.pickupsService.updatePreparation(pickupId, user.userId, dto);
    }
    async reschedulePickup(user, pickupId, dto) {
        return this.pickupsService.reschedulePickup(pickupId, user.userId, dto);
    }
    async updateCategories(user, pickupId, dto) {
        return this.pickupsService.updateCategories(pickupId, user.userId, dto);
    }
    async listCustomerPickups(user, status) {
        return this.pickupsService.listCustomerPickups(user.userId, status);
    }
    async getQrToken(user, pickupId) {
        return this.pickupsService.generateQrToken(pickupId, user.userId);
    }
    async getSummary(user, pickupId) {
        return this.pickupsService.getSummary(pickupId, user.userId);
    }
    async approveSummary(user, pickupId, dto) {
        return this.pickupsService.approveSummary(pickupId, user.userId, dto);
    }
    async customerCancelPickup(user, pickupId, dto) {
        return this.pickupsService.cancelPickup(pickupId, user.userId, UserRole.CUSTOMER, dto);
    }
    async listEmployeePickups(user, status) {
        return this.pickupsService.listEmployeePickups(user.userId, status);
    }
    async startJourney(user, pickupId) {
        return this.pickupsService.startJourney(pickupId, user.userId);
    }
    async markArrived(user, pickupId) {
        return this.pickupsService.markArrived(pickupId, user.userId);
    }
    async verifyQr(user, pickupId, dto) {
        return this.pickupsService.verifyQrToken(pickupId, user.userId, dto);
    }
    async startPickup(user, pickupId) {
        return this.pickupsService.startPickup(pickupId, user.userId);
    }
    async recordItems(user, pickupId, dto) {
        return this.pickupsService.recordItems(pickupId, user.userId, dto);
    }
    async failPickup(user, pickupId, dto) {
        return this.pickupsService.failPickup(pickupId, user.userId, UserRole.EMPLOYEE, dto);
    }
    async searchAdminPickups(q, status, date, pickupSize, page, limit) {
        if (status && !Object.values(PickupStatus).includes(status))
            throw new BadRequestException('Invalid pickup status');
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
            throw new BadRequestException('Invalid date');
        if (pickupSize && !['SMALL', 'LARGE'].includes(pickupSize))
            throw new BadRequestException('Invalid pickup size');
        const pageNumber = page === undefined ? 1 : Number(page);
        const pageSize = limit === undefined ? 20 : Number(limit);
        if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 10000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || (q?.length ?? 0) > 80)
            throw new BadRequestException('Invalid pagination or search');
        return this.pickupsService.searchAdminPickups({ q: q?.trim(), status, date, pickupSize, page: pageNumber, limit: pageSize });
    }
    async listAdminPickups(status, date, user) {
        const pickups = await this.pickupsService.listAdminPickups(status, date);
        if (user?.staffRole === StaffRole.SUPER_ADMIN || user?.staffRole === StaffRole.ACCOUNTANT)
            return pickups;
        return pickups.map(operationalPickupView);
    }
    async assignPickup(admin, pickupId, dto) {
        return this.pickupsService.assignPickup(pickupId, admin.userId, dto);
    }
    async unassignPickup(pickupId, admin, dto) {
        return this.pickupsService.unassignPickup(pickupId, admin.userId, dto.reason);
    }
    async reassignPickup(pickupId, admin, dto) {
        return this.pickupsService.reassignPickup(pickupId, admin.userId, dto);
    }
    dispatchCapabilities() {
        return (this.dispatchPermission ?? new ProductionDispatchPermission()).capabilities();
    }
    async adminReschedulePickup(admin, pickupId, dto) {
        return this.pickupsService.adminReschedulePickup(pickupId, admin.userId, dto);
    }
    async adminCancelPickup(admin, pickupId, dto) {
        return this.pickupsService.cancelPickup(pickupId, admin.userId, UserRole.ADMIN, dto);
    }
    async getPickupById(user, pickupId) {
        return this.pickupsService.getPickupById(pickupId, user);
    }
};
__decorate([
    Roles(UserRole.CUSTOMER),
    Post('customer/pickups/request'),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, RequestPickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "requestPickup", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Post('admin/pickups/request'),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, AdminRequestPickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "requestPickupForCustomer", null);
__decorate([
    Roles(UserRole.CUSTOMER),
    Patch('customer/pickups/:id/preparation'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, UpdatePreparationDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "updatePreparation", null);
__decorate([
    Roles(UserRole.CUSTOMER),
    Patch('customer/pickups/:id/reschedule'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, ReschedulePickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "reschedulePickup", null);
__decorate([
    Roles(UserRole.CUSTOMER),
    Patch('customer/pickups/:id/categories'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, UpdateCategoriesDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "updateCategories", null);
__decorate([
    Roles(UserRole.CUSTOMER),
    Get('customer/pickups'),
    __param(0, CurrentUser()),
    __param(1, Query('status')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "listCustomerPickups", null);
__decorate([
    Roles(UserRole.CUSTOMER),
    Get('customer/pickups/:id/qr'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "getQrToken", null);
__decorate([
    Roles(UserRole.CUSTOMER),
    Get('customer/pickups/:id/summary'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "getSummary", null);
__decorate([
    Roles(UserRole.CUSTOMER),
    Post('customer/pickups/:id/approve'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, ApproveSummaryDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "approveSummary", null);
__decorate([
    Roles(UserRole.CUSTOMER),
    Post('customer/pickups/:id/cancel'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, CancelPickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "customerCancelPickup", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Get('employee/pickups'),
    __param(0, CurrentUser()),
    __param(1, Query('status')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "listEmployeePickups", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Post('employee/pickups/:id/on-the-way'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "startJourney", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Post('employee/pickups/:id/arrived'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "markArrived", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Post('employee/pickups/:id/verify-qr'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, VerifyQrDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "verifyQr", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Post('employee/pickups/:id/start'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "startPickup", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Post('employee/pickups/:id/items'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, RecordItemsDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "recordItems", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Post('employee/pickups/:id/fail'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, FailPickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "failPickup", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.DISPATCHER] }),
    Get('admin/pickups/search'),
    __param(0, Query('q')),
    __param(1, Query('status')),
    __param(2, Query('date')),
    __param(3, Query('pickupSize')),
    __param(4, Query('page')),
    __param(5, Query('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String, String, String]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "searchAdminPickups", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: ALL_STAFF }),
    Get('admin/pickups'),
    __param(0, Query('status')),
    __param(1, Query('date')),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "listAdminPickups", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Post('admin/pickups/:id/assign'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, AssignPickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "assignPickup", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Post('admin/pickups/:id/unassign'),
    __param(0, Param('id')),
    __param(1, CurrentUser()),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, UnassignPickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "unassignPickup", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Post('admin/pickups/:id/reassign'),
    __param(0, Param('id')),
    __param(1, CurrentUser()),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, ReassignPickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "reassignPickup", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.DISPATCHER] }),
    Get('admin/dispatch/capabilities'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], PickupsController.prototype, "dispatchCapabilities", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Patch('admin/pickups/:id/reschedule'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, ReschedulePickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "adminReschedulePickup", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Post('admin/pickups/:id/cancel'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, CancelPickupDto]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "adminCancelPickup", null);
__decorate([
    Get(['pickups/:id', 'customer/pickups/:id']),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], PickupsController.prototype, "getPickupById", null);
PickupsController = __decorate([
    Controller('api/v1'),
    UseGuards(JwtAuthGuard, RolesGuard),
    __param(1, Optional()),
    __metadata("design:paramtypes", [PickupsService, DispatchPermission])
], PickupsController);
export { PickupsController };
//# sourceMappingURL=pickups.controller.js.map