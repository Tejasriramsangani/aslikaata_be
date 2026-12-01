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
var HolidayService_1;
import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Holiday, HolidayHandling, HolidayScope } from '../schemas/holiday.schema.js';
import { RouteRun } from '../schemas/route-run.schema.js';
import { Pickup } from '../../pickups/schemas/pickup.schema.js';
import { PickupEvent } from '../../pickups/schemas/pickup-event.schema.js';
let HolidayService = HolidayService_1 = class HolidayService {
    holidayModel;
    routeRunModel;
    pickupModel;
    eventModel;
    logger = new Logger(HolidayService_1.name);
    constructor(holidayModel, routeRunModel, pickupModel, eventModel) {
        this.holidayModel = holidayModel;
        this.routeRunModel = routeRunModel;
        this.pickupModel = pickupModel;
        this.eventModel = eventModel;
    }
    async onModuleInit() {
        const count = await this.holidayModel.countDocuments();
        if (count === 0) {
            this.logger.log('Seeding initial operations holidays into MongoDB...');
            await this.holidayModel.insertMany([
                {
                    name: 'Gandhi Jayanti',
                    date: '2026-10-02',
                    type: 'NATIONAL',
                    scope: HolidayScope.ALL,
                    scopeDescription: 'All Network Divisions & Fleet',
                    handling: HolidayHandling.NEXT_WORKING_DAY,
                    affectedRunsCount: 8,
                    affectedPickupsCount: 52,
                    shiftedToDate: '2026-10-03',
                    isConfirmed: true,
                },
                {
                    name: 'Vijayadasami / Dussehra Holiday',
                    date: '2026-10-19',
                    type: 'STATE_REGIONAL',
                    scope: HolidayScope.ALL,
                    scopeDescription: 'All Andhra Pradesh Yards & Routes',
                    handling: HolidayHandling.NEXT_WORKING_DAY,
                    affectedRunsCount: 10,
                    affectedPickupsCount: 68,
                    shiftedToDate: '2026-10-20',
                    isConfirmed: true,
                },
                {
                    name: 'Deepavali Eve Yard Maintenance',
                    date: '2026-10-31',
                    type: 'YARD_MAINTENANCE',
                    scope: HolidayScope.ALL,
                    scopeDescription: 'All Processing Yards (Equipment Overhaul)',
                    handling: HolidayHandling.NEXT_WORKING_DAY,
                    affectedRunsCount: 6,
                    affectedPickupsCount: 38,
                    shiftedToDate: '2026-11-02',
                    isConfirmed: true,
                },
            ]);
            this.logger.log('Seeded 3 operational holidays successfully.');
        }
    }
    async findAll() {
        return this.holidayModel.find().sort({ date: 1 });
    }
    async findByDate(date) {
        return this.holidayModel.findOne({ date });
    }
    async isHoliday(date, vehicleId, divisionId) {
        const holiday = await this.holidayModel.findOne({ date });
        if (!holiday)
            return false;
        if (holiday.scope === HolidayScope.ALL)
            return true;
        if (holiday.scope === HolidayScope.VEHICLES && vehicleId) {
            return holiday.vehicleIds.map((v) => v.toString()).includes(vehicleId.toString());
        }
        if (holiday.scope === HolidayScope.DIVISIONS && divisionId) {
            return holiday.divisionIds.map((d) => d.toString()).includes(divisionId.toString());
        }
        return false;
    }
    async previewHoliday(data) {
        const filter = { date: data.date };
        if (data.scope === HolidayScope.VEHICLES && data.vehicleIds?.length) {
            filter.vehicleId = { $in: data.vehicleIds };
        }
        else if (data.scope === HolidayScope.DIVISIONS && data.divisionIds?.length) {
            filter.divisionId = { $in: data.divisionIds };
        }
        const runs = await this.routeRunModel.find(filter);
        const affectedRunsCount = runs.length;
        let affectedPickupsCount = 0;
        for (const r of runs) {
            affectedPickupsCount += r.stops?.length || 0;
        }
        const d = new Date(data.date);
        if (data.handling === HolidayHandling.NEXT_WEEK_SAME_DAY) {
            d.setDate(d.getDate() + 7);
        }
        else {
            d.setDate(d.getDate() + 1);
        }
        const shiftsToDate = d.toISOString().split('T')[0];
        return {
            date: data.date,
            affectedRunsCount,
            affectedPickupsCount,
            shiftsToDate,
        };
    }
    async createHoliday(data, adminUserId) {
        const holiday = await this.holidayModel.create({
            ...data,
            createdBy: adminUserId,
        });
        const preview = await this.previewHoliday(data);
        const targetDate = preview.shiftsToDate;
        const filter = { date: data.date };
        if (data.scope === HolidayScope.VEHICLES && data.vehicleIds?.length) {
            filter.vehicleId = { $in: data.vehicleIds };
        }
        else if (data.scope === HolidayScope.DIVISIONS && data.divisionIds?.length) {
            filter.divisionId = { $in: data.divisionIds };
        }
        const affectedRuns = await this.routeRunModel.find(filter);
        let movedPickupsCount = 0;
        for (const run of affectedRuns) {
            run.originalDate = run.date;
            run.date = targetDate;
            await run.save();
            if (run.stops && run.stops.length > 0) {
                for (const stop of run.stops) {
                    const pickup = await this.pickupModel.findById(stop.pickupId);
                    if (pickup) {
                        pickup.scheduledDate = targetDate;
                        await pickup.save();
                        movedPickupsCount++;
                        await this.eventModel.create({
                            pickupId: pickup._id.toString(),
                            eventType: 'rescheduled_holiday',
                            fromStatus: pickup.status,
                            toStatus: pickup.status,
                            actor: {
                                userId: adminUserId || null,
                                role: 'ADMIN',
                                name: 'Holiday Calendar Shifter',
                            },
                            payload: {
                                holidayName: data.name,
                                fromScheduledDate: data.date,
                                toScheduledDate: targetDate,
                                handling: data.handling,
                            },
                        });
                    }
                }
            }
        }
        return {
            holiday,
            affectedRuns: affectedRuns.length,
            affectedPickups: movedPickupsCount,
        };
    }
    async delete(id) {
        const res = await this.holidayModel.findByIdAndDelete(id);
        if (!res)
            throw new NotFoundException(`Holiday not found`);
        return { success: true };
    }
};
HolidayService = HolidayService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(Holiday.name)),
    __param(1, InjectModel(RouteRun.name)),
    __param(2, InjectModel(Pickup.name)),
    __param(3, InjectModel(PickupEvent.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model])
], HolidayService);
export { HolidayService };
//# sourceMappingURL=holiday.service.js.map