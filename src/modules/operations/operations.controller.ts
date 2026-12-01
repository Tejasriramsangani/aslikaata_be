import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  BadRequestException,
  NotFoundException,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, ALL_STAFF } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { OperationsService } from './operations.service.js';
import { YardInventoryService } from './yard-inventory.service.js';
import { YardSalesService } from './yard-sales.service.js';
import { FinancialPostingService } from './financial-posting.service.js';

@Controller('api/v1/admin/operations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class OperationsController {
  constructor(private readonly operationsService: OperationsService, private readonly yardInventoryService: YardInventoryService, private readonly yardSalesService: YardSalesService, private readonly financialPosting: FinancialPostingService) {}

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/accounts')
  async listFinancialAccounts(@Query() query: { divisionId?: string; q?: string; active?: string }, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, query.divisionId || 'all');
    return this.financialPosting.listAccounts(scope, query);
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/pickup-completion-readiness')
  async getPickupCompletionFinanceReadiness(@Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    if (!/^[a-f\d]{24}$/i.test(String(divisionId || ''))) throw new BadRequestException('Select a valid Service Location.');
    await this.operationsService.inventoryScope(user, divisionId);
    return { ...await this.financialPosting.pickupCompletionAccountReadiness(divisionId, 'CASH'), database: await this.operationsService.financeLocationDatabase(divisionId) };
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/overview')
  async getFinanceOverview(@Query() query: { divisionId?: string; from?: string; to?: string }, @CurrentUser() user: any) {
    return this.financialPosting.financeOverview(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), query);
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/account-balances')
  async getFinancialAccountBalances(@Query() query: { divisionId?: string; from?: string; to?: string; q?: string }, @CurrentUser() user: any) {
    return this.financialPosting.accountBalances(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), query);
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/provisioning-history')
  async getFinanceProvisioningHistory(@Query() query: { divisionId?: string; page?: string; limit?: string }, @CurrentUser() user: any) {
    return this.financialPosting.provisioningHistory(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), { page: Number(query.page), limit: Number(query.limit) });
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/audit-history')
  async getFinanceAuditHistory(@Query() query: { divisionId?: string; resourceId?: string; action?: string; q?: string; from?: string; to?: string; page?: string; limit?: string }, @CurrentUser() user: any) {
    return this.financialPosting.auditHistory(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), { ...query, page: Number(query.page), limit: Number(query.limit) });
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/reversals')
  async getFinanceReversals(@Query() query: { divisionId?: string; from?: string; to?: string; q?: string; page?: string; limit?: string }, @CurrentUser() user: any) {
    return this.financialPosting.reversalHistory(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), { ...query, page: Number(query.page), limit: Number(query.limit) });
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/journals/source/:sourceType/:sourceId')
  async getFinanceJournalsBySource(@Param('sourceType') sourceType: string, @Param('sourceId') sourceId: string, @Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    return this.financialPosting.sourceJournals(sourceType, sourceId, await this.operationsService.inventoryScope(user, divisionId || 'all'));
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/journals/:id/audit')
  async getFinanceJournalAudit(@Param('id') id: string, @Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, divisionId || 'all');
    if (!await this.financialPosting.journalDetails(id, scope)) throw new NotFoundException('Financial journal not found in this Service Location.');
    return this.financialPosting.accountAuditHistory(scope, id);
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Patch('finance/accounts/:id/status')
  async setFinancialAccountStatus(@Param('id') id: string, @Body() body: { divisionId?: string; active?: boolean }, @CurrentUser() user: any) {
    if (typeof body.active !== 'boolean') throw new BadRequestException('Account active status must be a boolean.');
    const scope = await this.operationsService.inventoryScope(user, body.divisionId || 'all');
    const account = await this.financialPosting.setAccountActive(id, scope, body.active, user);
    if (!account) throw new NotFoundException('Financial account not found in this Service Location.');
    return account;
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/accounts/:id/audit')
  async getFinancialAccountAudit(@Param('id') id: string, @Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, divisionId || 'all');
    if (!(await this.financialPosting.listAccounts({ ...scope, _id: id })).length) throw new NotFoundException('Financial account not found in this Service Location.');
    return this.financialPosting.accountAuditHistory(scope, id);
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/journals')
  async listFinancialJournals(@Query() query: { divisionId?: string; q?: string; from?: string; to?: string; page?: string; limit?: string }, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, query.divisionId || 'all');
    return this.financialPosting.listJournals(scope, { ...query, page: Number(query.page), limit: Number(query.limit) });
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/journals/:id')
  async getFinancialJournal(@Param('id') id: string, @Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    const result = await this.financialPosting.journalDetails(id, await this.operationsService.inventoryScope(user, divisionId || 'all'));
    if (!result) throw new NotFoundException('Financial journal not found in this Service Location.');
    return result;
  }

  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('finance/trial-balance')
  async getFinancialTrialBalance(@Query() query: { divisionId?: string; from?: string; to?: string }, @CurrentUser() user: any) {
    return this.financialPosting.trialBalance(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), query.from, query.to);
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('finance/accounts/provision')
  async provisionFinancialAccounts(@Body() body: { divisionId?: string }, @CurrentUser() user: any) {
    const divisionId = String(body.divisionId || '');
    if (!/^[a-f0-9]{24}$/i.test(divisionId)) throw new BadRequestException('Select a valid Service Location.');
    await this.operationsService.inventoryScope(user, divisionId);
    await this.operationsService.financeLocationDatabase(divisionId);
    return this.financialPosting.provisionLocationAccounts(divisionId, user);
  }

  // --- Fuel Logs ---
  @StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('fuel-logs')
  async getFuelLogs() {
    return this.operationsService.getFuelLogs();
  }

  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Post('fuel-logs')
  async createFuelLog(@Body() body: any) {
    return this.operationsService.createFuelLog(body);
  }

  // --- Maintenance Logs ---
  @StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('maintenance-logs')
  async getMaintenanceLogs() {
    return this.operationsService.getMaintenanceLogs();
  }

  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Post('maintenance-logs')
  async createMaintenanceLog(@Body() body: any) {
    return this.operationsService.createMaintenanceLog(body);
  }

  // --- Incidental Logs ---
  @StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('incidental-logs')
  async getIncidentalLogs() {
    return this.operationsService.getIncidentalLogs();
  }

  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Post('incidental-logs')
  async createIncidentalLog(@Body() body: any) {
    return this.operationsService.createIncidentalLog(body);
  }

  // --- Inward Vouchers ---
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('inward-pickups')
  async getInwardPickups(@Query('divisionId') location: string, @CurrentUser() user: any) {
    return this.operationsService.getInwardPickups(await this.operationsService.inventoryScope(user, location || 'all'));
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('pickup-receipts')
  async getPickupReceipts(@Query('divisionId') location: string, @CurrentUser() user: any) {
    return this.operationsService.getPickupReceipts(await this.operationsService.inventoryScope(user, location || 'all'));
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('inward-vouchers')
  async getInwardVouchers(@Query('channel') channel: string, @Query('divisionId') location: string, @CurrentUser() user: any) {
    return this.operationsService.getInwardVouchers(channel, await this.operationsService.inventoryScope(user, location || 'all'));
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('inward-vouchers')
  async createInwardVoucher(@Body() body: any, @CurrentUser() user: any) {
    await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.operationsService.createInwardVoucher(body, user);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-suppliers')
  async listYardSuppliers(@Query() query: { divisionId?: string; q?: string; type?: string; status?: string; page?: string; limit?: string }, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, query.divisionId || 'all');
    return this.operationsService.listYardSuppliers(scope, { ...query, page: Number(query.page) || 1, limit: Number(query.limit) || 25 });
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-suppliers')
  async createYardSupplier(@Body() body: any, @CurrentUser() user: any) {
    await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.operationsService.createYardSupplier(body, user);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Patch('yard-suppliers/:id')
  async updateYardSupplier(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.operationsService.updateYardSupplier(id, body, user, scope);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-purchase-payments')
  async listYardPurchasePayments(@Query() query: { divisionId?: string; supplierId?: string; status?: string; page?: string; limit?: string }, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, query.divisionId || 'all');
    return this.operationsService.listYardPurchasePayments(scope, { ...query, page: Number(query.page) || 1, limit: Number(query.limit) || 25 });
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-purchase-payments/:id')
  async getYardPurchasePayment(@Param('id') id: string, @Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, divisionId || 'all');
    return this.operationsService.getYardPurchasePayment(id, scope);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-purchase-payments')
  async recordYardPurchasePayment(@Body() body: any, @CurrentUser() user: any) {
    await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.operationsService.recordYardPurchasePayment(body, user);
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Patch('yard-purchase-payments/:id/reconcile')
  async reconcileYardPurchasePayment(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.operationsService.reconcileYardPurchasePayment(id, body, user, scope);
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Patch('yard-purchase-payments/:id/reverse')
  async reverseYardPurchasePayment(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.operationsService.reverseYardPurchasePayment(id, body, user, scope);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-buyers')
  async listYardBuyers(@Query() query: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, query.divisionId || 'all');
    return this.yardSalesService.listBuyers(scope, { ...query, page: Number(query.page) || 1, limit: Number(query.limit) || 25 });
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-buyers')
  async createYardBuyer(@Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardSalesService.createBuyer(body, user, scope);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-sales')
  async listYardSales(@Query() query: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, query.divisionId || 'all');
    return this.yardSalesService.listSales(scope, { ...query, page: Number(query.page) || 1, limit: Number(query.limit) || 25 });
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Post('yard-sales/drafts')
  async createYardSaleDraft(@Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardSalesService.createDraft(body, user, scope);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-sales/:id')
  async getYardSale(@Param('id') id: string, @Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    return this.yardSalesService.getSale(id, await this.operationsService.inventoryScope(user, divisionId || 'all'));
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Post('yard-sales/:id/confirm')
  async confirmYardSale(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.yardSalesService.confirmSale(id, body, user, await this.operationsService.inventoryScope(user, String(body.divisionId || 'all')));
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-sales/:id/cancel')
  async cancelYardSaleDraft(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.yardSalesService.cancelDraft(id, body, user, await this.operationsService.inventoryScope(user, String(body.divisionId || 'all')));
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Post('yard-sales/:id/reverse')
  async reverseYardSale(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.yardSalesService.reverseSale(id, body, user, await this.operationsService.inventoryScope(user, String(body.divisionId || 'all')));
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-sale-payments')
  async listYardSalePayments(@Query() query: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, query.divisionId || 'all');
    return this.yardSalesService.listPayments(scope, { ...query, page: Number(query.page) || 1, limit: Number(query.limit) || 25 });
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-sale-payments/:id')
  async getYardSalePayment(@Param('id') id: string, @Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, divisionId || 'all');
    return this.yardSalesService.getPayment(id, scope);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-sale-payments')
  async recordYardSalePayment(@Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardSalesService.recordPayment(body, user, scope);
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Patch('yard-sale-payments/:id/reconcile')
  async reconcileYardSalePayment(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardSalesService.reconcilePayment(id, body, user, scope);
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Patch('yard-sale-payments/:id/reverse')
  async reverseYardSalePayment(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardSalesService.reversePayment(id, body, user, scope);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-stock-movements/history')
  async getYardStockMovementHistory(@Query() query: { divisionId?: string; page?: string; limit?: string; q?: string; movementType?: string }, @CurrentUser() user: any) {
    return this.yardInventoryService.listMovements(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), {
      page: Number(query.page) || 1, limit: Number(query.limit) || 25, q: query.q, movementType: query.movementType,
    });
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-stock-movements')
  async getYardStockMovements(@Query('divisionId') location: string, @CurrentUser() user: any) {
    return this.operationsService.getYardStockMovements(await this.operationsService.inventoryScope(user, location || 'all'));
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yards')
  async getYards(@Query('divisionId') location: string, @CurrentUser() user: any) {
    return this.yardInventoryService.listYards(await this.operationsService.inventoryScope(user, location || 'all'));
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yards')
  async createYard(@Body() body: any, @CurrentUser() user: any) {
    await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardInventoryService.createYard(body, user);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Patch('yards/:id')
  async updateYard(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    const yard = await this.yardInventoryService.listYards(await this.operationsService.inventoryScope(user));
    if (!yard.some((entry: any) => String(entry._id) === id)) throw new NotFoundException('Yard not found in your Service Location.');
    return this.yardInventoryService.updateYard(id, body, user);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-bins')
  async getYardBins(@Query('divisionId') location: string, @Query('yardId') yardId: string, @CurrentUser() user: any) {
    return this.yardInventoryService.listBins(await this.operationsService.inventoryScope(user, location || 'all'), yardId);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-bins')
  async createYardBin(@Body() body: any, @CurrentUser() user: any) {
    await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardInventoryService.createBin(body, user);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Patch('yard-bins/:id')
  async updateYardBin(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    const bins = await this.yardInventoryService.listBins(await this.operationsService.inventoryScope(user));
    if (!bins.some((bin: any) => String(bin._id) === id)) throw new NotFoundException('Bin not found in your Service Location.');
    return this.yardInventoryService.updateBin(id, body, user);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('inventory-dashboard')
  async getInventoryDashboard(@Query() query: any, @CurrentUser() user: any) {
    return this.yardInventoryService.dashboard(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), query);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('inventory-valuation')
  async getInventoryValuation(@Query() query: any, @CurrentUser() user: any) {
    return this.yardInventoryService.valuation(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), query);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('inventory-movement-report')
  async getInventoryMovementReport(@Query() query: any, @CurrentUser() user: any) {
    return this.yardInventoryService.movementReport(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), query);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('inventory-detail-report')
  async getInventoryDetailReport(@Query() query: any, @CurrentUser() user: any) {
    return this.yardInventoryService.detailedInventoryReport(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), query);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('inventory-detail-report/export.csv')
  async exportInventoryDetailReport(@Query() query: any, @CurrentUser() user: any, @Res() response: Response) {
    const scope = await this.operationsService.inventoryScope(user, query.divisionId || 'all');
    const csv = await this.yardInventoryService.inventoryReportCsv(scope, query);
    const dataset = String(query.dataset || 'stock').replace(/[^a-z]/gi, '').toLowerCase();
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="yard-inventory-${dataset}.csv"`);
    response.send(`\uFEFF${csv}`);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('inventory-opening-baseline')
  async getInventoryOpeningBaseline(@Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    if (!divisionId || divisionId === 'all') throw new BadRequestException('Select one Service Location to view its opening baseline.');
    return this.yardInventoryService.getOpeningBaseline(divisionId, await this.operationsService.inventoryScope(user, divisionId));
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('inventory-opening-baseline')
  async createInventoryOpeningBaseline(@Body() body: any, @CurrentUser() user: any) {
    if (!body.divisionId || body.divisionId === 'all') throw new BadRequestException('Select one Service Location before certifying an opening baseline.');
    return this.yardInventoryService.createOpeningBaseline(body, user, await this.operationsService.inventoryScope(user, String(body.divisionId)));
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER] })
  @Get('yard-count-assignees')
  async getYardCountAssignees(@Query('divisionId') divisionId: string, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, divisionId || 'all');
    if (!divisionId || divisionId === 'all') throw new BadRequestException('Select one Service Location to list count assignees.');
    return this.yardInventoryService.listCountAssignees(divisionId, scope);
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-processing-batches')
  async getYardProcessingBatches(@Query() query: any, @CurrentUser() user: any) {
    return this.yardInventoryService.listProcessingBatches(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), query);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-processing-batches')
  async createYardProcessingBatch(@Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardInventoryService.createProcessingBatch(body, user, scope);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-stock-movements')
  async applyYardStockMovement(@Body() body: any, @CurrentUser() user: any) {
    await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardInventoryService.applyMovement(body, user);
  }

  // --- Yard Reconciliations ---
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-reconciliations')
  async getYardReconciliations(@Query('divisionId') location: string, @CurrentUser() user: any) {
    return this.operationsService.getYardReconciliations(await this.operationsService.inventoryScope(user, location || 'all'));
  }

  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-count-sessions')
  async listYardCountSessions(@Query() query: any, @CurrentUser() user: any) {
    return this.yardInventoryService.listCountSessions(await this.operationsService.inventoryScope(user, query.divisionId || 'all'), query);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-count-sessions')
  async createYardCountSession(@Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardInventoryService.createCountSession(body, user, scope);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Patch('yard-count-sessions/:id/submit')
  async submitYardCountSession(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardInventoryService.submitCountSession(id, body, user, scope);
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Patch('yard-count-sessions/:id/approve')
  async approveYardCountSession(@Param('id') id: string, @Body('reason') reason: string, @Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardInventoryService.approveCountSession(id, reason, user, scope);
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Patch('yard-count-sessions/:id/reject')
  async rejectYardCountSession(@Param('id') id: string, @Body('reason') reason: string, @Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardInventoryService.rejectCountSession(id, reason, user, scope);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-count-sessions/:id/finalize')
  async finalizeYardCountSession(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    const scope = await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.yardInventoryService.finalizeCountSession(id, user, scope);
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Patch('yard-reconciliations/:id/sign-off')
  async signOffReconciliation(
    @Param('id') id: string,
    @Body('notes') notes: string | undefined,
    @CurrentUser() user: any) {
    return this.operationsService.signOffReconciliation(id, notes, user);
  }

  // --- Cash Floats ---
  @StaffAccess({ read: ALL_STAFF })
  @Get('cash-floats')
  async getCashFloats(@Query('date') date?: string) {
    return this.operationsService.getCashFloats(date);
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Post('cash-floats/issue')
  async issueCashFloat(@Body() body: any, @CurrentUser() user: any) {
    return this.operationsService.issueCashFloat({
      ...body,
      issuedByAdmin: user?.name || user?.email || 'Operations Admin',
    });
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Patch('cash-floats/:id/settle')
  async settleCashFloat(
    @Param('id') id: string,
    @Body() body: { actualPhysicalCashReturnedRupees: number; auditNotes?: string },
  ) {
    return this.operationsService.settleCashFloat(id, body);
  }

  // --- Yard Stock ---
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('yard-stock')
  async getYardStock(@Query('divisionId') location: string, @CurrentUser() user: any) {
    return this.operationsService.getYardStock(await this.operationsService.inventoryScope(user, location || 'all'));
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('yard-stock')
  async createOrUpdateYardStock(@Body() body: any, @CurrentUser() user: any) {
    await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.operationsService.createOrUpdateYardStock(body);
  }

  // --- Outward Dispatches ---
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] })
  @Get('outward-dispatches')
  async getOutwardDispatches(@Query('divisionId') location: string, @CurrentUser() user: any) {
    return this.operationsService.getOutwardDispatches(await this.operationsService.inventoryScope(user, location || 'all'));
  }

  @StaffAccess({ write: [StaffRole.YARD_MANAGER] })
  @Post('outward-dispatches')
  async createOutwardDispatch(@Body() body: any, @CurrentUser() user: any) {
    await this.operationsService.inventoryScope(user, String(body.divisionId || 'all'));
    return this.operationsService.createOutwardDispatch({
      ...body,
      authorizedBy: user?.name || user?.email || 'Yard In-charge',
    });
  }

  // --- Workforce Employees & KYC ---
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('employees')
  async getEmployees() {
    return this.operationsService.getEmployees();
  }

  @Patch('employees/:id/kyc')
  async updateKycStatus(
    @Param('id') id: string,
    @Body('status') status: string,
  ) {
    return this.operationsService.updateKycStatus(id, status);
  }

  // --- Unit Economics & P&L ---
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('unit-economics-pnl')
  async getUnitEconomicsAndPnL(@Query('timeWindow') timeWindow?: string) {
    return this.operationsService.getUnitEconomicsAndPnL(timeWindow);
  }

  // --- Fraud Sentinel Alerts ---
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  @Get('fraud-alerts')
  async getFraudAlerts() {
    return this.operationsService.getFraudAlerts();
  }

  @StaffAccess({ write: [StaffRole.ACCOUNTANT] })
  @Patch('fraud-alerts/:id')
  async updateFraudAlertStatus(
    @Param('id') id: string,
    @Body('status') status: string,
    @Body('notes') notes?: string,
  ) {
    return this.operationsService.updateFraudAlertStatus(id, status, notes);
  }
}
