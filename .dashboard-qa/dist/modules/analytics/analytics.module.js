var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DailyStat, DailyStatSchema } from './schemas/daily-stat.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { DailyStatsService } from './daily-stats.service.js';
import { AnalyticsService } from './analytics.service.js';
import { AnalyticsController } from './analytics.controller.js';
import { DashboardController, DashboardService } from './dashboard.controller.js';
let AnalyticsModule = class AnalyticsModule {
};
AnalyticsModule = __decorate([
    Module({
        imports: [
            MongooseModule.forFeature([
                { name: DailyStat.name, schema: DailyStatSchema },
                { name: Pickup.name, schema: PickupSchema },
                { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
            ]),
        ],
        controllers: [AnalyticsController, DashboardController],
        providers: [DailyStatsService, AnalyticsService, DashboardService],
        exports: [DailyStatsService, AnalyticsService, MongooseModule],
    })
], AnalyticsModule);
export { AnalyticsModule };
//# sourceMappingURL=analytics.module.js.map