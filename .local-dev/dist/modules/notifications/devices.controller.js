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
import { Body, Controller, Delete, Post, UseGuards } from '@nestjs/common';
import { PushService } from './push.service.js';
import { RegisterDeviceDto, UnregisterDeviceDto } from './dto/device.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
let DevicesController = class DevicesController {
    pushService;
    constructor(pushService) {
        this.pushService = pushService;
    }
    register(user, dto) {
        return this.pushService.registerToken(user.userId, dto);
    }
    unregister(user, dto) {
        return this.pushService.unregisterToken(user.userId, dto.token);
    }
};
__decorate([
    Post(),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, RegisterDeviceDto]),
    __metadata("design:returntype", void 0)
], DevicesController.prototype, "register", null);
__decorate([
    Delete(),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, UnregisterDeviceDto]),
    __metadata("design:returntype", void 0)
], DevicesController.prototype, "unregister", null);
DevicesController = __decorate([
    Controller('api/v1/devices'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.CUSTOMER, UserRole.EMPLOYEE),
    __metadata("design:paramtypes", [PushService])
], DevicesController);
export { DevicesController };
//# sourceMappingURL=devices.controller.js.map