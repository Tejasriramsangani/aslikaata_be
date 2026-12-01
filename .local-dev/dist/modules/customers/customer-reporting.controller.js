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
import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { CustomerReportingService } from './customer-reporting.service.js';
import { IsIn, IsString, Length, MaxLength } from 'class-validator';
class CreateCustomerSupportTicketDto {
    subject;
    category;
    priority;
    description;
}
__decorate([
    IsString(),
    Length(1, 160),
    __metadata("design:type", String)
], CreateCustomerSupportTicketDto.prototype, "subject", void 0);
__decorate([
    IsString(),
    Length(1, 80),
    __metadata("design:type", String)
], CreateCustomerSupportTicketDto.prototype, "category", void 0);
__decorate([
    IsString(),
    IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
    __metadata("design:type", String)
], CreateCustomerSupportTicketDto.prototype, "priority", void 0);
__decorate([
    IsString(),
    Length(1, 4000),
    MaxLength(4000),
    __metadata("design:type", String)
], CreateCustomerSupportTicketDto.prototype, "description", void 0);
let CustomerReportingController = class CustomerReportingController {
    reports;
    constructor(reports) {
        this.reports = reports;
    }
    directory(query) { return this.reports.directory(query); }
    summary(id, user) { return this.reports.summary(id, user.staffRole === StaffRole.SUPER_ADMIN); }
    activity(id, page, limit, type) { return this.reports.activity(id, page, limit, type); }
    tickets(id, page, limit, status) { return this.reports.ticketsForCustomer(id, page, limit, status); }
    createTicket(id, body, user) { return this.reports.createTicket(id, body, { userId: user.userId, role: user.staffRole || 'ADMIN', name: user.staffRole || 'Admin' }); }
};
__decorate([
    Get(),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], CustomerReportingController.prototype, "directory", null);
__decorate([
    Get(':id/summary'),
    __param(0, Param('id')),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], CustomerReportingController.prototype, "summary", null);
__decorate([
    Get(':id/activity'),
    __param(0, Param('id')),
    __param(1, Query('page')),
    __param(2, Query('limit')),
    __param(3, Query('type')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String]),
    __metadata("design:returntype", void 0)
], CustomerReportingController.prototype, "activity", null);
__decorate([
    Get(':id/support-tickets'),
    __param(0, Param('id')),
    __param(1, Query('page')),
    __param(2, Query('limit')),
    __param(3, Query('status')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String]),
    __metadata("design:returntype", void 0)
], CustomerReportingController.prototype, "tickets", null);
__decorate([
    Post(':id/support-tickets'),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    __param(0, Param('id')),
    __param(1, Body()),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, CreateCustomerSupportTicketDto, Object]),
    __metadata("design:returntype", void 0)
], CustomerReportingController.prototype, "createTicket", null);
CustomerReportingController = __decorate([
    Controller('api/v1/admin/customer-reports'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.DISPATCHER] }),
    __metadata("design:paramtypes", [CustomerReportingService])
], CustomerReportingController);
export { CustomerReportingController };
//# sourceMappingURL=customer-reporting.controller.js.map