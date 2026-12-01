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
import { Controller, Get, Put, Post, Delete, Body, Param, UseGuards, } from '@nestjs/common';
import { CustomersService } from './customers.service.js';
import { UpdateCustomerProfileDto, CreateAddressDto, UpdateAddressDto, SaveLocationDto } from './dto/customer.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
let CustomersController = class CustomersController {
    customersService;
    constructor(customersService) {
        this.customersService = customersService;
    }
    async getProfile(user) {
        return this.customersService.getProfile(user.userId);
    }
    async updateProfile(user, dto) {
        return this.customersService.updateProfile(user.userId, dto);
    }
    async saveLocation(user, dto) {
        return this.customersService.saveLocation(user.userId, dto);
    }
    async listAddresses(user) {
        return this.customersService.listAddresses(user.userId);
    }
    async addAddress(user, dto) {
        return this.customersService.addAddress(user.userId, dto);
    }
    async updateAddress(user, addressId, dto) {
        return this.customersService.updateAddress(user.userId, addressId, dto);
    }
    async setPrimaryAddress(user, addressId) {
        return this.customersService.setPrimaryAddress(user.userId, addressId);
    }
    async deleteAddress(user, addressId) {
        return this.customersService.deleteAddress(user.userId, addressId);
    }
};
__decorate([
    Get('profile'),
    __param(0, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], CustomersController.prototype, "getProfile", null);
__decorate([
    Put('profile'),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, UpdateCustomerProfileDto]),
    __metadata("design:returntype", Promise)
], CustomersController.prototype, "updateProfile", null);
__decorate([
    Put('location'),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, SaveLocationDto]),
    __metadata("design:returntype", Promise)
], CustomersController.prototype, "saveLocation", null);
__decorate([
    Get('addresses'),
    __param(0, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], CustomersController.prototype, "listAddresses", null);
__decorate([
    Post('addresses'),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, CreateAddressDto]),
    __metadata("design:returntype", Promise)
], CustomersController.prototype, "addAddress", null);
__decorate([
    Put('addresses/:id'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, UpdateAddressDto]),
    __metadata("design:returntype", Promise)
], CustomersController.prototype, "updateAddress", null);
__decorate([
    Put('addresses/:id/primary'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], CustomersController.prototype, "setPrimaryAddress", null);
__decorate([
    Delete('addresses/:id'),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], CustomersController.prototype, "deleteAddress", null);
CustomersController = __decorate([
    Controller('api/v1/customer'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.CUSTOMER),
    __metadata("design:paramtypes", [CustomersService])
], CustomersController);
export { CustomersController };
//# sourceMappingURL=customers.controller.js.map