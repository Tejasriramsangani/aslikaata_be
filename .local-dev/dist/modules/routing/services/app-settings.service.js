var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var AppSettingsService_1;
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppSetting } from '../schemas/app-setting.schema.js';
export const DEFAULT_BULK_LIMIT_KG = 0;
let AppSettingsService = AppSettingsService_1 = class AppSettingsService {
    settingModel;
    logger = new Logger(AppSettingsService_1.name);
    constructor(settingModel) {
        this.settingModel = settingModel;
    }
    async getSetting(key, defaultValue) {
        const setting = await this.settingModel.findOne({ key });
        if (!setting || setting.value === undefined || setting.value === null) {
            return defaultValue;
        }
        return setting.value;
    }
    async setSetting(key, value, description) {
        return this.settingModel.findOneAndUpdate({ key }, { value, ...(description ? { description } : {}) }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
    }
    async getBulkLimitKg() {
        return this.getSetting('bulkLimitKg', DEFAULT_BULK_LIMIT_KG);
    }
    async getWorkingDays() {
        const days = await this.getSetting('pickupWorkingDays', [1, 2, 3, 4, 5, 6, 7]);
        if (!Array.isArray(days) || !days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7))
            throw new BadRequestException('Invalid pickup working-day configuration');
        return [...new Set(days)].sort((a, b) => a - b);
    }
    async updateWorkingDays(days) {
        if (!Array.isArray(days) || !days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7))
            throw new BadRequestException('Working days must be a non-empty list of weekdays from 1 to 7');
        const normalized = [...new Set(days)].sort((a, b) => a - b);
        await this.setSetting('pickupWorkingDays', normalized, 'Pickup weekdays, Monday=1 through Sunday=7');
        return normalized;
    }
    async getOrderRules() {
        const [bulkLimitKg, routeFinalizeHoursBefore, autoAssignRetryMinutes, maxPickupsPerEmployeeSlot] = await Promise.all([
            this.getSetting('bulkLimitKg', DEFAULT_BULK_LIMIT_KG),
            this.getSetting('routeFinalizeHoursBefore', 18),
            this.getSetting('autoAssignRetryMinutes', 5),
            this.getSetting('maxPickupsPerEmployeeSlot', 4),
        ]);
        return {
            bulkLimitKg,
            routeFinalizeHoursBefore,
            autoAssignRetryMinutes,
            maxPickupsPerEmployeeSlot,
        };
    }
    async updateOrderRules(dto) {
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
};
AppSettingsService = AppSettingsService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(AppSetting.name)),
    __metadata("design:paramtypes", [Model])
], AppSettingsService);
export { AppSettingsService };
//# sourceMappingURL=app-settings.service.js.map