import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CatalogService } from './catalog.service.js';
import {
  CreateCategoryDto,
  UpdateCategoryDto,
  CreateProductDto,
  UpdateProductDto,
  SetProductRateDto,
  PublishProductRateDto,
  CreateTimeSlotDto,
  CreateWeightRangeDto,
  UpdateWeightRangeDto,
  CatalogImageTargetDto,
  CommitCatalogImageDto,
  BulkPublishProductRatesDto,
} from './dto/catalog.dto.js';
import { JwtAuthGuard, Public } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, ALL_STAFF } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { ProductAnalyticsAccessGuard } from './product-analytics-access.guard.js';

@Controller('api/v1')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  // --- Public Endpoints for Customer & Employee Apps ---

  @Public()
  @Get('catalog')
  async getFullCatalog() {
    return this.catalogService.getFullCatalog();
  }

  @Public()
  @Get('catalog/categories')
  async getCategories() {
    return this.catalogService.listCategories(true);
  }

  @Public()
  @Get('catalog/products')
  async getProducts(@Query('categoryId') categoryId?: string) {
    return this.catalogService.listProducts(categoryId, true);
  }

  @Public()
  @Get('catalog/slots')
  async getTimeSlots() {
    return this.catalogService.listTimeSlots(true);
  }

  @Public()
  @Get('catalog/weight-ranges')
  async getWeightRanges() {
    // Includes bulkLimitKg + isBulk flags for customer booking UI
    return this.catalogService.listCustomerWeightRanges();
  }

  // --- Admin Endpoints ---

  /** Full catalog including hidden categories/products, with margin/benchmark detail. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/catalog')
  async getAdminCatalog() {
    return this.catalogService.getAdminCatalog();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/catalog/categories')
  async listAdminCategories(@Query() query: { page?: string; limit?: string; q?: string; status?: string; sort?: string }) {
    return this.catalogService.listAdminCategories(query);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/catalog/images/config')
  getCatalogImageConfig() {
    return this.catalogService.getCatalogImageConfig();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/images/sign')
  signCatalogImage(@Body() dto: CatalogImageTargetDto) {
    return this.catalogService.signCatalogImage(dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/images/commit')
  commitCatalogImage(@Body() dto: CommitCatalogImageDto, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.commitCatalogImage(dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/images/remove')
  removeCatalogImage(@Body() dto: CatalogImageTargetDto, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.removeCatalogImage(dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/catalog/materials')
  async listAdminMaterials(@Query() query: { page?: string; limit?: string; q?: string; status?: string; categoryId?: string; sort?: string }) {
    return this.catalogService.listAdminMaterials(query);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/catalog/materials/:id/rate-history')
  async getAdminMaterialRateHistory(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.catalogService.getAdminRateHistory(id, page, limit);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, ProductAnalyticsAccessGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.ADMIN, StaffRole.ACCOUNTANT] })
  @Get('admin/catalog/products/:id/completed-transactions')
  async getCompletedProductTransactions(@Param('id') id: string, @Query() query: {
    page?: string; limit?: string; q?: string; from?: string; to?: string; serviceLocationId?: string; sort?: string;
  }, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.getCompletedProductTransactions(id, query, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard, ProductAnalyticsAccessGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.ADMIN, StaffRole.ACCOUNTANT] })
  @Get('admin/catalog/products/:id/analytics')
  async getAdminProductAnalytics(@Param('id') id: string, @Query('range') range?: string) {
    return this.catalogService.getAdminProductAnalytics(id, range);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch('admin/catalog/categories/:id')
  async updateCategory(@Param('id') id: string, @Body() dto: UpdateCategoryDto, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.updateCategory(id, dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Delete('admin/catalog/categories/:id')
  async deleteCategory(@Param('id') id: string, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.deleteCategory(id, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch('admin/catalog/products/:id')
  async updateProduct(@Param('id') id: string, @Body() dto: UpdateProductDto, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.updateProduct(id, dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Delete('admin/catalog/products/:id')
  async deleteProduct(@Param('id') id: string, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.deleteProduct(id, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/categories')
  async createCategory(@Body() dto: CreateCategoryDto, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.createCategory(dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/products')
  async createProduct(@Body() dto: CreateProductDto, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.createProduct(dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/rates')
  async setProductRate(
    @Body() dto: SetProductRateDto,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    return this.catalogService.setProductRate(dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/rates/publish')
  async publishProductRate(@Body() dto: PublishProductRateDto, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.publishProductRate(dto, admin.userId, admin.staffRole ?? 'ADMIN');
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/rates/bulk-publish')
  async bulkPublishProductRates(@Body() dto: BulkPublishProductRatesDto, @CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.bulkPublishProductRates(dto, admin.userId, admin.staffRole ?? 'ADMIN');
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/catalog/rates/history/:productId')
  async getRateHistory(@Param('productId') productId: string) {
    return this.catalogService.getRateHistory(productId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: ALL_STAFF })
  @Get('admin/catalog/slots')
  async listAdminTimeSlots() {
    return this.catalogService.listTimeSlots(false);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/slots')
  async createTimeSlot(@Body() dto: CreateTimeSlotDto) {
    return this.catalogService.createTimeSlot(dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch('admin/catalog/slots/:id')
  async updateTimeSlot(
    @Param('id') id: string,
    @Body() dto: { startTime?: string; endTime?: string; maxPickups?: number; isActive?: boolean; isArchived?: boolean; expectedRevision?: number },
  ) {
    return this.catalogService.updateTimeSlot(id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Delete('admin/catalog/slots/:id')
  async deleteTimeSlot(@Param('id') id: string) {
    return this.catalogService.deleteTimeSlot(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: ALL_STAFF })
  @Get('admin/catalog/weight-ranges')
  async listAdminWeightRanges() {
    return this.catalogService.listWeightRanges(false);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.SUPER_ADMIN] })
  @Post('admin/catalog/weight-ranges/migrate-seven')
  async migrateWeightRanges() {
    return this.catalogService.migrateDefaultWeightRanges();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: ALL_STAFF })
  @Get('admin/catalog/weight-ranges/conflicts')
  async getWeightRangeConflictReport() {
    return this.catalogService.getWeightRangeConflictReport();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Post('admin/catalog/weight-ranges')
  async createWeightRange(@Body() dto: CreateWeightRangeDto) {
    return this.catalogService.createWeightRange(dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Patch('admin/catalog/weight-ranges/:id')
  async updateWeightRange(@Param('id') id: string, @Body() dto: UpdateWeightRangeDto) {
    return this.catalogService.updateWeightRange(id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Delete('admin/catalog/weight-ranges/:id')
  async deleteWeightRange(@Param('id') id: string) {
    return this.catalogService.deleteWeightRange(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/seed')
  async seedCatalog(@CurrentUser() admin: CurrentUserPayload) {
    return this.catalogService.seedDefaultCatalog(admin.userId);
  }
}
