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
import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { RouteSchedule } from '../schemas/route-schedule.schema.js';
let RouteScheduleService = class RouteScheduleService {
    scheduleModel;
    constructor(scheduleModel) {
        this.scheduleModel = scheduleModel;
    }
    async create(data) {
        const effectiveFrom = data.effectiveFrom || new Date();
        const existing = await this.scheduleModel.findOne({
            vehicleId: data.vehicleId,
            weekday: data.weekday,
            effectiveFrom,
        });
        if (existing) {
            throw new ConflictException(`Vehicle already has a schedule for weekday ${data.weekday} starting from ${effectiveFrom.toISOString()}`);
        }
        return this.scheduleModel.create({
            ...data,
            effectiveFrom,
            windowStart: data.windowStart || '09:00',
            windowEnd: data.windowEnd || '13:00',
            isActive: data.isActive !== undefined ? data.isActive : true,
        });
    }
    async findAll() {
        return this.scheduleModel
            .find()
            .populate('vehicleId')
            .populate('divisionId')
            .populate('defaultEmployeeId')
            .sort({ weekday: 1 });
    }
    async findByDivision(divisionId) {
        return this.scheduleModel
            .find({ divisionId, isActive: true })
            .populate('vehicleId')
            .sort({ weekday: 1 });
    }
    async findByVehicle(vehicleId) {
        return this.scheduleModel
            .find({ vehicleId, isActive: true })
            .populate('divisionId')
            .sort({ weekday: 1 });
    }
    async findById(id) {
        const s = await this.scheduleModel.findById(id).populate('vehicleId').populate('divisionId');
        if (!s) {
            throw new NotFoundException(`Route schedule with ID ${id} not found`);
        }
        return s;
    }
    async update(id, data) {
        const s = await this.scheduleModel.findByIdAndUpdate(id, data, { returnDocument: 'after' });
        if (!s) {
            throw new NotFoundException(`Route schedule with ID ${id} not found`);
        }
        return s;
    }
    async delete(id) {
        const res = await this.scheduleModel.findByIdAndDelete(id);
        if (!res) {
            throw new NotFoundException(`Route schedule with ID ${id} not found`);
        }
        return { success: true };
    }
};
RouteScheduleService = __decorate([
    Injectable(),
    __param(0, InjectModel(RouteSchedule.name)),
    __metadata("design:paramtypes", [Model])
], RouteScheduleService);
export { RouteScheduleService };
//# sourceMappingURL=route-schedule.service.js.map