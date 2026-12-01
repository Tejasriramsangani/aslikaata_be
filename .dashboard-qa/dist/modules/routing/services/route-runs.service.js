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
var RouteRunsService_1;
import { Injectable, NotFoundException, BadRequestException, ServiceUnavailableException, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { RouteRun, RouteRunStatus } from '../schemas/route-run.schema.js';
import { RouteSchedule } from '../schemas/route-schedule.schema.js';
import { Vehicle } from '../schemas/vehicle.schema.js';
import { HolidayService } from './holiday.service.js';
import { Pickup } from '../../pickups/schemas/pickup.schema.js';
import { PickupEvent } from '../../pickups/schemas/pickup-event.schema.js';
import { PickupStatus } from '../../pickups/schemas/pickup-status.enum.js';
import { EmployeeProfile } from '../../employees/schemas/employee-profile.schema.js';
import { User } from '../../identity/schemas/user.schema.js';
const EMPLOYEE_ACTIVE_STATUSES = [
    PickupStatus.ASSIGNED,
    PickupStatus.ON_THE_WAY,
    PickupStatus.ARRIVED,
    PickupStatus.VERIFIED,
    PickupStatus.IN_PROGRESS,
    PickupStatus.MEASURED,
    PickupStatus.SUMMARY_READY,
    PickupStatus.CUSTOMER_CONFIRMED,
    PickupStatus.PAYMENT_PENDING,
    PickupStatus.SETTLED,
    PickupStatus.OTP_VERIFIED,
    PickupStatus.INVOICED,
];
const EMPLOYEE_DAY_LOAD_STATUSES = [...EMPLOYEE_ACTIVE_STATUSES, PickupStatus.COMPLETED];
const EMPLOYEE_IN_PROGRESS_STATUSES = EMPLOYEE_ACTIVE_STATUSES.filter((status) => status !== PickupStatus.ASSIGNED);
function getStageLabel(status) {
    switch (status) {
        case PickupStatus.ASSIGNED:
            return 'Planned';
        case PickupStatus.ON_THE_WAY:
            return 'En Route';
        case PickupStatus.ARRIVED:
            return 'At Doorstep';
        case PickupStatus.VERIFIED:
            return 'QR Verified';
        case PickupStatus.IN_PROGRESS:
        case PickupStatus.MEASURED:
        case PickupStatus.SUMMARY_READY:
        case PickupStatus.CUSTOMER_CONFIRMED:
        case PickupStatus.PAYMENT_PENDING:
        case PickupStatus.SETTLED:
            return 'Collection in Progress';
        case PickupStatus.COMPLETED:
            return 'Completed';
        case PickupStatus.CANCELLED:
        case PickupStatus.FAILED:
            return 'Cancelled';
        default:
            return status.replaceAll('_', ' ');
    }
}
function makeDirectionsUrl(lat, lng, addressText) {
    const hasPin = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    const destination = hasPin ? `${lat},${lng}` : encodeURIComponent(addressText || '');
    return `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;
}
function makeMapUrl(lat, lng, addressText) {
    const hasPin = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    const query = hasPin ? `${lat},${lng}` : encodeURIComponent(addressText || '');
    return `https://www.google.com/maps/search/?api=1&query=${query}`;
}
const routeFinalizationTransactionReady = () => false;
let RouteRunsService = RouteRunsService_1 = class RouteRunsService {
    routeRunModel;
    scheduleModel;
    vehicleModel;
    pickupModel;
    eventModel;
    holidayService;
    employeeProfileModel;
    userModel;
    logger = new Logger(RouteRunsService_1.name);
    constructor(routeRunModel, scheduleModel, vehicleModel, pickupModel, eventModel, holidayService, employeeProfileModel, userModel) {
        this.routeRunModel = routeRunModel;
        this.scheduleModel = scheduleModel;
        this.vehicleModel = vehicleModel;
        this.pickupModel = pickupModel;
        this.eventModel = eventModel;
        this.holidayService = holidayService;
        this.employeeProfileModel = employeeProfileModel;
        this.userModel = userModel;
    }
    async generateRunsForNext14Days() {
        const schedules = await this.scheduleModel.find({ isActive: true });
        let createdCount = 0;
        const today = new Date();
        for (let i = 1; i <= 14; i++) {
            const d = new Date(today);
            d.setDate(today.getDate() + i);
            const dateStr = d.toISOString().split('T')[0];
            const jsDay = d.getDay();
            const weekday = jsDay === 0 ? 7 : jsDay;
            const matchingSchedules = schedules.filter((s) => s.weekday === weekday);
            for (const sched of matchingSchedules) {
                const isHol = await this.holidayService.isHoliday(dateStr, sched.vehicleId.toString(), sched.divisionId.toString());
                if (isHol) {
                    continue;
                }
                const existing = await this.routeRunModel.findOne({
                    date: dateStr,
                    vehicleId: sched.vehicleId,
                    divisionId: sched.divisionId,
                });
                if (!existing) {
                    await this.routeRunModel.create({
                        date: dateStr,
                        vehicleId: sched.vehicleId,
                        divisionId: sched.divisionId,
                        employeeProfileId: sched.defaultEmployeeId || null,
                        status: RouteRunStatus.PLANNED,
                        windowStart: sched.windowStart,
                        windowEnd: sched.windowEnd,
                        stops: [],
                        usedKg: 0,
                        usedStops: 0,
                    });
                    createdCount++;
                }
            }
        }
        return { createdCount };
    }
    async placeWeeklyPickup(pickup, divisionId) {
        await this.generateRunsForNext14Days();
        const plannedMaxKg = (pickup.estimatedWeightSnapshot?.maxGrams || 20000) / 1000;
        const runs = await this.routeRunModel
            .find({
            divisionId,
            status: { $in: [RouteRunStatus.PLANNED, RouteRunStatus.FINALIZED] },
        })
            .sort({ date: 1 });
        for (const run of runs) {
            const vehicle = await this.vehicleModel.findById(run.vehicleId);
            const capacityKg = vehicle?.capacityKg || 500;
            const maxStops = vehicle?.maxStops || 20;
            if (run.usedKg + plannedMaxKg <= capacityKg && run.usedStops < maxStops) {
                const nextSeq = run.stops.length + 1;
                run.stops.push({
                    pickupId: pickup._id.toString(),
                    sequence: nextSeq,
                    plannedMaxKg,
                    status: 'SCHEDULED',
                });
                run.usedKg += plannedMaxKg;
                run.usedStops += 1;
                await run.save();
                pickup.routeRunId = run._id.toString();
                pickup.divisionId = divisionId;
                pickup.stopSequence = nextSeq;
                pickup.scheduledDate = run.date;
                pickup.timeSlotSnapshot = {
                    startTime: run.windowStart,
                    endTime: run.windowEnd,
                    displayLabel: `${run.windowStart} – ${run.windowEnd}`,
                };
                pickup.status = PickupStatus.SCHEDULED;
                pickup.timestamps.scheduledAt = new Date();
                await pickup.save();
                await this.eventModel.create({
                    pickupId: pickup._id.toString(),
                    eventType: 'placed_in_run',
                    fromStatus: PickupStatus.REQUESTED,
                    toStatus: PickupStatus.SCHEDULED,
                    actor: {
                        userId: null,
                        role: 'SYSTEM',
                        name: 'Route Runs Scheduler',
                    },
                    payload: {
                        routeRunId: run._id.toString(),
                        divisionId,
                        date: run.date,
                        stopSequence: nextSeq,
                        window: `${run.windowStart} – ${run.windowEnd}`,
                    },
                });
                return run;
            }
        }
        pickup.divisionId = divisionId;
        pickup.needsAdminReview = true;
        await pickup.save();
        return null;
    }
    async finalizeRunsForDate(date) {
        if (!routeFinalizationTransactionReady())
            throw new ServiceUnavailableException('Route finalization is unavailable until transactional safety is implemented.');
        const runs = await this.routeRunModel.find({
            date,
            status: RouteRunStatus.PLANNED,
        });
        let assignedPickups = 0;
        for (const run of runs) {
            const vehicle = await this.vehicleModel.findById(run.vehicleId);
            run.status = RouteRunStatus.FINALIZED;
            await run.save();
            for (const stop of run.stops) {
                const p = await this.pickupModel.findById(stop.pickupId);
                if (p && p.status === PickupStatus.SCHEDULED) {
                    p.status = PickupStatus.ASSIGNED;
                    p.timestamps.assignedAt = new Date();
                    p.assignment = {
                        employeeProfileId: run.employeeProfileId || 'admin_assigned',
                        employeeCode: 'ROUTE-CREW',
                        employeeName: 'Route Collection Executive',
                        vehicleType: vehicle?.vehicleType || 'VAN',
                        vehicleNumber: vehicle?.registrationNumber || 'AP 16 TE 4092',
                        assignedAt: new Date(),
                        assignedBy: 'SYSTEM_ROUTE_FINALIZER',
                        method: 'ROUTE',
                    };
                    await p.save();
                    assignedPickups++;
                    await this.eventModel.create({
                        pickupId: p._id.toString(),
                        eventType: 'route_finalized',
                        fromStatus: PickupStatus.SCHEDULED,
                        toStatus: PickupStatus.ASSIGNED,
                        actor: {
                            userId: null,
                            role: 'SYSTEM',
                            name: 'Evening Route Finalizer',
                        },
                        payload: {
                            routeRunId: run._id.toString(),
                            vehicleNumber: vehicle?.registrationNumber,
                            stopSequence: stop.sequence,
                        },
                    });
                }
            }
        }
        return { finalizedRuns: runs.length, assignedPickups };
    }
    async getTodayRouteForEmployee(employeeProfileId, dateStr) {
        const date = dateStr || new Date().toISOString().split('T')[0];
        const run = await this.routeRunModel
            .findOne({
            employeeProfileId,
            date,
            status: { $in: [RouteRunStatus.FINALIZED, RouteRunStatus.IN_PROGRESS] },
        })
            .populate('vehicleId')
            .populate('divisionId');
        if (!run) {
            return {
                hasRouteToday: false,
                message: 'No route assigned for today.',
            };
        }
        const stopDetails = [];
        for (const stop of run.stops) {
            const pickup = await this.pickupModel
                .findById(stop.pickupId)
                .select('pickupCode customerId addressSnapshot estimatedWeightSnapshot settlementPreference status totals');
            stopDetails.push({
                sequence: stop.sequence,
                plannedMaxKg: stop.plannedMaxKg,
                stopStatus: stop.status,
                pickup,
            });
        }
        return {
            hasRouteToday: true,
            routeRunId: run._id,
            date: run.date,
            status: run.status,
            window: `${run.windowStart} – ${run.windowEnd}`,
            vehicle: run.vehicleId,
            division: run.divisionId,
            usedKg: run.usedKg,
            totalStops: run.stops.length,
            stops: stopDetails,
        };
    }
    async findRunsByDate(date) {
        return this.routeRunModel
            .find({ date })
            .populate('vehicleId')
            .populate('divisionId')
            .populate('employeeProfileId')
            .sort({ windowStart: 1 });
    }
    async patchRun(id, dto) {
        const run = await this.routeRunModel.findById(id);
        if (!run)
            throw new NotFoundException(`Route run with ID ${id} not found`);
        if (dto.employeeProfileId !== undefined) {
            run.employeeProfileId = dto.employeeProfileId;
        }
        if (dto.status !== undefined) {
            run.status = dto.status;
        }
        if (dto.reorderStops && dto.reorderStops.length) {
            const stopMap = new Map(run.stops.map((s) => [s.pickupId.toString(), s]));
            for (const r of dto.reorderStops) {
                const found = stopMap.get(r.pickupId.toString());
                if (found) {
                    found.sequence = r.sequence;
                }
            }
            run.stops.sort((a, b) => a.sequence - b.sequence);
        }
        await run.save();
        return run;
    }
    async getEmployeeDailyRoute(employeeProfileId, date) {
        if (!isValidObjectId(employeeProfileId)) {
            throw new BadRequestException('Invalid employee profile ID.');
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            throw new BadRequestException('Date must be in YYYY-MM-DD format.');
        }
        const employee = this.employeeProfileModel
            ? await this.employeeProfileModel.findById(employeeProfileId).lean()
            : null;
        if (!employee) {
            throw new NotFoundException('Employee profile not found.');
        }
        const user = this.userModel ? await this.userModel.findById(employee.userId).lean() : null;
        const pickups = await this.pickupModel
            .find({
            'assignment.employeeProfileId': employeeProfileId,
            scheduledDate: date,
            status: { $in: EMPLOYEE_DAY_LOAD_STATUSES },
        })
            .populate('categories')
            .lean();
        pickups.sort((a, b) => {
            if (typeof a.stopSequence === 'number' && typeof b.stopSequence === 'number') {
                return a.stopSequence - b.stopSequence;
            }
            if (typeof a.stopSequence === 'number')
                return -1;
            if (typeof b.stopSequence === 'number')
                return 1;
            const startA = a.timeSlotSnapshot?.startTime || '00:00';
            const startB = b.timeSlotSnapshot?.startTime || '00:00';
            if (startA !== startB)
                return startA.localeCompare(startB);
            return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        });
        const vehicleReg = pickups[0]?.assignment?.vehicleNumber || employee.vehicleNumber;
        let vehicle = vehicleReg
            ? await this.vehicleModel.findOne({ registrationNumber: vehicleReg }).lean()
            : null;
        if (!vehicle) {
            vehicle = await this.vehicleModel.findOne({ defaultEmployeeId: employeeProfileId }).lean();
        }
        const vehicleCapacityKg = vehicle?.capacityKg || 500;
        let completedStops = 0;
        let inProgressStops = 0;
        let pendingStops = 0;
        let totalEstimatedWeightKg = 0;
        const slotCounts = new Map();
        const stops = pickups.map((p, index) => {
            const stopNumber = p.stopSequence || index + 1;
            const status = p.status;
            if (status === PickupStatus.COMPLETED) {
                completedStops++;
            }
            else if (EMPLOYEE_IN_PROGRESS_STATUSES.includes(status)) {
                inProgressStops++;
            }
            else {
                pendingStops++;
            }
            const estMaxGrams = p.estimatedWeightSnapshot?.maxGrams || 20000;
            const weightKg = estMaxGrams / 1000;
            totalEstimatedWeightKg += weightKg;
            const slotId = p.timeSlotId || 'unspecified';
            slotCounts.set(slotId, (slotCounts.get(slotId) || 0) + 1);
            const coords = p.addressSnapshot?.location?.coordinates;
            const hasCoords = Array.isArray(coords) &&
                coords.length >= 2 &&
                Number.isFinite(coords[0]) &&
                Number.isFinite(coords[1]) &&
                !(coords[0] === 0 && coords[1] === 0);
            const addressText = [
                p.addressSnapshot?.houseNumber,
                p.addressSnapshot?.line1,
                p.addressSnapshot?.line2,
                p.addressSnapshot?.city,
            ]
                .filter(Boolean)
                .join(', ');
            const lat = hasCoords ? coords[1] : undefined;
            const lng = hasCoords ? coords[0] : undefined;
            return {
                stopNumber,
                pickupId: String(p._id),
                pickupCode: p.pickupCode,
                status: p.status,
                stageLabel: getStageLabel(p.status),
                customerName: p.customerName || p.addressSnapshot?.name || 'Customer',
                customerPhone: p.customerPhone || '—',
                address: addressText || '—',
                pincode: p.addressSnapshot?.pincode || '—',
                landmark: p.addressSnapshot?.landmark || null,
                coordinates: hasCoords ? { lat, lng } : null,
                hasCoordinates: hasCoords,
                timeSlot: p.timeSlotSnapshot?.displayLabel || '—',
                timeSlotId: p.timeSlotId,
                estimatedWeightKg: weightKg,
                estimatedWeightLabel: p.estimatedWeightSnapshot?.displayLabel || `${weightKg} kg`,
                categories: Array.isArray(p.categories)
                    ? p.categories.map((c) => (typeof c === 'string' ? c : c?.name || '—'))
                    : [],
                directionsUrl: makeDirectionsUrl(lat, lng, addressText),
                mapUrl: makeMapUrl(lat, lng, addressText),
            };
        });
        const conflicts = [];
        for (const [sId, count] of slotCounts.entries()) {
            if (count >= 2 && sId !== 'unspecified') {
                conflicts.push(`Slot has ${count} stops scheduled`);
            }
        }
        const capacityUtilizationPercent = vehicleCapacityKg > 0
            ? Math.min(100, Math.round((totalEstimatedWeightKg / vehicleCapacityKg) * 100))
            : 0;
        return {
            date,
            employee: {
                id: String(employee._id),
                name: employee.fullName,
                code: employee.employeeCode,
                phone: user?.mobile || '',
                onDuty: Boolean(employee.onDuty),
                status: employee.status,
            },
            vehicle: vehicle
                ? {
                    id: String(vehicle._id),
                    name: vehicle.name || vehicle.vehicleType,
                    registrationNumber: vehicle.registrationNumber,
                    vehicleType: vehicle.vehicleType,
                    capacityKg: vehicle.capacityKg,
                    maxStops: vehicle.maxStops,
                }
                : null,
            summary: {
                totalStops: pickups.length,
                completedStops,
                inProgressStops,
                pendingStops,
                totalEstimatedWeightKg: Math.round(totalEstimatedWeightKg * 10) / 10,
                vehicleCapacityKg,
                capacityUtilizationPercent,
            },
            stops,
            conflicts,
        };
    }
    async updateEmployeeRouteSequence(employeeProfileId, date, pickupIds, adminUserId, reason) {
        if (!isValidObjectId(employeeProfileId))
            throw new BadRequestException('Invalid employee profile ID.');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
            throw new BadRequestException('Date must be in YYYY-MM-DD format.');
        if (!Array.isArray(pickupIds) || pickupIds.length === 0) {
            throw new BadRequestException('At least one pickup ID is required to reorder.');
        }
        const pickups = await this.pickupModel
            .find({
            _id: { $in: pickupIds },
            'assignment.employeeProfileId': employeeProfileId,
            scheduledDate: date,
        })
            .lean();
        if (pickups.length !== pickupIds.length) {
            throw new BadRequestException('One or more pickups do not belong to this employee on this date.');
        }
        for (const p of pickups) {
            if ([PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED].includes(p.status)) {
                throw new BadRequestException(`Cannot reorder pickup ${p.pickupCode} in terminal status ${p.status}.`);
            }
        }
        const updates = pickupIds.map((id, index) => this.pickupModel.updateOne({ _id: id }, { $set: { stopSequence: index + 1 } }));
        await Promise.all(updates);
        if (this.eventModel) {
            await this.eventModel.create({
                pickupId: pickupIds[0],
                eventType: 'ROUTE_SEQUENCE_REORDERED',
                actor: { userId: adminUserId, role: 'ADMIN', name: 'Operations Dispatcher' },
                payload: {
                    employeeProfileId,
                    date,
                    pickupIds,
                    reason: reason || 'Manual route resequencing by dispatcher',
                },
            });
        }
        return {
            success: true,
            updatedCount: pickupIds.length,
            date,
            employeeProfileId,
        };
    }
    async getFleetSummary(date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            throw new BadRequestException('Date must be in YYYY-MM-DD format.');
        }
        const vehicles = await this.vehicleModel.find().lean();
        const pickupsOnDate = await this.pickupModel
            .find({
            scheduledDate: date,
            status: { $in: EMPLOYEE_DAY_LOAD_STATUSES },
        })
            .select('pickupCode status estimatedWeightSnapshot assignment')
            .lean();
        const fleet = vehicles.map((v) => {
            const reg = v.registrationNumber;
            const assignedPickups = pickupsOnDate.filter((p) => p.assignment?.vehicleNumber === reg);
            let totalKg = 0;
            for (const p of assignedPickups) {
                const estMax = p.estimatedWeightSnapshot?.maxGrams || 20000;
                totalKg += estMax / 1000;
            }
            totalKg = Math.round(totalKg * 10) / 10;
            const capacityKg = v.capacityKg || 500;
            const utilizationPercent = Math.round((totalKg / capacityKg) * 100);
            let status = 'AVAILABLE';
            if (utilizationPercent > 100 || assignedPickups.length > v.maxStops) {
                status = 'OVERLOADED';
            }
            else if (assignedPickups.length > 0) {
                status = 'ACTIVE';
            }
            const assignedEmployeeName = assignedPickups[0]?.assignment?.employeeName || null;
            return {
                id: String(v._id),
                name: v.name || v.vehicleType,
                registrationNumber: v.registrationNumber,
                vehicleType: v.vehicleType,
                divisionId: v.divisionId ? String(v.divisionId) : null,
                capacityKg,
                maxStops: v.maxStops,
                assignedStops: assignedPickups.length,
                totalEstimatedKg: totalKg,
                utilizationPercent,
                status,
                assignedEmployeeName,
            };
        });
        return {
            date,
            totalVehicles: vehicles.length,
            activeVehicles: fleet.filter((f) => f.status !== 'AVAILABLE').length,
            vehicles: fleet,
        };
    }
};
RouteRunsService = RouteRunsService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(RouteRun.name)),
    __param(1, InjectModel(RouteSchedule.name)),
    __param(2, InjectModel(Vehicle.name)),
    __param(3, InjectModel(Pickup.name)),
    __param(4, InjectModel(PickupEvent.name)),
    __param(6, Optional()),
    __param(6, InjectModel(EmployeeProfile.name)),
    __param(7, Optional()),
    __param(7, InjectModel(User.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model,
        Model,
        HolidayService,
        Model,
        Model])
], RouteRunsService);
export { RouteRunsService };
//# sourceMappingURL=route-runs.service.js.map