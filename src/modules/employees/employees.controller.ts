import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { EmployeesService } from './employees.service.js';
import {
  CreateEmployeeProfileDto,
  UploadEmployeeDocumentDto,
  ReviewDocumentDto,
  ReviewEmployeeStatusDto,
  SetDutyDto,
  ConfirmEmployeePhotoDto,
} from './dto/employee.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { YardInventoryService } from '../operations/yard-inventory.service.js';

@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService, private readonly yardInventoryService: YardInventoryService) {}

  // --- Employee Self Endpoints ---

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/profile')
  async createOrUpdateProfile(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: CreateEmployeeProfileDto,
  ) {
    return this.employeesService.createOrUpdateProfile(user.userId, dto);
  }

  @Roles(UserRole.EMPLOYEE)
  @Get('employee/profile')
  async getProfile(@CurrentUser() user: CurrentUserPayload) {
    return this.employeesService.getMyProfile(user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/profile/photo/authorize')
  async authorizeProfilePhoto(@CurrentUser() user: CurrentUserPayload) {
    return this.employeesService.authorizeProfilePhoto(user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/profile/photo/confirm')
  async confirmProfilePhoto(@CurrentUser() user: CurrentUserPayload, @Body() response: ConfirmEmployeePhotoDto) {
    return this.employeesService.confirmProfilePhoto(user.userId, response);
  }

  /** The Duty ON / OFF switch in the employee app header. */
  @Roles(UserRole.EMPLOYEE)
  @Put('employee/duty')
  async setDuty(@CurrentUser() user: CurrentUserPayload, @Body() dto: SetDutyDto) {
    return this.employeesService.setDuty(user.userId, dto.onDuty);
  }

  @Roles(UserRole.EMPLOYEE)
  @Post('employee/documents')
  async uploadDocument(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: UploadEmployeeDocumentDto,
  ) {
    return this.employeesService.uploadDocument(user.userId, dto);
  }

  @Roles(UserRole.EMPLOYEE)
  @Get('employee/documents')
  async getMyDocuments(@CurrentUser() user: CurrentUserPayload) {
    return this.employeesService.getMyDocuments(user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Get('employee/yard-count-sessions')
  async getMyYardCountSessions(@CurrentUser() user: CurrentUserPayload) {
    return this.yardInventoryService.listAssignedCountSessions(user.userId);
  }

  @Roles(UserRole.EMPLOYEE)
  @Patch('employee/yard-count-sessions/:id/submit')
  async submitAssignedYardCount(@Param('id') id: string, @Body() body: any, @CurrentUser() user: CurrentUserPayload) {
    return this.yardInventoryService.submitCountSession(id, body, { userId: user.userId, staffRole: 'EMPLOYEE' }, {});
  }

  // --- Admin KYC & Management Endpoints ---

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.ADMIN, StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('admin/employees/directory')
  async employeeDirectory(
    @CurrentUser() user: CurrentUserPayload,
    @Query() query: {
      divisionId?: string;
      page?: string;
      limit?: string;
      q?: string;
      accountStatus?: string;
      employeeStatus?: string;
      role?: string;
      duty?: string;
      sort?: string;
    },
  ) {
    return this.employeesService.employeeDirectory(query, user);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('admin/employees/:id/overview')
  async employeeOverview(@Param('id') profileId: string, @CurrentUser() user: CurrentUserPayload) {
    return this.employeesService.employeeOverview(profileId, user.staffRole === StaffRole.SUPER_ADMIN);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('admin/employees/:id/performance')
  async employeePerformance(@Param('id') profileId: string) {
    return this.employeesService.employeePerformance(profileId);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('admin/employees/:id/pickups')
  async employeePickups(
    @Param('id') profileId: string,
    @Query() query: { page?: string; limit?: string; q?: string; status?: string; from?: string; to?: string; sort?: string },
    @CurrentUser() user: CurrentUserPayload,
  ) {
    const financial = user.staffRole === StaffRole.SUPER_ADMIN || user.staffRole === StaffRole.ACCOUNTANT;
    return this.employeesService.employeePickupHistory(profileId, query, financial);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('admin/employees/:id/activity')
  async employeeActivity(@Param('id') profileId: string, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.employeesService.employeeActivity(profileId, page, limit);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('admin/employees/:id/assignments')
  async employeeAssignments(
    @Param('id') profileId: string,
    @Query() query: { page?: string; limit?: string; eventPage?: string; q?: string; view?: string },
  ) {
    return this.employeesService.employeeAssignments(profileId, query);
  }

  @Roles(UserRole.ADMIN)
  @StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT] })
  @Get('admin/employees')
  async listAllEmployees(@Query('status') status?: string) {
    return this.employeesService.listAllEmployees(status);
  }

  @Roles(UserRole.ADMIN)
  @Get('admin/employees/pending-kyc')
  async listPendingKyc() {
    return this.employeesService.listPendingKyc();
  }

  @Roles(UserRole.ADMIN)
  @Get('admin/employees/:id/documents')
  async getEmployeeDocuments(
    @Param('id') profileId: string,
    @CurrentUser() admin: CurrentUserPayload,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress;
    return this.employeesService.getEmployeeDocumentsForAdmin(profileId, admin.userId, ip);
  }

  @Roles(UserRole.ADMIN)
  @Post('admin/employees/documents/:docId/review')
  async reviewDocument(
    @Param('docId') docId: string,
    @CurrentUser() admin: CurrentUserPayload,
    @Body() dto: ReviewDocumentDto,
  ) {
    return this.employeesService.reviewDocument(docId, admin.userId, dto);
  }

  @Roles(UserRole.ADMIN)
  @Post('admin/employees/:id/approve')
  async approveEmployee(
    @Param('id') profileId: string,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    return this.employeesService.approveEmployee(profileId, admin.userId);
  }

  @Roles(UserRole.ADMIN)
  @Post('admin/employees/:id/status')
  async setStatus(
    @Param('id') profileId: string,
    @CurrentUser() admin: CurrentUserPayload,
    @Body() dto: ReviewEmployeeStatusDto,
  ) {
    return this.employeesService.setEmployeeStatus(profileId, admin.userId, dto);
  }
}
