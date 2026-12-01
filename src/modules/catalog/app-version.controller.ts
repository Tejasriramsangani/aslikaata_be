import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppSetting, AppSettingDocument } from '../routing/schemas/app-setting.schema.js';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { JwtAuthGuard, Public } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';

export interface AppVersionConfig {
  appKey: 'customer' | 'employee';
  applicationId: string;
  platform: 'android';
  latestVersionName: string;
  latestVersionCode: number;
  minSupportedVersionCode: number;
  updateTitle: string;
  releaseNotes: string;
  updateEnabled: boolean;
  isMandatory: boolean;
  playStoreUrl: string;
}

const DEFAULT_CONFIGS: Record<'customer' | 'employee', AppVersionConfig> = {
  customer: {
    appKey: 'customer',
    applicationId: 'in.aslikaata.customer',
    platform: 'android',
    latestVersionName: '1.0.0',
    latestVersionCode: 1,
    minSupportedVersionCode: 1,
    updateTitle: 'Update Available',
    releaseNotes: 'Performance improvements and bug fixes.',
    updateEnabled: false,
    isMandatory: false,
    playStoreUrl: 'https://play.google.com/store/apps/details?id=in.aslikaata.customer',
  },
  employee: {
    appKey: 'employee',
    applicationId: 'in.aslikaata.employee',
    platform: 'android',
    latestVersionName: '1.0.0',
    latestVersionCode: 1,
    minSupportedVersionCode: 1,
    updateTitle: 'Update Available',
    releaseNotes: 'Performance improvements and bug fixes.',
    updateEnabled: false,
    isMandatory: false,
    playStoreUrl: 'https://play.google.com/store/apps/details?id=in.aslikaata.employee',
  },
};

@Controller('api/v1')
export class AppVersionController {
  constructor(
    @InjectModel(AppSetting.name) private readonly appSettingModel: Model<AppSettingDocument>,
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLogDocument>,
  ) {}

  private settingKey(appKey: 'customer' | 'employee') {
    return `app_version_${appKey}`;
  }

  private async getConfig(appKey: 'customer' | 'employee'): Promise<AppVersionConfig> {
    const doc = await this.appSettingModel.findOne({ key: this.settingKey(appKey) }).lean();
    const val = (doc as { value?: Partial<AppVersionConfig> } | null)?.value;
    return { ...DEFAULT_CONFIGS[appKey], ...(val || {}), appKey };
  }

  @Public()
  @Get('app-version/:appKey')
  async getPublicAppVersion(@Param('appKey') appKey: string) {
    if (appKey !== 'customer' && appKey !== 'employee') {
      throw new BadRequestException('Invalid application key.');
    }
    return this.getConfig(appKey);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/settings/app-versions')
  async getAdminAppVersions() {
    const [customer, employee] = await Promise.all([
      this.getConfig('customer'),
      this.getConfig('employee'),
    ]);
    return { customer, employee };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch('admin/settings/app-versions/:appKey')
  async updateAdminAppVersion(
    @Param('appKey') appKey: string,
    @Body() body: Partial<AppVersionConfig>,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    if (appKey !== 'customer' && appKey !== 'employee') {
      throw new BadRequestException('Invalid application key.');
    }
    const current = await this.getConfig(appKey);
    const latestVersionCode = Number(body.latestVersionCode ?? current.latestVersionCode);
    const minSupportedVersionCode = Number(body.minSupportedVersionCode ?? current.minSupportedVersionCode);
    if (!Number.isInteger(latestVersionCode) || latestVersionCode < 1 || !Number.isInteger(minSupportedVersionCode) || minSupportedVersionCode < 1) {
      throw new BadRequestException('Version codes must be positive integers.');
    }
    if (minSupportedVersionCode > latestVersionCode) {
      throw new BadRequestException('Minimum supported version code cannot exceed latest published version code.');
    }

    const next: AppVersionConfig = {
      ...current,
      latestVersionName: String(body.latestVersionName ?? current.latestVersionName).trim() || current.latestVersionName,
      latestVersionCode,
      minSupportedVersionCode,
      updateTitle: String(body.updateTitle ?? current.updateTitle).trim() || 'Update Available',
      releaseNotes: String(body.releaseNotes ?? current.releaseNotes).trim(),
      updateEnabled: body.updateEnabled ?? current.updateEnabled,
      isMandatory: body.isMandatory ?? current.isMandatory,
      playStoreUrl: String(body.playStoreUrl ?? current.playStoreUrl).trim() || current.playStoreUrl,
    };

    await this.appSettingModel.updateOne(
      { key: this.settingKey(appKey) },
      { $set: { key: this.settingKey(appKey), value: next } },
      { upsert: true },
    );

    try {
      await this.auditLogModel.create({
        actorId: admin.userId,
        actorRole: 'ADMIN',
        action: 'APP_VERSION_UPDATED',
        resource: 'appsettings',
        resourceId: this.settingKey(appKey),
        metadata: next,
      });
    } catch {}

    return next;
  }
}
