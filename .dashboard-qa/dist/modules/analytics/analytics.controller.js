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
import { Controller, Get, Query, UseGuards, } from '@nestjs/common';
import { AnalyticsService } from './analytics.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, ALL_STAFF } from '../../common/decorators/staff-access.decorator.js';
let AnalyticsController = class AnalyticsController {
    analyticsService;
    constructor(analyticsService) {
        this.analyticsService = analyticsService;
    }
    async getTodayMetrics() {
        return this.analyticsService.getTodayMetrics();
    }
    async getTrends(startDate, endDate) {
        return this.analyticsService.getTrends(startDate, endDate);
    }
    async getEmployeeAnalytics(startDate, endDate, threshold) {
        const thresholdNum = threshold ? parseFloat(threshold) : 15;
        return this.analyticsService.getEmployeeAnalytics(startDate, endDate, thresholdNum);
    }
    async getPincodeAnalytics(startDate, endDate) {
        return this.analyticsService.getPincodeAnalytics(startDate, endDate);
    }
};
__decorate([
    StaffAccess({ read: ALL_STAFF }),
    Get('today'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AnalyticsController.prototype, "getTodayMetrics", null);
__decorate([
    StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('trends'),
    __param(0, Query('startDate')),
    __param(1, Query('endDate')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], AnalyticsController.prototype, "getTrends", null);
__decorate([
    StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('employees'),
    __param(0, Query('startDate')),
    __param(1, Query('endDate')),
    __param(2, Query('threshold')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String]),
    __metadata("design:returntype", Promise)
], AnalyticsController.prototype, "getEmployeeAnalytics", null);
__decorate([
    StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] }),
    Get('pincodes'),
    __param(0, Query('startDate')),
    __param(1, Query('endDate')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], AnalyticsController.prototype, "getPincodeAnalytics", null);
AnalyticsController = __decorate([
    Controller('api/v1/admin/analytics'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    __metadata("design:paramtypes", [AnalyticsService])
], AnalyticsController);
export { AnalyticsController };
//# sourceMappingURL=analytics.controller.js.map