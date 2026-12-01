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
var DailyStatsService_1;
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DailyStat, DailyStatScope } from './schemas/daily-stat.schema.js';
import { SettlementType } from '../settlements/schemas/settlement.schema.js';
let DailyStatsService = DailyStatsService_1 = class DailyStatsService {
    statModel;
    logger = new Logger(DailyStatsService_1.name);
    constructor(statModel) {
        this.statModel = statModel;
    }
    formatDateKey(date = new Date()) {
        return date.toISOString().split('T')[0];
    }
    async recordPickupCompletion(pickup, settlement, session) {
        const completedDate = pickup.timestamps?.completedAt || new Date();
        const dateKey = this.formatDateKey(completedDate);
        const grossGrams = pickup.totals?.grossWeightGrams || 0;
        const wastageGrams = pickup.totals?.wastageGrams || 0;
        const netGrams = pickup.totals?.netWeightGrams || 0;
        const totalAmount = pickup.totals?.totalAmount || 0;
        let cashAmount = 0;
        let upiAmount = 0;
        let donationAmount = 0;
        if (settlement.type === SettlementType.CASH) {
            cashAmount = totalAmount;
        }
        else if (settlement.type === SettlementType.UPI) {
            upiAmount = totalAmount;
        }
        else if (settlement.type === SettlementType.DONATE) {
            donationAmount = totalAmount;
        }
        let durationSeconds = 0;
        if (pickup.timestamps?.startedAt && pickup.timestamps?.completedAt) {
            durationSeconds = Math.max(0, Math.floor((pickup.timestamps.completedAt.getTime() - pickup.timestamps.startedAt.getTime()) / 1000));
        }
        else if (pickup.timestamps?.arrivedAt && pickup.timestamps?.completedAt) {
            durationSeconds = Math.max(0, Math.floor((pickup.timestamps.completedAt.getTime() - pickup.timestamps.arrivedAt.getTime()) / 1000));
        }
        let estimateVarianceGrams = 0;
        if (pickup.estimatedWeightSnapshot?.minGrams) {
            const estimatedAvgGrams = (pickup.estimatedWeightSnapshot.minGrams +
                (pickup.estimatedWeightSnapshot.maxGrams || pickup.estimatedWeightSnapshot.minGrams)) /
                2;
            estimateVarianceGrams = Math.abs(netGrams - estimatedAvgGrams);
        }
        const incBase = {
            pickupsCompleted: 1,
            grossWeightGrams: grossGrams,
            wastageGrams,
            netWeightGrams: netGrams,
            totalAmount,
            cashAmount,
            upiAmount,
            donationAmount,
            durationSecondsTotal: durationSeconds,
            estimateVarianceGrams,
        };
        await this.statModel.updateOne({ date: dateKey, scope: DailyStatScope.OVERALL, refId: null, refKey: null }, { $inc: incBase }, { upsert: true, session });
        const employeeId = pickup.assignment?.employeeProfileId;
        if (employeeId) {
            await this.statModel.updateOne({ date: dateKey, scope: DailyStatScope.EMPLOYEE, refId: employeeId, refKey: pickup.assignment?.employeeCode || null }, { $inc: incBase }, { upsert: true, session });
        }
        const pincode = pickup.addressSnapshot?.pincode;
        if (pincode) {
            await this.statModel.updateOne({ date: dateKey, scope: DailyStatScope.PINCODE, refId: null, refKey: pincode }, { $inc: incBase }, { upsert: true, session });
        }
        if (pickup.items && pickup.items.length > 0) {
            for (const item of pickup.items) {
                const itemInc = {
                    grossWeightGrams: item.grossWeightGrams,
                    wastageGrams: item.wastageGrams,
                    netWeightGrams: item.netWeightGrams,
                    totalAmount: item.amount,
                };
                if (item.categoryId) {
                    await this.statModel.updateOne({ date: dateKey, scope: DailyStatScope.CATEGORY, refId: item.categoryId, refKey: null }, { $inc: itemInc }, { upsert: true, session });
                }
                if (item.productId) {
                    await this.statModel.updateOne({ date: dateKey, scope: DailyStatScope.PRODUCT, refId: item.productId, refKey: item.productName || null }, { $inc: itemInc }, { upsert: true, session });
                }
            }
        }
        this.logger.log(`Updated dailystats for completed pickup ${pickup.pickupCode} on date ${dateKey}`);
    }
    async recordPickupCancellation(date = new Date(), session) {
        const dateKey = this.formatDateKey(date);
        await this.statModel.updateOne({ date: dateKey, scope: DailyStatScope.OVERALL, refId: null, refKey: null }, { $inc: { pickupsCancelled: 1 } }, { upsert: true, session });
    }
    async recordPickupFailure(date = new Date(), session) {
        const dateKey = this.formatDateKey(date);
        await this.statModel.updateOne({ date: dateKey, scope: DailyStatScope.OVERALL, refId: null, refKey: null }, { $inc: { pickupsFailed: 1 } }, { upsert: true, session });
    }
};
DailyStatsService = DailyStatsService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(DailyStat.name)),
    __metadata("design:paramtypes", [Model])
], DailyStatsService);
export { DailyStatsService };
//# sourceMappingURL=daily-stats.service.js.map