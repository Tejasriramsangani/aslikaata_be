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
import { Controller, Get, Post, Body, Param, Query, UseGuards, } from '@nestjs/common';
import { SettlementsService } from './settlements.service.js';
import { RecordSettlementDto, VerifyClosingOtpDto, CreateDonationRecipientDto, QuerySettlementsDto, } from './dto/settlement.dto.js';
import { JwtAuthGuard, Public } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
let SettlementsController = class SettlementsController {
    settlementsService;
    constructor(settlementsService) {
        this.settlementsService = settlementsService;
    }
    async recordSettlement(user, pickupId, dto) {
        return this.settlementsService.recordSettlement(pickupId, user.userId, dto);
    }
    async verifyClosingOtp(user, pickupId, dto) {
        return this.settlementsService.verifyClosingOtpAndComplete(pickupId, user.userId, dto);
    }
    async getClosingCode(user, pickupId) {
        return this.settlementsService.getClosingCode(pickupId, user.userId);
    }
    async resendClosingOtp(user, pickupId) {
        return this.settlementsService.resendClosingOtp(pickupId, user.userId);
    }
    async getInvoice(user, pickupId) {
        return this.settlementsService.getInvoiceForPickup(pickupId, user);
    }
    async listDonationRecipients() {
        return this.settlementsService.listDonationRecipients();
    }
    async createDonationRecipient(dto) {
        return this.settlementsService.createDonationRecipient(dto);
    }
    async querySettlements(dto) {
        return this.settlementsService.querySettlements(dto);
    }
    async getSettlementsSummary(dateFrom, dateTo) {
        return this.settlementsService.getSettlementsSummary(dateFrom, dateTo);
    }
};
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.EMPLOYEE),
    Post('employee/pickups/:id/settle'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, RecordSettlementDto]),
    __metadata("design:returntype", Promise)
], SettlementsController.prototype, "recordSettlement", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.EMPLOYEE),
    Post('employee/pickups/:id/verify-closing-otp'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, VerifyClosingOtpDto]),
    __metadata("design:returntype", Promise)
], SettlementsController.prototype, "verifyClosingOtp", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.CUSTOMER),
    Get('customer/pickups/:id/closing-code'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], SettlementsController.prototype, "getClosingCode", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.CUSTOMER),
    Post('customer/pickups/:id/resend-closing-otp'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], SettlementsController.prototype, "resendClosingOtp", null);
__decorate([
    UseGuards(JwtAuthGuard),
    Get('pickups/:id/invoice'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], SettlementsController.prototype, "getInvoice", null);
__decorate([
    Public(),
    Get('catalog/donation-recipients'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], SettlementsController.prototype, "listDonationRecipients", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/donation-recipients'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateDonationRecipientDto]),
    __metadata("design:returntype", Promise)
], SettlementsController.prototype, "createDonationRecipient", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.SUPER_ADMIN, StaffRole.ACCOUNTANT, StaffRole.DISPATCHER] }),
    Get('admin/settlements'),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [QuerySettlementsDto]),
    __metadata("design:returntype", Promise)
], SettlementsController.prototype, "querySettlements", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.SUPER_ADMIN, StaffRole.ACCOUNTANT, StaffRole.DISPATCHER] }),
    Get('admin/settlements/summary'),
    __param(0, Query('dateFrom')),
    __param(1, Query('dateTo')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], SettlementsController.prototype, "getSettlementsSummary", null);
SettlementsController = __decorate([
    Controller('api/v1'),
    __metadata("design:paramtypes", [SettlementsService])
], SettlementsController);
export { SettlementsController };
//# sourceMappingURL=settlements.controller.js.map