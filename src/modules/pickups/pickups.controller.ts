import {
  Controller,
  Optional,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Res,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { DispatchPermission, ProductionDispatchPermission } from '../../common/security/dispatch-permission.js';
import { PickupsService } from './pickups.service.js';
import {
  RequestPickupDto,
  AdminRequestPickupDto,
  UpdatePreparationDto,
  AssignPickupDto,
  CancelPickupDto,
  FailPickupDto,
  ReschedulePickupDto,
  UpdateCategoriesDto,
  UpdateCustomerPaymentMethodDto,
  UnassignPickupDto,
  ReassignPickupDto,
} from './dto/pickup.dto.js';
import {
  VerifyQrDto,
  ArrivalEvidenceDto,
  RecordItemsDto,
  ApproveSummaryDto,
  CreateDraftPurchaseLineDto,
  CreateCustomPurchaseLineDto,
  PurchaseEvidenceUploadAuthorizationDto,
  SetPurchaseLinePieceCountDto,
  CustomerPhotoUploadAuthorizationDto,
} from './dto/field-ops.dto.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, ALL_STAFF } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { operationalPickupView } from './admin-pickup-projection.js';
import { ScrapPhotoEvidenceService } from './scrap-photo-evidence.service.js';
import { CustomerPickupPhotoService } from './customer-pickup-photo.service.js';

@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PickupsController {
  constructor(private readonly pickupsService: PickupsService, private readonly scrapPhotoEvidenceService: ScrapPhotoEvidenceService,
    private readonly customerPickupPhotoService: CustomerPickupPhotoService,
    @Optional() private readonly dispatchPermission?: DispatchPermission) {}

  // --- Customer Endpoints ---

  @Roles(UserRole.CUSTOMER)
  @Post('customer/pickups/request')
  async requestPickup(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: RequestPickupDto,
  ) {
    return this.pickupsService.requestPickup(user.userId, dto);
  }

  /** Admin-created pickup for an already verified customer account. Assignment remains a separate, capability-gated operation. */
  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Post('admin/pickups/request')
  async requestPickupForCustomer(
    @CurrentUser() admin: CurrentUserPayload,
    @Body() dto: AdminRequestPickupDto,
  ) {
    if (!dto.customerId) throw new BadRequestException('Select a valid customer.');
    throw new ServiceUnavailableException('On-behalf pickup booking is unavailable until customer location verification is approved.');
  }

  @Roles(UserRole.CUSTOMER)
  @Patch('customer/pickups/:id/preparation')
  async updatePreparation(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: UpdatePreparationDto,
  ) {
    return this.pickupsService.updatePreparation(pickupId, user.userId, dto);
  }

  @Roles(UserRole.CUSTOMER)
  @Patch('customer/pickups/:id/reschedule')
  async reschedulePickup(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: ReschedulePickupDto,
  ) {
    return this.pickupsService.reschedulePickup(pickupId, user.userId, dto);
  }

  @Roles(UserRole.CUSTOMER)
  @Patch('customer/pickups/:id/categories')
  async updateCategories(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: UpdateCategoriesDto,
  ) {
    return this.pickupsService.updateCategories(pickupId, user.userId, dto);
  }

  @Roles(UserRole.CUSTOMER)
  @Patch('customer/pickups/:id/payment-method')
  async updateCustomerPaymentMethod(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() body: UpdateCustomerPaymentMethodDto,
  ) {
    return this.pickupsService.updateCustomerPaymentMethod(pickupId, user.userId, body);
  }

  @Roles(UserRole.CUSTOMER)
  @Get('customer/pickups')
  async listCustomerPickups(
    @CurrentUser() user: CurrentUserPayload,
    @Query('status') status?: PickupStatus,
  ) {
    return this.pickupsService.listCustomerPickups(user.userId, status);
  }

  @Roles(UserRole.CUSTOMER)
  @Get('customer/pickups/:id/qr')
  async getQrToken(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
  ) {
    return this.pickupsService.generateQrToken(pickupId, user.userId);
  }

  @Post('employee/pickups/:id/reopen-for-editing')
  @Roles(UserRole.EMPLOYEE)
  async reopenForEditing(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string) {
    return this.pickupsService.reopenForEditing(user.userId, pickupId);
  }

  @Get('customer/pickups/:id/summary')
  async getSummary(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
  ) {
    return this.pickupsService.getSummary(pickupId, user.userId);
  }

  @Roles(UserRole.CUSTOMER)
  @Post('customer/pickups/:id/review-start')
  async startSummaryReview(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string) {
    return this.pickupsService.startSummaryReview(pickupId, user.userId);
  }

  @Roles(UserRole.CUSTOMER)
  @Post('customer/pickups/:id/approve')
  async approveSummary(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: ApproveSummaryDto,
  ) {
    return this.pickupsService.approveSummary(pickupId, user.userId, dto);
  }

  @Roles(UserRole.CUSTOMER)
  @Post('customer/pickups/:id/cancel')
  async customerCancelPickup(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: CancelPickupDto,
  ) {
    return this.pickupsService.cancelPickup(pickupId, user.userId, UserRole.CUSTOMER, dto);
  }

  // --- Customer Pickup Photo Endpoints (SE-3) ---

  @Roles(UserRole.CUSTOMER)
  @Get('customer/pickups/:id/photos')
  async listCustomerPickupPhotos(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string) {
    return this.customerPickupPhotoService.listCustomerPhotos(pickupId, user.userId);
  }

  @Roles(UserRole.CUSTOMER)
  @Post('customer/pickups/:id/photos/upload-authorization')
  async authorizeCustomerPickupPhotoUpload(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: CustomerPhotoUploadAuthorizationDto,
  ) {
    return this.customerPickupPhotoService.authorizeUpload({
      pickupId,
      customerId: user.userId,
      idempotencyKey: dto.idempotencyKey,
      replacesPhotoId: dto.replacesPhotoId,
    });
  }

  @Roles(UserRole.CUSTOMER)
  @HttpCode(HttpStatus.OK)
  @Post('customer/pickups/:id/photos/:photoId/complete')
  async completeCustomerPickupPhotoUpload(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Param('photoId') photoId: string,
  ) {
    return this.customerPickupPhotoService.completeUpload({ pickupId, photoId, customerId: user.userId });
  }

  @Roles(UserRole.CUSTOMER)
  @Delete('customer/pickups/:id/photos/:photoId')
  async removeCustomerPickupPhoto(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Param('photoId') photoId: string,
  ) {
    return this.customerPickupPhotoService.removePhoto({ pickupId, photoId, customerId: user.userId });
  }

  @Roles(UserRole.CUSTOMER)
  @Get('customer/pickups/:id/photos/:photoId/media')
  async getCustomerPickupPhotoMedia(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Param('photoId') photoId: string,
    @Res() response: Response,
  ) {
    const media = await this.customerPickupPhotoService.getAuthorizedCustomerMedia(pickupId, photoId, user.userId);
    response.status(200).type(media.contentType).set('Cache-Control', 'private, no-store').send(media.bytes);
  }

  // --- Employee Endpoints ---

  @Roles(UserRole.EMPLOYEE)
  @Get('employee/pickups')
  async listEmployeePickups(
    @CurrentUser() user: CurrentUserPayload,
    @Query('status') status?: PickupStatus,
  ) {
    return this.pickupsService.listEmployeePickups(user.userId, status);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/accept')
  async acceptPickup(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
  ) {
    return this.pickupsService.acceptPickup(pickupId, user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/on-the-way')
  async startJourney(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
  ) {
    return this.pickupsService.startJourney(pickupId, user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/arrived')
  async markArrived(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: ArrivalEvidenceDto,
  ) {
    return this.pickupsService.markArrived(pickupId, user.userId, dto);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/verify-qr')
  async verifyQr(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: VerifyQrDto,
  ) {
    return this.pickupsService.verifyQrToken(pickupId, user.userId, dto);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/start')
  async startPickup(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
  ) {
    return this.pickupsService.startPickup(pickupId, user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/weighing-start')
  async startWeighing(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
  ) {
    return this.pickupsService.startWeighing(pickupId, user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Get('employee/pickups/:id/purchase-lines')
  async getDraftPurchaseLines(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string) {
    return this.pickupsService.getDraftPurchaseLines(pickupId, user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/purchase-lines')
  async createDraftPurchaseLine(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string, @Body() dto: CreateDraftPurchaseLineDto) {
    return this.pickupsService.createDraftPurchaseLine(pickupId, user.userId, dto);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/purchase-lines/custom')
  async createCustomPurchaseLine(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string, @Body() dto: CreateCustomPurchaseLineDto) {
    return this.pickupsService.createCustomPurchaseLine(pickupId, user.userId, dto);
  }

  @Roles(UserRole.EMPLOYEE)
  @Patch('employee/pickups/:id/purchase-lines/custom/:lineItemId')
  async updateCustomPurchaseLine(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Param('lineItemId') lineItemId: string,
    @Body() dto: Partial<CreateCustomPurchaseLineDto>,
  ) {
    return this.pickupsService.updateCustomPurchaseLine(pickupId, user.userId, lineItemId, dto);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/purchase-lines/batch')
  async createDraftPurchaseLinesBatch(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() body: { items: Array<{ productId: string; idempotencyKey: string }> },
  ) {
    return this.pickupsService.createDraftPurchaseLinesBatch(pickupId, user.userId, body?.items || []);
  }

  @Roles(UserRole.EMPLOYEE)
  @Delete('employee/pickups/:id/purchase-lines/:lineItemId')
  async removeDraftPurchaseLine(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string, @Param('lineItemId') lineItemId: string) {
    return this.pickupsService.removeDraftPurchaseLine(pickupId, user.userId, lineItemId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Put('employee/pickups/:id/purchase-lines/:lineItemId/pieces')
  async setPurchaseLinePieces(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string,
    @Param('lineItemId') lineItemId: string, @Body() dto: SetPurchaseLinePieceCountDto) {
    return this.pickupsService.setPurchaseLinePieceCount(pickupId, user.userId, lineItemId, dto.pieceCount);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/purchase-lines/:lineItemId/evidence/upload-authorization')
  async authorizePurchaseEvidenceUpload(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string,
    @Param('lineItemId') lineItemId: string, @Body() dto: PurchaseEvidenceUploadAuthorizationDto) {
    return this.scrapPhotoEvidenceService.authorizeUpload({ pickupId, lineItemId, productId: dto.productId ?? '',
      employeeId: user.userId, idempotencyKey: dto.idempotencyKey, replacesEvidenceId: dto.replacesEvidenceId,
      pieceId: dto.pieceId });
  }

  @Roles(UserRole.EMPLOYEE)
  @HttpCode(HttpStatus.OK)
  @Post('employee/pickups/:id/purchase-lines/:lineItemId/evidence/:evidenceId/complete')
  async completePurchaseEvidenceUpload(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string,
    @Param('lineItemId') lineItemId: string, @Param('evidenceId') evidenceId: string) {
    return this.scrapPhotoEvidenceService.completeUpload({ pickupId, lineItemId, evidenceId, employeeId: user.userId });
  }

  @Roles(UserRole.EMPLOYEE)
  @HttpCode(HttpStatus.OK)
  @Post('employee/pickups/:id/purchase-lines/:lineItemId/evidence/:evidenceId/recovery-authorization')
  async recoverPurchaseEvidenceUpload(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string,
    @Param('lineItemId') lineItemId: string, @Param('evidenceId') evidenceId: string) {
    return this.scrapPhotoEvidenceService.recoverUploadAuthorization({ pickupId, lineItemId, evidenceId, employeeId: user.userId });
  }

  @Roles(UserRole.EMPLOYEE)
  @HttpCode(HttpStatus.OK)
  @Post('employee/pickups/:id/purchase-lines/:lineItemId/evidence/:evidenceId/remove')
  async removePurchaseEvidence(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string,
    @Param('lineItemId') lineItemId: string, @Param('evidenceId') evidenceId: string) {
    return this.scrapPhotoEvidenceService.removeEvidence({ pickupId, lineItemId, evidenceId, employeeId: user.userId });
  }

  @Roles(UserRole.EMPLOYEE)
  @Get('employee/pickups/:id/purchase-lines/:lineItemId/evidence')
  async listPurchaseLineEvidence(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string, @Param('lineItemId') lineItemId: string) {
    return this.scrapPhotoEvidenceService.listLineEvidence({ pickupId, lineItemId, employeeId: user.userId });
  }

  @Roles(UserRole.EMPLOYEE)
  @Get('employee/pickups/:id/purchase-lines/:lineItemId/evidence/:evidenceId/media')
  async getPurchaseEvidenceMedia(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string,
    @Param('lineItemId') lineItemId: string, @Param('evidenceId') evidenceId: string, @Res() response: Response) {
    const media = await this.scrapPhotoEvidenceService.getAuthorizedMedia({ pickupId, lineItemId, evidenceId, employeeId: user.userId });
    response.status(200).type(media.contentType).set('Cache-Control', 'private, no-store').send(media.bytes);
  }

  @Roles(UserRole.EMPLOYEE)
  @Get('employee/pickups/:id/customer-photos')
  async listAssignedEmployeeCustomerPhotos(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string) {
    return this.customerPickupPhotoService.listAssignedEmployeePhotos(pickupId, user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Get('employee/pickups/:id/customer-photos/:photoId/media')
  async getAssignedEmployeeCustomerPhotoMedia(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Param('photoId') photoId: string,
    @Res() response: Response,
  ) {
    const media = await this.customerPickupPhotoService.getAuthorizedEmployeeMedia(pickupId, photoId, user.userId);
    response.status(200).type(media.contentType).set('Cache-Control', 'private, no-store').send(media.bytes);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/items')
  async recordItems(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: RecordItemsDto,
  ) {
    return this.pickupsService.recordItems(pickupId, user.userId, dto);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/handover')
  async recordHandover(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
  ) {
    return this.pickupsService.recordHandover(pickupId, user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/fail')
  async failPickup(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: FailPickupDto,
  ) {
    return this.pickupsService.failPickup(pickupId, user.userId, UserRole.EMPLOYEE, dto);
  }

  // --- Admin Endpoints ---

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.DISPATCHER] })
  @Get('admin/pickups/:id/customer-photos')
  async listAdminCustomerPhotos(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string) {
    return this.customerPickupPhotoService.listAdminPhotos(pickupId, user);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.DISPATCHER] })
  @Get('admin/pickups/:id/customer-photos/:photoId/media')
  async getAdminCustomerPhotoMedia(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Param('photoId') photoId: string,
    @Res() response: Response,
  ) {
    const media = await this.customerPickupPhotoService.getAuthorizedAdminMedia(pickupId, photoId, user);
    response.status(200).type(media.contentType).set('Cache-Control', 'private, no-store').send(media.bytes);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.DISPATCHER] })
  @Get('admin/pickups/search')
  async searchAdminPickups(
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('date') date?: string,
    @Query('pickupSize') pickupSize?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (status && !Object.values(PickupStatus).includes(status as PickupStatus)) throw new BadRequestException('Invalid pickup status');
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Invalid date');
    if (pickupSize && !['SMALL', 'LARGE'].includes(pickupSize)) throw new BadRequestException('Invalid pickup size');
    const pageNumber = page === undefined ? 1 : Number(page);
    const pageSize = limit === undefined ? 20 : Number(limit);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 10000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || (q?.length ?? 0) > 80) throw new BadRequestException('Invalid pagination or search');
    return this.pickupsService.searchAdminPickups({ q: q?.trim(), status, date, pickupSize, page: pageNumber, limit: pageSize });
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: ALL_STAFF })
  @Get('admin/pickups')
  async listAdminPickups(
    @Query('status') status?: PickupStatus,
    @Query('date') date?: string,
    @CurrentUser() user?: CurrentUserPayload,
  ) {
    const pickups = await this.pickupsService.listAdminPickups(status, date);
    if (user?.staffRole === StaffRole.SUPER_ADMIN || user?.staffRole === StaffRole.ACCOUNTANT) return pickups;
    return pickups.map(operationalPickupView);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.ADMIN, StaffRole.DISPATCHER] })
  @Post('admin/pickups/:id/assign')
  async assignPickup(
    @CurrentUser() admin: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: AssignPickupDto,
  ) {
    return this.pickupsService.assignPickup(pickupId, admin.userId, dto, admin.staffRole);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.ADMIN, StaffRole.DISPATCHER] })
  @Get('admin/pickups/:id/manual-assignment-options')
  async manualAssignmentOptions(@CurrentUser() admin: CurrentUserPayload, @Param('id') pickupId: string) {
    return this.pickupsService.getManualAssignmentOptions(pickupId, admin.userId, admin.staffRole);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Post('admin/pickups/:id/unassign')
  async unassignPickup(@Param('id') pickupId: string, @CurrentUser() admin: CurrentUserPayload, @Body() dto: UnassignPickupDto) {
    return this.pickupsService.unassignPickup(pickupId, admin.userId, dto.reason);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Post('admin/pickups/:id/reassign')
  async reassignPickup(@Param('id') pickupId: string, @CurrentUser() admin: CurrentUserPayload, @Body() dto: ReassignPickupDto) {
    return this.pickupsService.reassignPickup(pickupId, admin.userId, dto);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.ADMIN, StaffRole.DISPATCHER] })
  @Get('admin/dispatch/capabilities')
  dispatchCapabilities() {
    return (this.dispatchPermission ?? new ProductionDispatchPermission()).capabilities();
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Patch('admin/pickups/:id/reschedule')
  async adminReschedulePickup(
    @CurrentUser() admin: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: ReschedulePickupDto,
  ) {
    return this.pickupsService.adminReschedulePickup(pickupId, admin.userId, dto);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Post('admin/pickups/:id/cancel')
  async adminCancelPickup(
    @CurrentUser() admin: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: CancelPickupDto,
  ) {
    return this.pickupsService.cancelPickup(pickupId, admin.userId, UserRole.ADMIN, dto);
  }

  // --- Universal Details Endpoint (with object-level security) ---

  @Get(['pickups/:id', 'customer/pickups/:id'])
  async getPickupById(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
  ) {
    return this.pickupsService.getPickupById(pickupId, user);
  }
}
