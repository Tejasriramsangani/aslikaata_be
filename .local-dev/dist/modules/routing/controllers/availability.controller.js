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
import { Controller, Get, Query, BadRequestException } from '@nestjs/common';
import { AvailabilityService } from '../services/availability.service.js';
import { Public } from '../../../common/guards/jwt-auth.guard.js';
let AvailabilityController = class AvailabilityController {
    availabilityService;
    constructor(availabilityService) {
        this.availabilityService = availabilityService;
    }
    async getAvailability(addressId, weightRangeId) {
        if (!addressId || !weightRangeId) {
            throw new BadRequestException('Both addressId and weightRangeId query parameters are required');
        }
        return this.availabilityService.getAvailability(addressId, weightRangeId);
    }
};
__decorate([
    Public(),
    Get(),
    __param(0, Query('addressId')),
    __param(1, Query('weightRangeId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], AvailabilityController.prototype, "getAvailability", null);
AvailabilityController = __decorate([
    Controller('api/v1/availability'),
    __metadata("design:paramtypes", [AvailabilityService])
], AvailabilityController);
export { AvailabilityController };
//# sourceMappingURL=availability.controller.js.map