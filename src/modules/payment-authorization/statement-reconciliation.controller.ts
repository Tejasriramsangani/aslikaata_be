import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { StatementReconciliationService } from './statement-reconciliation.service.js';

@Controller('api/v1/admin/reconciliation')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminStatementReconciliationController {
  constructor(private readonly reconciliation: StatementReconciliationService) {}

  @Get('overview')
  getOverview(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string) {
    return this.reconciliation.getOverview(user, divisionId);
  }

  @Get('sources')
  listSources(@CurrentUser() user: CurrentUserPayload) {
    return this.reconciliation.listSources(user);
  }

  @Post('sources')
  registerSource(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.reconciliation.registerSource(user, body);
  }

  @Post('imports/csv')
  @HttpCode(200)
  importCsv(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.reconciliation.importCanonicalCsv(user, {
      ...body,
      requestedPeriodFrom: new Date(body.requestedPeriodFrom),
      requestedPeriodTo: new Date(body.requestedPeriodTo),
      returnedPeriodFrom: body.returnedPeriodFrom ? new Date(body.returnedPeriodFrom) : undefined,
      returnedPeriodTo: body.returnedPeriodTo ? new Date(body.returnedPeriodTo) : undefined,
    });
  }

  @Post('imports/:batchId/verify')
  @HttpCode(200)
  verifyImport(
    @CurrentUser() user: CurrentUserPayload,
    @Param('batchId') batchId: string,
    @Body() body: { approved: boolean; reason: string },
  ) {
    return this.reconciliation.verifyImportBatch(user, batchId, Boolean(body.approved), body.reason);
  }

  @Post('runs')
  @HttpCode(200)
  runReconciliation(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.reconciliation.runReconciliation(user, {
      ...body,
      periodFrom: new Date(body.periodFrom),
      periodTo: new Date(body.periodTo),
    });
  }

  @Get('transactions')
  listTransactions(
    @CurrentUser() user: CurrentUserPayload,
    @Query('sourceId') sourceId?: string,
    @Query('status') status?: string,
    @Query('classification') classification?: string,
    @Query('divisionId') divisionId?: string,
  ) {
    return this.reconciliation.listTransactions(user, { sourceId, status, classification, divisionId });
  }

  @Get('transactions/:transactionId')
  getTransactionDetails(
    @CurrentUser() user: CurrentUserPayload,
    @Param('transactionId') transactionId: string,
    @Query('divisionId') divisionId?: string,
  ) {
    return this.reconciliation.getTransactionDetails(user, transactionId, divisionId);
  }

  @Post('matches/propose')
  @HttpCode(200)
  proposeManualMatch(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.reconciliation.proposeManualMatch(user, body);
  }

  @Post('matches/:matchId/approve')
  @HttpCode(200)
  approveManualMatch(
    @CurrentUser() user: CurrentUserPayload,
    @Param('matchId') matchId: string,
    @Body() body: { expectedProposalHash?: string },
  ) {
    return this.reconciliation.approveManualMatch(user, matchId, body?.expectedProposalHash);
  }

  @Post('matches/:matchId/reject')
  @HttpCode(200)
  rejectManualMatch(
    @CurrentUser() user: CurrentUserPayload,
    @Param('matchId') matchId: string,
    @Body() body: { reason: string },
  ) {
    return this.reconciliation.rejectManualMatch(user, matchId, body.reason);
  }

  @Post('periods/close')
  @HttpCode(200)
  closePeriod(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.reconciliation.closePeriod(user, {
      ...body,
      periodFrom: new Date(body.periodFrom),
      periodTo: new Date(body.periodTo),
    });
  }

  @Get('export/csv')
  exportCsv(@CurrentUser() user: CurrentUserPayload, @Query('divisionId') divisionId?: string) {
    return this.reconciliation.exportReconciliationCsv(user, divisionId);
  }
}
