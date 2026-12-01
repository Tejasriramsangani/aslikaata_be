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
import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, } from '@nestjs/common';
import { CatalogService } from './catalog.service.js';
import { CreateCategoryDto, UpdateCategoryDto, CreateProductDto, UpdateProductDto, SetProductRateDto, CreateTimeSlotDto, CreateWeightRangeDto, UpdateWeightRangeDto, CatalogImageTargetDto, CommitCatalogImageDto, } from './dto/catalog.dto.js';
import { JwtAuthGuard, Public } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, ALL_STAFF } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
let CatalogController = class CatalogController {
    catalogService;
    constructor(catalogService) {
        this.catalogService = catalogService;
    }
    async getFullCatalog() {
        return this.catalogService.getFullCatalog();
    }
    async getCategories() {
        return this.catalogService.listCategories(true);
    }
    async getProducts(categoryId) {
        return this.catalogService.listProducts(categoryId, true);
    }
    async getTimeSlots() {
        return this.catalogService.listTimeSlots(true);
    }
    async getWeightRanges() {
        return this.catalogService.listCustomerWeightRanges();
    }
    async getAdminCatalog() {
        return this.catalogService.getAdminCatalog();
    }
    getCatalogImageConfig() {
        return this.catalogService.getCatalogImageConfig();
    }
    signCatalogImage(dto) {
        return this.catalogService.signCatalogImage(dto);
    }
    commitCatalogImage(dto, admin) {
        return this.catalogService.commitCatalogImage(dto, admin.userId);
    }
    removeCatalogImage(dto, admin) {
        return this.catalogService.removeCatalogImage(dto, admin.userId);
    }
    async listAdminMaterials(query) {
        return this.catalogService.listAdminMaterials(query);
    }
    async getAdminMaterialRateHistory(id, page, limit) {
        return this.catalogService.getAdminRateHistory(id, page, limit);
    }
    async updateCategory(id, dto, admin) {
        return this.catalogService.updateCategory(id, dto, admin.userId);
    }
    async updateProduct(id, dto, admin) {
        return this.catalogService.updateProduct(id, dto, admin.userId);
    }
    async createCategory(dto, admin) {
        return this.catalogService.createCategory(dto, admin.userId);
    }
    async createProduct(dto, admin) {
        return this.catalogService.createProduct(dto, admin.userId);
    }
    async setProductRate(dto, admin) {
        return this.catalogService.setProductRate(dto, admin.userId);
    }
    async getRateHistory(productId) {
        return this.catalogService.getRateHistory(productId);
    }
    async createTimeSlot(dto) {
        return this.catalogService.createTimeSlot(dto);
    }
    async listAdminWeightRanges() {
        return this.catalogService.listWeightRanges(false);
    }
    async migrateWeightRanges() {
        return this.catalogService.migrateDefaultWeightRanges();
    }
    async createWeightRange(dto) {
        return this.catalogService.createWeightRange(dto);
    }
    async updateWeightRange(id, dto) {
        return this.catalogService.updateWeightRange(id, dto);
    }
    async deleteWeightRange(id) {
        return this.catalogService.deleteWeightRange(id);
    }
    async seedCatalog(admin) {
        return this.catalogService.seedDefaultCatalog(admin.userId);
    }
};
__decorate([
    Public(),
    Get('catalog'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "getFullCatalog", null);
__decorate([
    Public(),
    Get('catalog/categories'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "getCategories", null);
__decorate([
    Public(),
    Get('catalog/products'),
    __param(0, Query('categoryId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "getProducts", null);
__decorate([
    Public(),
    Get('catalog/slots'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "getTimeSlots", null);
__decorate([
    Public(),
    Get('catalog/weight-ranges'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "getWeightRanges", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Get('admin/catalog'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "getAdminCatalog", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Get('admin/catalog/images/config'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], CatalogController.prototype, "getCatalogImageConfig", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/catalog/images/sign'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CatalogImageTargetDto]),
    __metadata("design:returntype", void 0)
], CatalogController.prototype, "signCatalogImage", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/catalog/images/commit'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CommitCatalogImageDto, Object]),
    __metadata("design:returntype", void 0)
], CatalogController.prototype, "commitCatalogImage", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/catalog/images/remove'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CatalogImageTargetDto, Object]),
    __metadata("design:returntype", void 0)
], CatalogController.prototype, "removeCatalogImage", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Get('admin/catalog/materials'),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "listAdminMaterials", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Get('admin/catalog/materials/:id/rate-history'),
    __param(0, Param('id')),
    __param(1, Query('page')),
    __param(2, Query('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "getAdminMaterialRateHistory", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Patch('admin/catalog/categories/:id'),
    __param(0, Param('id')),
    __param(1, Body()),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, UpdateCategoryDto, Object]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "updateCategory", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Patch('admin/catalog/products/:id'),
    __param(0, Param('id')),
    __param(1, Body()),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, UpdateProductDto, Object]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "updateProduct", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/catalog/categories'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateCategoryDto, Object]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "createCategory", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/catalog/products'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateProductDto, Object]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "createProduct", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/catalog/rates'),
    __param(0, Body()),
    __param(1, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [SetProductRateDto, Object]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "setProductRate", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Get('admin/catalog/rates/history/:productId'),
    __param(0, Param('productId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "getRateHistory", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/catalog/slots'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateTimeSlotDto]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "createTimeSlot", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ read: ALL_STAFF }),
    Get('admin/catalog/weight-ranges'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "listAdminWeightRanges", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/catalog/weight-ranges/migrate-seven'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "migrateWeightRanges", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Post('admin/catalog/weight-ranges'),
    __param(0, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateWeightRangeDto]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "createWeightRange", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Patch('admin/catalog/weight-ranges/:id'),
    __param(0, Param('id')),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, UpdateWeightRangeDto]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "updateWeightRange", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    Delete('admin/catalog/weight-ranges/:id'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "deleteWeightRange", null);
__decorate([
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    Post('admin/catalog/seed'),
    __param(0, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], CatalogController.prototype, "seedCatalog", null);
CatalogController = __decorate([
    Controller('api/v1'),
    __metadata("design:paramtypes", [CatalogService])
], CatalogController);
export { CatalogController };
//# sourceMappingURL=catalog.controller.js.map