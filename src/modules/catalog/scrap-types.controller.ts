import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard, Public } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { ScrapTypesService } from './scrap-types.service.js';
import {
  ArchiveScrapTypeDto,
  CreateScrapTypeDto,
  ReorderScrapTypesDto,
  UpdateScrapTypeDto,
  UpdateScrapTypeStatusDto,
} from './dto/scrap-type.dto.js';

@Controller('api/v1')
export class ScrapTypesController {
  constructor(private readonly scrapTypesService: ScrapTypesService) {}

  @Public()
  @Get('catalog/scrap-types')
  listCustomerScrapTypes() {
    return this.scrapTypesService.listActiveCustomerScrapTypes();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/catalog/scrap-types')
  listAdminScrapTypes(
    @Query('q') q?: string,
    @Query('status') status?: string,
  ) {
    return this.scrapTypesService.listAdminScrapTypes({ q, status });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/catalog/scrap-types/:id')
  getAdminScrapType(@Param('id') id: string) {
    return this.scrapTypesService.getAdminScrapType(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/scrap-types')
  createScrapType(
    @Body() dto: CreateScrapTypeDto,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    return this.scrapTypesService.createScrapType(dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch('admin/catalog/scrap-types/:id')
  updateScrapType(
    @Param('id') id: string,
    @Body() dto: UpdateScrapTypeDto,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    return this.scrapTypesService.updateScrapType(id, dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch('admin/catalog/scrap-types/:id/status')
  setScrapTypeStatus(
    @Param('id') id: string,
    @Body() dto: UpdateScrapTypeStatusDto,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    return this.scrapTypesService.setScrapTypeStatus(id, dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch('admin/catalog/scrap-types/:id/archive')
  setScrapTypeArchived(
    @Param('id') id: string,
    @Body() dto: ArchiveScrapTypeDto,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    return this.scrapTypesService.setScrapTypeArchived(id, dto, admin.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/catalog/scrap-types/reorder')
  reorderScrapTypes(
    @Body() dto: ReorderScrapTypesDto,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    return this.scrapTypesService.reorderScrapTypes(dto, admin.userId);
  }
}
