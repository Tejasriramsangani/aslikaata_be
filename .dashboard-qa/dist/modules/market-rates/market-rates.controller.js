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
import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { MarketRatesService } from './market-rates.service.js';
import { EnableMarketRateDto, UpdateMarketRateDto } from './dto/market-rate.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
let MarketRatesController = class MarketRatesController {
    marketRatesService;
    constructor(marketRatesService) {
        this.marketRatesService = marketRatesService;
    }
    list(search, category) {
        return this.marketRatesService.list({ search, category });
    }
    refresh(admin) {
        return this.marketRatesService.refreshFromFeed(admin.userId);
    }
    update(id, dto, admin) {
        return this.marketRatesService.updateRate(id, dto.ratePerKg, admin.userId);
    }
    enable(id, dto, admin) {
        return this.marketRatesService.enable(id, admin.userId, dto?.discountPercent);
    }
    disable(id) {
        return this.marketRatesService.disable(id);
    }
};
__decorate([
    Get(),
    __param(0, Query('search')),
    __param(1, Query('category')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], MarketRatesController.prototype, "list", null);
__decorate([
    Post('refresh'),
    __param(0, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], MarketRatesController.prototype, "refresh", null);
__decorate([
    Patch(':id'),
    __param(0, Param('id')),
    __param(1, Body()),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, UpdateMarketRateDto, Object]),
    __metadata("design:returntype", void 0)
], MarketRatesController.prototype, "update", null);
__decorate([
    Post(':id/enable'),
    __param(0, Param('id')),
    __param(1, Body()),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, EnableMarketRateDto, Object]),
    __metadata("design:returntype", void 0)
], MarketRatesController.prototype, "enable", null);
__decorate([
    Post(':id/disable'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], MarketRatesController.prototype, "disable", null);
MarketRatesController = __decorate([
    Controller('api/v1/admin/market-rates'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    __metadata("design:paramtypes", [MarketRatesService])
], MarketRatesController);
export { MarketRatesController };
//# sourceMappingURL=market-rates.controller.js.map