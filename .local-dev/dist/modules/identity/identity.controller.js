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
import { Controller, Post, Get, Body, UseGuards, HttpCode, HttpStatus, } from '@nestjs/common';
import { IdentityService } from './identity.service.js';
import { SendOtpDto } from './dto/send-otp.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { AdminLoginDto, RefreshTokenDto } from './dto/admin-login.dto.js';
import { JwtAuthGuard, Public } from '../../common/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
let IdentityController = class IdentityController {
    identityService;
    constructor(identityService) {
        this.identityService = identityService;
    }
    async sendOtp(dto) {
        return this.identityService.sendOtp(dto);
    }
    async verifyOtp(dto) {
        return this.identityService.verifyOtp(dto);
    }
    async refreshSession(dto) {
        return this.identityService.refreshSession(dto);
    }
    async adminLogin(dto) {
        return this.identityService.adminLogin(dto);
    }
    async logout(user) {
        return this.identityService.logout(user.sessionId);
    }
    async getMe(user) {
        return user;
    }
};
__decorate([
    Public(),
    Post('otp/send'),
    HttpCode(HttpStatus.OK),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [SendOtpDto]),
    __metadata("design:returntype", Promise)
], IdentityController.prototype, "sendOtp", null);
__decorate([
    Public(),
    Post('otp/verify'),
    HttpCode(HttpStatus.OK),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [VerifyOtpDto]),
    __metadata("design:returntype", Promise)
], IdentityController.prototype, "verifyOtp", null);
__decorate([
    Public(),
    Post('refresh'),
    HttpCode(HttpStatus.OK),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [RefreshTokenDto]),
    __metadata("design:returntype", Promise)
], IdentityController.prototype, "refreshSession", null);
__decorate([
    Public(),
    Post('admin/login'),
    HttpCode(HttpStatus.OK),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [AdminLoginDto]),
    __metadata("design:returntype", Promise)
], IdentityController.prototype, "adminLogin", null);
__decorate([
    UseGuards(JwtAuthGuard),
    Post('logout'),
    HttpCode(HttpStatus.OK),
    __param(0, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], IdentityController.prototype, "logout", null);
__decorate([
    UseGuards(JwtAuthGuard),
    Get('me'),
    __param(0, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], IdentityController.prototype, "getMe", null);
IdentityController = __decorate([
    Controller('api/v1/auth'),
    __metadata("design:paramtypes", [IdentityService])
], IdentityController);
export { IdentityController };
//# sourceMappingURL=identity.controller.js.map