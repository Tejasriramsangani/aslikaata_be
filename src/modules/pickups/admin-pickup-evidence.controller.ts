import { Body, Controller, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { ALL_STAFF, StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { AdminPickupEvidenceService } from './admin-pickup-evidence.service.js';

@Controller('api/v1/admin/pickups')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminPickupEvidenceController {
  constructor(private readonly evidenceService: AdminPickupEvidenceService) {}

  @StaffAccess({ read: ALL_STAFF })
  @Get('evidence')
  async listPickupEvidence(
    @CurrentUser() user: CurrentUserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('evidenceStatus') evidenceStatus?: string,
    @Query('customerPhotos') customerPhotos?: 'has' | 'none',
    @Query('employeeProfileId') employeeProfileId?: string,
    @Query('capturingEmployeeId') capturingEmployeeId?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortDirection') sortDirection?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('divisionId') divisionId?: string,
  ) {
    return this.evidenceService.listPickupEvidence(user, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      q,
      status,
      evidenceStatus,
      customerPhotos,
      employeeProfileId,
      capturingEmployeeId,
      sortBy,
      sortDirection,
      dateFrom,
      dateTo,
      divisionId,
    });
  }

  @StaffAccess({ read: ALL_STAFF })
  @Get('evidence/batch')
  async getPickupEvidenceBatch(
    @CurrentUser() user: CurrentUserPayload,
    @Query('pickupIds') pickupIds?: string,
  ) {
    return this.evidenceService.getPickupEvidenceBatch(pickupIds?.split(',') || [], user);
  }

  @StaffAccess({ read: ALL_STAFF })
  @Get('evidence/employees')
  async getEmployeeEvidenceSummary(
    @CurrentUser() user: CurrentUserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('divisionId') divisionId?: string,
  ) {
    return this.evidenceService.getEmployeeEvidenceSummary(user, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      dateFrom,
      dateTo,
      divisionId,
    });
  }

  @StaffAccess({ read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('evidence/export')
  async exportPickupEvidenceCsv(
    @CurrentUser() user: CurrentUserPayload,
    @Res() response: Response,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('evidenceStatus') evidenceStatus?: string,
    @Query('customerPhotos') customerPhotos?: 'has' | 'none',
    @Query('employeeProfileId') employeeProfileId?: string,
    @Query('capturingEmployeeId') capturingEmployeeId?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortDirection') sortDirection?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('divisionId') divisionId?: string,
  ) {
    const rows = this.evidenceService.streamPickupEvidenceCsv(user, {
      q,
      status,
      evidenceStatus,
      customerPhotos,
      employeeProfileId,
      capturingEmployeeId,
      sortBy,
      sortDirection,
      dateFrom,
      dateTo,
      divisionId,
    });
    const iterator = rows[Symbol.asyncIterator]();
    // Resolve authorization and execute the query before sending CSV headers.
    const header = await iterator.next();
    const firstRow = await iterator.next();
    response
      .status(200)
      .setHeader('Content-Type', 'text/csv; charset=utf-8')
      .setHeader('Content-Disposition', 'attachment; filename="pickup-evidence-report.csv"')
      .setHeader('Cache-Control', 'private, no-store');
    const writeChunk = async (value: string): Promise<boolean> => {
      if (response.destroyed) return false;
      if (response.write(value)) return true;
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          response.off('drain', onDrain);
          response.off('close', onClose);
          response.off('error', onError);
        };
        const onDrain = () => { cleanup(); resolve(); };
        const onClose = () => { cleanup(); resolve(); };
        const onError = (error: Error) => { cleanup(); reject(error); };
        response.once('drain', onDrain);
        response.once('close', onClose);
        response.once('error', onError);
      });
      return !response.destroyed;
    };
    try {
      for (const chunk of [header, firstRow]) {
        if (!chunk.done && !(await writeChunk(chunk.value))) break;
      }
      for (;;) {
        if (response.destroyed) break;
        const chunk = await iterator.next();
        if (chunk.done) break;
        if (!(await writeChunk(chunk.value))) break;
      }
      if (!response.destroyed) response.end();
    } catch (error) {
      if (response.headersSent) response.destroy(error instanceof Error ? error : new Error('Evidence export failed.'));
      else throw error;
    } finally {
      await iterator.return?.(undefined);
    }
  }

  @StaffAccess({ read: ALL_STAFF })
  @Get(':pickupId/evidence/summary')
  async getPickupEvidenceSummary(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string) {
    return this.evidenceService.getPickupEvidenceSummary(pickupId, user);
  }

  @StaffAccess({ read: ALL_STAFF })
  @Get(':pickupId/evidence/customer-photos')
  async getCustomerPhotos(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string) {
    return this.evidenceService.getCustomerPhotos(pickupId, user);
  }

  @StaffAccess({ read: ALL_STAFF })
  @Get(':pickupId/evidence/employee-photos')
  async getEmployeePhotos(@CurrentUser() user: CurrentUserPayload, @Param('pickupId') pickupId: string) {
    return this.evidenceService.getEmployeeLineEvidence(pickupId, user);
  }

  @StaffAccess({ read: ALL_STAFF })
  @Get(':pickupId/evidence/timeline')
  async getEvidenceTimeline(
    @CurrentUser() user: CurrentUserPayload,
    @Param('pickupId') pickupId: string,
    @Query('category') category?: string,
  ) {
    return this.evidenceService.getEvidenceTimeline(pickupId, user, category || 'ALL');
  }

  @StaffAccess({ read: ALL_STAFF })
  @Get(':pickupId/evidence/:evidenceId/media')
  async getEmployeeEvidenceMedia(
    @CurrentUser() user: CurrentUserPayload,
    @Param('pickupId') pickupId: string,
    @Param('evidenceId') evidenceId: string,
    @Res() response: Response,
  ) {
    const media = await this.evidenceService.getEmployeeEvidenceMedia(pickupId, evidenceId, user);
    response.status(200).type(media.contentType).set('Cache-Control', 'private, no-store').send(media.bytes);
  }

  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  @Post(':pickupId/evidence/reviews')
  async recordEvidenceReview(
    @CurrentUser() user: CurrentUserPayload,
    @Param('pickupId') pickupId: string,
    @Body() body: { exceptionCode: string; outcome: 'REVIEWED' | 'INVESTIGATING' | 'RESOLVED_NO_ACTION'; notes: string },
  ) {
    return this.evidenceService.recordEvidenceReview(pickupId, user, body);
  }
}
