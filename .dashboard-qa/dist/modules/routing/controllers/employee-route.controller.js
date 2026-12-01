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
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { RouteRunsService } from '../services/route-runs.service.js';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { EmployeeProfile } from '../../employees/schemas/employee-profile.schema.js';
let EmployeeRouteController = class EmployeeRouteController {
    routeRunsService;
    employeeProfileModel;
    constructor(routeRunsService, employeeProfileModel) {
        this.routeRunsService = routeRunsService;
        this.employeeProfileModel = employeeProfileModel;
    }
    async getTodayRoute(user, dateQuery) {
        const userId = user?.userId || user?._id?.toString?.() || user?._id;
        const profile = await this.employeeProfileModel.findOne({ userId });
        if (!profile) {
            return { hasRouteToday: false, message: 'Employee profile not found' };
        }
        return this.routeRunsService.getTodayRouteForEmployee(profile._id.toString(), dateQuery);
    }
};
__decorate([
    Get('today'),
    __param(0, CurrentUser()),
    __param(1, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], EmployeeRouteController.prototype, "getTodayRoute", null);
EmployeeRouteController = __decorate([
    Controller('api/v1/employee/route'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.EMPLOYEE),
    __param(1, InjectModel(EmployeeProfile.name)),
    __metadata("design:paramtypes", [RouteRunsService,
        Model])
], EmployeeRouteController);
export { EmployeeRouteController };
//# sourceMappingURL=employee-route.controller.js.map