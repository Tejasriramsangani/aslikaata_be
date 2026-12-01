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
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards, } from '@nestjs/common';
import { Matches } from 'class-validator';
import { PickerRequestsService } from './picker-requests.service.js';
import { CreatePickerRequestDto, ListPickerRequestsQuery, RejectPickerRequestDto, } from './dto/picker-request.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
class StatusQuery {
    mobile;
}
__decorate([
    Matches(/^[6-9]\d{9}$/, { message: 'Mobile number must be a valid 10-digit Indian number' }),
    __metadata("design:type", String)
], StatusQuery.prototype, "mobile", void 0);
let PickerRequestsPublicController = class PickerRequestsPublicController {
    service;
    constructor(service) {
        this.service = service;
    }
    submit(dto, req) {
        return this.service.submit(dto, req.ip);
    }
    status(query) {
        return this.service.getStatus(query.mobile);
    }
};
__decorate([
    Post(),
    HttpCode(HttpStatus.CREATED),
    __param(0, Body()),
    __param(1, Req()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreatePickerRequestDto, Object]),
    __metadata("design:returntype", void 0)
], PickerRequestsPublicController.prototype, "submit", null);
__decorate([
    Get('status'),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [StatusQuery]),
    __metadata("design:returntype", void 0)
], PickerRequestsPublicController.prototype, "status", null);
PickerRequestsPublicController = __decorate([
    Controller('api/v1/picker-requests'),
    __metadata("design:paramtypes", [PickerRequestsService])
], PickerRequestsPublicController);
export { PickerRequestsPublicController };
let PickerRequestsAdminController = class PickerRequestsAdminController {
    service;
    constructor(service) {
        this.service = service;
    }
    list(query) {
        return this.service.list(query);
    }
    pendingCount() {
        return this.service.pendingCount();
    }
    approve(id, admin) {
        return this.service.approve(id, { userId: admin.userId });
    }
    reject(id, dto, admin) {
        return this.service.reject(id, dto.reason, { userId: admin.userId });
    }
};
__decorate([
    Get(),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ListPickerRequestsQuery]),
    __metadata("design:returntype", void 0)
], PickerRequestsAdminController.prototype, "list", null);
__decorate([
    Get('pending-count'),
    StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], PickerRequestsAdminController.prototype, "pendingCount", null);
__decorate([
    Post(':id/approve'),
    HttpCode(HttpStatus.OK),
    __param(0, Param('id')),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], PickerRequestsAdminController.prototype, "approve", null);
__decorate([
    Post(':id/reject'),
    HttpCode(HttpStatus.OK),
    __param(0, Param('id')),
    __param(1, Body()),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, RejectPickerRequestDto, Object]),
    __metadata("design:returntype", void 0)
], PickerRequestsAdminController.prototype, "reject", null);
PickerRequestsAdminController = __decorate([
    Controller('api/v1/admin/picker-requests'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.DISPATCHER], write: [StaffRole.DISPATCHER] }),
    __metadata("design:paramtypes", [PickerRequestsService])
], PickerRequestsAdminController);
export { PickerRequestsAdminController };
//# sourceMappingURL=picker-requests.controller.js.map