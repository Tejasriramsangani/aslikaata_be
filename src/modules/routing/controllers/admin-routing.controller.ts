import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, ALL_STAFF } from '../../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { DivisionService } from '../services/division.service.js';
import { VehicleService } from '../services/vehicle.service.js';
import { RouteScheduleService } from '../services/route-schedule.service.js';
import { HolidayService } from '../services/holiday.service.js';
import { RouteRunsService } from '../services/route-runs.service.js';
import { AppSettingsService } from '../services/app-settings.service.js';
import { OrderClassificationService } from '../services/order-classification.service.js';
import { AvailabilityService } from '../services/availability.service.js';
import { CatalogService } from '../../catalog/catalog.service.js';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Pickup, PickupDocument } from '../../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../../pickups/schemas/pickup-status.enum.js';

@Controller(['admin', 'api/v1/admin'])
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@StaffAccess({ read: ALL_STAFF, write: [StaffRole.DISPATCHER] })
export class AdminRoutingController {
  constructor(
    private readonly divisionService: DivisionService,
    private readonly vehicleService: VehicleService,
    private readonly routeScheduleService: RouteScheduleService,
    private readonly holidayService: HolidayService,
    private readonly routeRunsService: RouteRunsService,
    private readonly appSettingsService: AppSettingsService,
    private readonly classificationService: OrderClassificationService,
    private readonly availabilityService: AvailabilityService,
    private readonly catalogService: CatalogService,
    @InjectModel(Pickup.name)
    private readonly pickupModel: Model<PickupDocument>,
  ) {}

  @Get('employees/:id/availability')
  async employeeAvailability(
    @Param('id') employeeProfileId: string,
    @Query('date') date: string,
    @Query('excludePickupId') excludePickupId?: string,
  ) {
    if (!date) throw new BadRequestException('Date is required.');
    return this.availabilityService.getEmployeeAvailability(employeeProfileId, date, excludePickupId);
  }

  // --- Order Rules & Bulk Limit (Section 2 & 9) ---
  @Get('order-rules')
  async getOrderRules() {
    const rules = await this.appSettingsService.getOrderRules();
    const weightRanges = await this.catalogService.listWeightRanges(false);

    const formattedRanges = weightRanges.map((w: any) => ({
      id: w._id.toString(),
      name: w.name,
      displayLabel: w.displayLabel,
      minGrams: w.minGrams,
      maxGrams: w.maxGrams,
    }));

    const preview = this.classificationService.previewClassification(
      rules.bulkLimitKg,
      formattedRanges,
    );

    return {
      rules,
      rangesPreview: preview,
    };
  }

  @Put('order-rules')
  async updateOrderRules(
    @Body()
    body: {
      bulkLimitKg?: number;
      routeFinalizeHoursBefore?: number;
      autoAssignRetryMinutes?: number;
      maxPickupsPerEmployeeSlot?: number;
    },
  ) {
    return this.appSettingsService.updateOrderRules(body);
  }

  // --- Divisions CRUD (Section 5 & 9) ---
  @Get('scheduling/working-days')
  async getPickupWorkingDays() {
    return { days: await this.appSettingsService.getWorkingDays() };
  }

  @Put('scheduling/working-days')
  async updatePickupWorkingDays(@Body() body: { days?: unknown }) {
    return { days: await this.appSettingsService.updateWorkingDays(body?.days) };
  }

  @Get('divisions')
  async listDivisions() {
    return this.divisionService.findAll();
  }

  @Post('divisions')
  async createDivision(
    @CurrentUser() actor: { userId: string; staffRole?: string },
    @Body()
    body: {
      name: string;
      code: string;
      pincodes?: string[];
      boundary?: any;
      isActive?: boolean;
    },
  ) {
    if (!body.name || !body.code) {
      throw new BadRequestException('Name and code are required for division');
    }
    return this.divisionService.create(body, actor);
  }

  @Put('divisions/:id')
  async updateDivision(@Param('id') id: string, @Body() body: any, @CurrentUser() actor: { userId: string; staffRole?: string }) {
    return this.divisionService.update(id, body, actor);
  }

  @Post('divisions/:id/operational-owner')
  @StaffAccess({ write: [] })
  async mapLegacyDivisionOperationalOwner(
    @Param('id') id: string,
    @Body() body: { canonicalDivisionId?: string; reason?: string },
    @CurrentUser() actor: { userId: string; staffRole?: string },
  ) {
    return this.divisionService.mapLegacyOperationalOwner(id, {
      canonicalDivisionId: String(body?.canonicalDivisionId || ''),
      reason: String(body?.reason || ''),
    }, actor);
  }

  @Delete('divisions/:id')
  async deleteDivision(@Param('id') id: string) {
    return this.divisionService.delete(id);
  }

  // --- Vehicles CRUD (Section 5 & 9) ---
  @Get('vehicles')
  @StaffAccess({ read: [StaffRole.ADMIN, ...ALL_STAFF] })
  async listVehicles() {
    return this.vehicleService.findAll();
  }

  @Post('vehicles')
  async createVehicle(
    @Body()
    body: {
      registrationNumber: string;
      name: string;
      vehicleType: string;
      capacityKg: number;
      maxStops: number;
      defaultEmployeeId?: string;
    },
  ) {
    return this.vehicleService.create(body);
  }

  @Put('vehicles/:id')
  async updateVehicle(@Param('id') id: string, @Body() body: any) {
    return this.vehicleService.update(id, body);
  }

  @Delete('vehicles/:id')
  async deleteVehicle(@Param('id') id: string) {
    return this.vehicleService.delete(id);
  }

  // --- Route Schedules CRUD (Section 5 & 9) ---
  @Get('route-schedules')
  async listRouteSchedules() {
    return this.routeScheduleService.findAll();
  }

  @Post('route-schedules')
  async createRouteSchedule(@Body() body: any) {
    return this.routeScheduleService.create(body);
  }

  @Put('route-schedules/:id')
  async updateRouteSchedule(@Param('id') id: string, @Body() body: any) {
    return this.routeScheduleService.update(id, body);
  }

  @Delete('route-schedules/:id')
  async deleteRouteSchedule(@Param('id') id: string) {
    return this.routeScheduleService.delete(id);
  }

  // --- Holidays CRUD & Preview (Section 5 & 9) ---
  @Get('holidays')
  async listHolidays() {
    return this.holidayService.findAll();
  }

  @Post('holidays/preview')
  async previewHoliday(@Body() body: any) {
    if (!body.date) {
      throw new BadRequestException('Date is required for preview');
    }
    return this.holidayService.previewHoliday(body);
  }

  @Post('holidays')
  async createHoliday(@Body() body: any, @CurrentUser() user: any) {
    if (!body.date || !body.name) {
      throw new BadRequestException('Date and name are required for holiday');
    }
    return this.holidayService.createHoliday(body, user?._id?.toString());
  }

  @Delete('holidays/:id')
  async deleteHoliday(@Param('id') id: string) {
    return this.holidayService.delete(id);
  }

  // --- Route Runs (Section 5, 8 & 9) ---
  @Get('route-runs')
  async listRouteRuns(@Query('date') date: string) {
    const targetDate = date || new Date().toISOString().split('T')[0];
    return this.routeRunsService.findRunsByDate(targetDate);
  }

  @Post('route-runs/generate')
  async generateRuns() {
    return this.routeRunsService.generateRunsForNext14Days();
  }

  @Post('route-runs/finalize')
  async finalizeRuns(@Query('date') date: string) {
    const targetDate = date || new Date().toISOString().split('T')[0];
    return this.routeRunsService.finalizeRunsForDate(targetDate);
  }

  @Patch('route-runs/:id')
  async patchRouteRun(@Param('id') id: string, @Body() body: any) {
    return this.routeRunsService.patchRun(id, body);
  }

  // --- Daily Dispatch Operations (Phase P3) ---
  @Get('dispatch/daily-summary')
  async getDailyDispatchSummary(@Query('date') date?: string) {
    const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return this.availabilityService.getDailyDispatchSummary(targetDate);
  }

  @Get('dispatch/workload')
  async getEmployeeWorkloads(@Query('date') date?: string) {
    const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return this.availabilityService.getEmployeeWorkloads(targetDate);
  }

  @Get('dispatch/daily-pickups')
  async getDailyPickups(
    @Query('date') date?: string,
    @Query('status') status?: string,
    @Query('timeSlotId') timeSlotId?: string,
    @Query('employeeId') employeeId?: string,
    @Query('q') q?: string,
    @Query('includeOverdue') includeOverdue?: string,
  ) {
    const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return this.availabilityService.getDailyPickups({
      date: targetDate,
      status,
      timeSlotId,
      employeeId,
      q: q?.trim(),
      includeOverdue: includeOverdue === 'true',
    });
  }

  // --- Route Planning & Fleet Dispatch (Phase P4) ---
  @Get('dispatch/employee-route')
  async getEmployeeDailyRoute(
    @Query('employeeId') employeeId: string,
    @Query('date') date?: string,
  ) {
    if (!employeeId) throw new BadRequestException('Employee ID is required.');
    const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return this.routeRunsService.getEmployeeDailyRoute(employeeId, targetDate);
  }

  @Post('dispatch/employee-route/sequence')
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  async updateEmployeeRouteSequence(
    @Body() body: { employeeId: string; date: string; pickupIds: string[]; reason?: string },
    @CurrentUser() admin: any,
  ) {
    if (!body?.employeeId || !body?.date || !Array.isArray(body?.pickupIds)) {
      throw new BadRequestException('employeeId, date and pickupIds are required.');
    }
    return this.routeRunsService.updateEmployeeRouteSequence(
      body.employeeId,
      body.date,
      body.pickupIds,
      admin?.userId,
      body.reason,
    );
  }

  @Get('dispatch/fleet')
  async getFleetSummary(@Query('date') date?: string) {
    const targetDate = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return this.routeRunsService.getFleetSummary(targetDate);
  }

  // --- Unassigned Queue (Section 4, 8 & 9) ---
  // Pending customer requests awaiting admin accept + manual employee assign.
  @Get('pickups/unassigned')
  async getUnassignedQueue(@Query('date') date?: string) {
    const filter: any = {
      status: { $in: [PickupStatus.REQUESTED, PickupStatus.SCHEDULED] },
      $or: [
        { unassigned: true },
        { needsAdminReview: true },
        { 'assignment.employeeProfileId': { $exists: false } },
        // `null` also matches a missing field. Do not query '' here: the field is an
        // ObjectId, so Mongoose throws a CastError and the whole queue request fails.
        { 'assignment.employeeProfileId': null },
      ],
    };
    if (date) {
      filter.scheduledDate = date;
    }
    return this.pickupModel
      .find(filter)
      .populate('categories')
      .sort({ scheduledDate: 1, createdAt: -1 });
  }

  // --- Assigned Queue for Reassignment (Phase P2) ---
  @Get('pickups/assigned')
  async getAssignedQueue(@Query('date') date?: string) {
    const filter: any = {
      status: PickupStatus.ASSIGNED,
      'assignment.employeeProfileId': { $exists: true, $ne: null },
    };
    if (date) {
      filter.scheduledDate = date;
    }
    return this.pickupModel
      .find(filter)
      .populate('categories')
      .sort({ scheduledDate: 1, createdAt: -1 });
  }
}
