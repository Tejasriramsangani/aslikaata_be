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
var AnalyticsService_1;
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DailyStat, DailyStatScope } from './schemas/daily-stat.schema.js';
import { Pickup } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { EmployeeProfile } from '../employees/schemas/employee-profile.schema.js';
let AnalyticsService = AnalyticsService_1 = class AnalyticsService {
    statModel;
    pickupModel;
    employeeProfileModel;
    logger = new Logger(AnalyticsService_1.name);
    constructor(statModel, pickupModel, employeeProfileModel) {
        this.statModel = statModel;
        this.pickupModel = pickupModel;
        this.employeeProfileModel = employeeProfileModel;
    }
    async getTodayMetrics() {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);
        const pickupsToday = await this.pickupModel.find({
            createdAt: { $gte: today, $lt: tomorrow },
        });
        const statusCounts = {};
        for (const s of Object.values(PickupStatus)) {
            statusCounts[s] = 0;
        }
        let unassignedRequests = 0;
        const activeEmployeeIds = new Set();
        let grossWeightGrams = 0;
        let wastageGrams = 0;
        let netWeightGrams = 0;
        let totalAmount = 0;
        for (const p of pickupsToday) {
            statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;
            if (p.status === PickupStatus.REQUESTED || p.status === PickupStatus.SCHEDULED) {
                unassignedRequests++;
            }
            if (p.assignment?.employeeProfileId &&
                [PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED, PickupStatus.VERIFIED, PickupStatus.IN_PROGRESS].includes(p.status)) {
                activeEmployeeIds.add(p.assignment.employeeProfileId.toString());
            }
            if (p.totals) {
                grossWeightGrams += p.totals.grossWeightGrams || 0;
                wastageGrams += p.totals.wastageGrams || 0;
                netWeightGrams += p.totals.netWeightGrams || 0;
                totalAmount += p.totals.totalAmount || 0;
            }
        }
        const dateKey = today.toISOString().split('T')[0];
        const todayStat = await this.statModel.findOne({
            date: dateKey,
            scope: DailyStatScope.OVERALL,
        });
        return {
            date: dateKey,
            statusDistribution: statusCounts,
            unassignedRequests,
            activeEmployeesCount: activeEmployeeIds.size,
            weightCollected: {
                grossWeightGrams,
                wastageGrams,
                netWeightGrams,
                wastagePercentage: grossWeightGrams > 0 ? Number(((wastageGrams / grossWeightGrams) * 100).toFixed(2)) : 0,
            },
            financials: {
                totalAmount: todayStat?.totalAmount || totalAmount,
                cashAmount: todayStat?.cashAmount || 0,
                upiAmount: todayStat?.upiAmount || 0,
                donationAmount: todayStat?.donationAmount || 0,
            },
        };
    }
    async getTrends(startDate, endDate) {
        const filter = { scope: DailyStatScope.OVERALL };
        if (startDate || endDate) {
            filter.date = {};
            if (startDate)
                filter.date.$gte = startDate;
            if (endDate)
                filter.date.$lte = endDate;
        }
        const stats = await this.statModel.find(filter).sort({ date: 1 });
        return stats.map((s) => ({
            date: s.date,
            pickupsCompleted: s.pickupsCompleted,
            pickupsCancelled: s.pickupsCancelled,
            pickupsFailed: s.pickupsFailed,
            grossWeightGrams: s.grossWeightGrams,
            wastageGrams: s.wastageGrams,
            netWeightGrams: s.netWeightGrams,
            wastagePercentage: s.grossWeightGrams > 0 ? Number(((s.wastageGrams / s.grossWeightGrams) * 100).toFixed(2)) : 0,
            totalAmount: s.totalAmount,
            cashAmount: s.cashAmount,
            upiAmount: s.upiAmount,
            donationAmount: s.donationAmount,
            avgDurationMinutes: s.pickupsCompleted > 0 ? Number((s.durationSecondsTotal / s.pickupsCompleted / 60).toFixed(1)) : 0,
        }));
    }
    async getEmployeeAnalytics(startDate, endDate, thresholdWastagePercent = 15) {
        const filter = { scope: DailyStatScope.EMPLOYEE };
        if (startDate || endDate) {
            filter.date = {};
            if (startDate)
                filter.date.$gte = startDate;
            if (endDate)
                filter.date.$lte = endDate;
        }
        const employeeStats = await this.statModel.aggregate([
            { $match: filter },
            {
                $group: {
                    _id: '$refId',
                    employeeCode: { $first: '$refKey' },
                    pickupsCompleted: { $sum: '$pickupsCompleted' },
                    pickupsFailed: { $sum: '$pickupsFailed' },
                    grossWeightGrams: { $sum: '$grossWeightGrams' },
                    wastageGrams: { $sum: '$wastageGrams' },
                    netWeightGrams: { $sum: '$netWeightGrams' },
                    totalAmount: { $sum: '$totalAmount' },
                    durationSecondsTotal: { $sum: '$durationSecondsTotal' },
                },
            },
        ]);
        const result = [];
        for (const stat of employeeStats) {
            const employee = await this.employeeProfileModel.findById(stat._id);
            const wastagePercentage = stat.grossWeightGrams > 0
                ? Number(((stat.wastageGrams / stat.grossWeightGrams) * 100).toFixed(2))
                : 0;
            const avgDurationMinutes = stat.pickupsCompleted > 0
                ? Number((stat.durationSecondsTotal / stat.pickupsCompleted / 60).toFixed(1))
                : 0;
            const fraudSignal = wastagePercentage >= thresholdWastagePercent;
            result.push({
                employeeProfileId: stat._id,
                employeeCode: stat.employeeCode || employee?.employeeCode,
                fullName: employee?.fullName || 'Unknown',
                pickupsCompleted: stat.pickupsCompleted,
                pickupsFailed: stat.pickupsFailed,
                grossWeightGrams: stat.grossWeightGrams,
                wastageGrams: stat.wastageGrams,
                netWeightGrams: stat.netWeightGrams,
                wastagePercentage,
                totalAmount: stat.totalAmount,
                avgDurationMinutes,
                fraudSignal,
                fraudWarning: fraudSignal
                    ? `High wastage rate detected (${wastagePercentage}% >= threshold ${thresholdWastagePercent}%)`
                    : null,
            });
        }
        return result;
    }
    async getPincodeAnalytics(startDate, endDate) {
        const filter = { scope: DailyStatScope.PINCODE };
        if (startDate || endDate) {
            filter.date = {};
            if (startDate)
                filter.date.$gte = startDate;
            if (endDate)
                filter.date.$lte = endDate;
        }
        const pincodeStats = await this.statModel.aggregate([
            { $match: filter },
            {
                $group: {
                    _id: '$refKey',
                    pickupsCompleted: { $sum: '$pickupsCompleted' },
                    grossWeightGrams: { $sum: '$grossWeightGrams' },
                    wastageGrams: { $sum: '$wastageGrams' },
                    netWeightGrams: { $sum: '$netWeightGrams' },
                    totalAmount: { $sum: '$totalAmount' },
                },
            },
            { $sort: { netWeightGrams: -1 } },
        ]);
        return pincodeStats.map((p) => ({
            pincode: p._id,
            pickupsCompleted: p.pickupsCompleted,
            grossWeightGrams: p.grossWeightGrams,
            wastageGrams: p.wastageGrams,
            netWeightGrams: p.netWeightGrams,
            totalAmount: p.totalAmount,
        }));
    }
};
AnalyticsService = AnalyticsService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(DailyStat.name)),
    __param(1, InjectModel(Pickup.name)),
    __param(2, InjectModel(EmployeeProfile.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model])
], AnalyticsService);
export { AnalyticsService };
//# sourceMappingURL=analytics.service.js.map