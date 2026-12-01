var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Controller, Get, Post, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { MAX_PHOTO_MB, MAX_PICKUP_PHOTOS, isCloudinaryConfigured, signPhotoUpload, } from '../../common/utils/cloudinary.util.js';
let UploadsController = class UploadsController {
    config() {
        return { enabled: isCloudinaryConfigured(), maxPhotos: MAX_PICKUP_PHOTOS, maxMb: MAX_PHOTO_MB };
    }
    sign() {
        const signed = signPhotoUpload();
        if (!signed) {
            throw new ServiceUnavailableException({
                message: 'Photo upload is not set up yet.',
                details: { code: 'UPLOADS_NOT_CONFIGURED' },
            });
        }
        return signed;
    }
};
__decorate([
    Get('config'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], UploadsController.prototype, "config", null);
__decorate([
    Post('sign'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], UploadsController.prototype, "sign", null);
UploadsController = __decorate([
    Controller('api/v1/uploads'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.CUSTOMER, UserRole.EMPLOYEE)
], UploadsController);
export { UploadsController };
//# sourceMappingURL=uploads.controller.js.map