import {
  Controller,
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SettlementsService } from './settlements.service.js';
import {
  RecordSettlementDto,
  VerifyClosingOtpDto,
  CreateDonationRecipientDto,
  QuerySettlementsDto,
  IssueClosingCodeDto,
} from './dto/settlement.dto.js';
import { JwtAuthGuard, Public } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { OperationsService } from '../operations/operations.service.js';
import { SettlementType } from './schemas/settlement.schema.js';

@Controller('api/v1')
export class SettlementsController {
  private readonly logger = new Logger(SettlementsController.name);

  constructor(private readonly settlementsService: SettlementsService, private readonly operationsService: OperationsService) {}

  // --- Employee Settlement & Gate 3 Endpoints ---

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/settle')
  async recordSettlement(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: RecordSettlementDto,
  ) {
    return this.settlementsService.recordSettlement(pickupId, user.userId, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  @Get('customer/pickups/:id/payment-status')
  async customerPaymentStatus(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string) {
    return this.settlementsService.getPickupPaymentStatus(pickupId, user, UserRole.CUSTOMER);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.EMPLOYEE)
  @Get('employee/pickups/:id/payment-status')
  async employeePaymentStatus(@CurrentUser() user: CurrentUserPayload, @Param('id') pickupId: string) {
    return this.settlementsService.getPickupPaymentStatus(pickupId, user, UserRole.EMPLOYEE);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.EMPLOYEE)
  @Get('employee/pickups/:id/completion-readiness')
  async employeePickupCompletionReadiness(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Query('paymentType') paymentType?: string,
  ) {
    if (paymentType && !['CASH', 'UPI', 'DONATE'].includes(paymentType)) {
      throw new BadRequestException('Payment type must be CASH, UPI or DONATE.');
    }
    return this.settlementsService.getPickupCompletionReadiness(
      pickupId, user.userId, paymentType === 'DONATE' ? SettlementType.DONATE : paymentType === 'UPI' ? SettlementType.UPI : SettlementType.CASH,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.EMPLOYEE)
  @Post('employee/pickups/:id/verify-closing-otp')
  async verifyClosingOtp(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: VerifyClosingOtpDto,
  ) {
    const startedAt = Date.now();
    const endpoint = 'POST /api/v1/employee/pickups/:id/verify-closing-otp';
    try {
      const result = await this.settlementsService.verifyClosingOtpAndComplete(pickupId, user.userId, dto);
      this.logger.log(`${endpoint} pickupId=${pickupId} status=${HttpStatus.OK} durationMs=${Date.now() - startedAt}`);
      return result;
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      this.logger.error(
        `${endpoint} pickupId=${pickupId} status=${status} durationMs=${Date.now() - startedAt}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  // --- Customer Endpoints ---

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  @Post('customer/pickups/:id/closing-code')
  async getClosingCode(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: IssueClosingCodeDto,
  ) {
    return this.settlementsService.getClosingCode(pickupId, user.userId, { customerAcknowledged: dto.customerAcknowledged });
  }

  /** Issues a brand-new completion code (the old one stops working). */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  @Post('customer/pickups/:id/resend-closing-otp')
  async resendClosingOtp(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
    @Body() dto: IssueClosingCodeDto,
  ) {
    return this.settlementsService.resendClosingOtp(pickupId, user.userId, dto.customerAcknowledged);
  }

  // --- Invoice Retrieval (Customer & Admin) ---

  @UseGuards(JwtAuthGuard)
  @Get('pickups/:id/invoice')
  async getInvoice(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') pickupId: string,
  ) {
    return this.settlementsService.getInvoiceForPickup(pickupId, user);
  }

  // --- Donation Recipients ---

  @Public()
  @Get('catalog/donation-recipients')
  async listDonationRecipients() {
    return this.settlementsService.listDonationRecipients();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/donation-recipients')
  async createDonationRecipient(@Body() dto: CreateDonationRecipientDto) {
    return this.settlementsService.createDonationRecipient(dto);
  }

  // --- Admin Finance & Settlements Endpoints ---

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.SUPER_ADMIN, StaffRole.ACCOUNTANT, StaffRole.DISPATCHER] })
  @Get('admin/settlements')
  async querySettlements(@Query() dto: QuerySettlementsDto, @CurrentUser() user: CurrentUserPayload) {
    const scope = await this.operationsService.inventoryScope(user, dto.divisionId || 'all');
    return this.settlementsService.querySettlements(dto, scope);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.SUPER_ADMIN, StaffRole.ACCOUNTANT, StaffRole.DISPATCHER] })
  @Get('admin/settlements/summary')
  async getSettlementsSummary(
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('divisionId') divisionId?: string,
    @CurrentUser() user?: CurrentUserPayload,
  ) {
    const scope = await this.operationsService.inventoryScope(user!, divisionId || 'all');
    return this.settlementsService.getSettlementsSummary(dateFrom, dateTo, scope);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.SUPER_ADMIN, StaffRole.ACCOUNTANT, StaffRole.DISPATCHER] })
  @Get('admin/settlements/:id')
  async getSettlementDetails(@Param('id') id: string, @Query('divisionId') divisionId: string, @CurrentUser() user: CurrentUserPayload) {
    const scope = await this.operationsService.inventoryScope(user, divisionId || 'all');
    return this.settlementsService.getAdminSettlementDetails(id, scope);
  }
}
