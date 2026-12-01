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
import { Controller, Get, Post, Put, Body, Param, Query, Req, UseGuards, } from '@nestjs/common';
import { EmployeesService } from './employees.service.js';
import { CreateEmployeeProfileDto, UploadEmployeeDocumentDto, ReviewDocumentDto, ReviewEmployeeStatusDto, SetDutyDto, } from './dto/employee.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
let EmployeesController = class EmployeesController {
    employeesService;
    constructor(employeesService) {
        this.employeesService = employeesService;
    }
    async createOrUpdateProfile(user, dto) {
        return this.employeesService.createOrUpdateProfile(user.userId, dto);
    }
    async getProfile(user) {
        return this.employeesService.getMyProfile(user.userId);
    }
    async setDuty(user, dto) {
        return this.employeesService.setDuty(user.userId, dto.onDuty);
    }
    async uploadDocument(user, dto) {
        return this.employeesService.uploadDocument(user.userId, dto);
    }
    async getMyDocuments(user) {
        return this.employeesService.getMyDocuments(user.userId);
    }
    async employeeDirectory(user, query) {
        return this.employeesService.employeeDirectory(query, user);
    }
    async employeeOverview(profileId, user) {
        return this.employeesService.employeeOverview(profileId, user.staffRole === StaffRole.SUPER_ADMIN);
    }
    async employeePerformance(profileId) {
        return this.employeesService.employeePerformance(profileId);
    }
    async employeePickups(profileId, query, user) {
        const financial = user.staffRole === StaffRole.SUPER_ADMIN || user.staffRole === StaffRole.ACCOUNTANT;
        return this.employeesService.employeePickupHistory(profileId, query, financial);
    }
    async employeeActivity(profileId, page, limit) {
        return this.employeesService.employeeActivity(profileId, page, limit);
    }
    async employeeAssignments(profileId, query) {
        return this.employeesService.employeeAssignments(profileId, query);
    }
    async listAllEmployees(status) {
        return this.employeesService.listAllEmployees(status);
    }
    async listPendingKyc() {
        return this.employeesService.listPendingKyc();
    }
    async getEmployeeDocuments(profileId, admin, req) {
        const ip = req.ip || req.socket.remoteAddress;
        return this.employeesService.getEmployeeDocumentsForAdmin(profileId, admin.userId, ip);
    }
    async reviewDocument(docId, admin, dto) {
        return this.employeesService.reviewDocument(docId, admin.userId, dto);
    }
    async approveEmployee(profileId, admin) {
        return this.employeesService.approveEmployee(profileId, admin.userId);
    }
    async setStatus(profileId, admin, dto) {
        return this.employeesService.setEmployeeStatus(profileId, admin.userId, dto);
    }
};
__decorate([
    Roles(UserRole.EMPLOYEE),
    Post('employee/profile'),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, CreateEmployeeProfileDto]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "createOrUpdateProfile", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Get('employee/profile'),
    __param(0, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "getProfile", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Put('employee/duty'),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, SetDutyDto]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "setDuty", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Post('employee/documents'),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, UploadEmployeeDocumentDto]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "uploadDocument", null);
__decorate([
    Roles(UserRole.EMPLOYEE),
    Get('employee/documents'),
    __param(0, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "getMyDocuments", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('admin/employees/directory'),
    __param(0, CurrentUser()),
    __param(1, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "employeeDirectory", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('admin/employees/:id/overview'),
    __param(0, Param('id')),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "employeeOverview", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('admin/employees/:id/performance'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "employeePerformance", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('admin/employees/:id/pickups'),
    __param(0, Param('id')),
    __param(1, Query()),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "employeePickups", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('admin/employees/:id/activity'),
    __param(0, Param('id')),
    __param(1, Query('page')),
    __param(2, Query('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "employeeActivity", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('admin/employees/:id/assignments'),
    __param(0, Param('id')),
    __param(1, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "employeeAssignments", null);
__decorate([
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('admin/employees'),
    __param(0, Query('status')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "listAllEmployees", null);
__decorate([
    Roles(UserRole.ADMIN),
    Get('admin/employees/pending-kyc'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "listPendingKyc", null);
__decorate([
    Roles(UserRole.ADMIN),
    Get('admin/employees/:id/documents'),
    __param(0, Param('id')),
    __param(1, CurrentUser()),
    __param(2, Req()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "getEmployeeDocuments", null);
__decorate([
    Roles(UserRole.ADMIN),
    Post('admin/employees/documents/:docId/review'),
    __param(0, Param('docId')),
    __param(1, CurrentUser()),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, ReviewDocumentDto]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "reviewDocument", null);
__decorate([
    Roles(UserRole.ADMIN),
    Post('admin/employees/:id/approve'),
    __param(0, Param('id')),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "approveEmployee", null);
__decorate([
    Roles(UserRole.ADMIN),
    Post('admin/employees/:id/status'),
    __param(0, Param('id')),
    __param(1, CurrentUser()),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, ReviewEmployeeStatusDto]),
    __metadata("design:returntype", Promise)
], EmployeesController.prototype, "setStatus", null);
EmployeesController = __decorate([
    Controller('api/v1'),
    UseGuards(JwtAuthGuard, RolesGuard),
    __metadata("design:paramtypes", [EmployeesService])
], EmployeesController);
export { EmployeesController };
//# sourceMappingURL=employees.controller.js.map