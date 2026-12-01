import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppSetting, AppSettingDocument } from '../schemas/app-setting.schema.js';

/** 0 => order classification marks every order BULK, which uses the customer date + slot flow. */
export const DEFAULT_BULK_LIMIT_KG = 0;

@Injectable()
export class AppSettingsService {
  private readonly logger = new Logger(AppSettingsService.name);

  constructor(
    @InjectModel(AppSetting.name)
    private readonly settingModel: Model<AppSettingDocument>,
  ) {}

  async getSetting<T>(key: string, defaultValue: T): Promise<T> {
    const setting = await this.settingModel.findOne({ key });
    if (!setting || setting.value === undefined || setting.value === null) {
      return defaultValue;
    }
    return setting.value as T;
  }

  async setSetting(key: string, value: any, description?: string): Promise<AppSettingDocument> {
    return this.settingModel.findOneAndUpdate(
      { key },
      { value, ...(description ? { description } : {}) },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
  }

  async getBulkLimitKg(): Promise<number> {
    // 0 = every order is slot-booked: the customer picks a date + time slot and admin assigns a picker.
    // (Route-day / weekly scheduling is not in use yet.) Raise it to bring weekly routing back.
    return this.getSetting<number>('bulkLimitKg', DEFAULT_BULK_LIMIT_KG);
  }

  async getWorkingDays(): Promise<number[]> {
    const days = await this.getSetting<unknown>('pickupWorkingDays', [1, 2, 3, 4, 5, 6, 7]);
    if (!Array.isArray(days) || !days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) throw new BadRequestException('Invalid pickup working-day configuration');
    return [...new Set(days)].sort((a, b) => a - b);
  }

  async updateWorkingDays(days: unknown): Promise<number[]> {
    if (!Array.isArray(days) || !days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) throw new BadRequestException('Working days must be a non-empty list of weekdays from 1 to 7');
    const normalized = [...new Set(days)].sort((a, b) => a - b);
    await this.setSetting('pickupWorkingDays', normalized, 'Pickup weekdays, Monday=1 through Sunday=7');
    return normalized;
  }

  async getOrderRules(): Promise<{
    bulkLimitKg: number;
    routeFinalizeHoursBefore: number;
    autoAssignRetryMinutes: number;
    maxPickupsPerEmployeeSlot: number;
  }> {
    const [bulkLimitKg, routeFinalizeHoursBefore, autoAssignRetryMinutes, maxPickupsPerEmployeeSlot] =
      await Promise.all([
        this.getSetting<number>('bulkLimitKg', DEFAULT_BULK_LIMIT_KG),
        this.getSetting<number>('routeFinalizeHoursBefore', 18),
        this.getSetting<number>('autoAssignRetryMinutes', 5),
        this.getSetting<number>('maxPickupsPerEmployeeSlot', 4),
      ]);

    return {
      bulkLimitKg,
      routeFinalizeHoursBefore,
      autoAssignRetryMinutes,
      maxPickupsPerEmployeeSlot,
    };
  }

  async updateOrderRules(dto: {
    bulkLimitKg?: number;
    routeFinalizeHoursBefore?: number;
    autoAssignRetryMinutes?: number;
    maxPickupsPerEmployeeSlot?: number;
  }): Promise<any> {
    if (dto.bulkLimitKg !== undefined) {
      await this.setSetting('bulkLimitKg', dto.bulkLimitKg, 'Bulk threshold in KG');
    }
    if (dto.routeFinalizeHoursBefore !== undefined) {
      await this.setSetting('routeFinalizeHoursBefore', dto.routeFinalizeHoursBefore, 'Hours before route to finalize');
    }
    if (dto.autoAssignRetryMinutes !== undefined) {
      await this.setSetting('autoAssignRetryMinutes', dto.autoAssignRetryMinutes, 'Auto assign retry interval in minutes');
    }
    if (dto.maxPickupsPerEmployeeSlot !== undefined) {
      await this.setSetting('maxPickupsPerEmployeeSlot', dto.maxPickupsPerEmployeeSlot, 'Max pickups per employee slot');
    }

    return this.getOrderRules();
  }
}
