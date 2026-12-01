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
var AvailabilityService_1;
import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { OrderClassificationService } from './order-classification.service.js';
import { DivisionService } from './division.service.js';
import { RouteScheduleService } from './route-schedule.service.js';
import { HolidayService } from './holiday.service.js';
import { AppSettingsService } from './app-settings.service.js';
import { Address } from '../../customers/schemas/address.schema.js';
import { CustomerProfile } from '../../customers/schemas/customer-profile.schema.js';
import { WeightRange } from '../../catalog/schemas/weight-range.schema.js';
import { TimeSlot } from '../../catalog/schemas/time-slot.schema.js';
import { Pickup } from '../../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../../pickups/schemas/pickup-status.enum.js';
import { EmployeeProfile, EmployeeStatus } from '../../employees/schemas/employee-profile.schema.js';
import { EmployeeDocument, DocumentStatus } from '../../employees/schemas/employee-document.schema.js';
import { User, UserStatus } from '../../identity/schemas/user.schema.js';
import { maxPickupsPerEmployeePerDay } from '../../../common/utils/capacity.util.js';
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
let AvailabilityService = AvailabilityService_1 = class AvailabilityService {
    addressModel;
    weightRangeModel;
    timeSlotModel;
    pickupModel;
    classificationService;
    divisionService;
    routeScheduleService;
    holidayService;
    settingsService;
    employeeProfileModel;
    userModel;
    employeeDocModel;
    customerProfileModel;
    logger = new Logger(AvailabilityService_1.name);
    constructor(addressModel, weightRangeModel, timeSlotModel, pickupModel, classificationService, divisionService, routeScheduleService, holidayService, settingsService, employeeProfileModel, userModel, employeeDocModel, customerProfileModel) {
        this.addressModel = addressModel;
        this.weightRangeModel = weightRangeModel;
        this.timeSlotModel = timeSlotModel;
        this.pickupModel = pickupModel;
        this.classificationService = classificationService;
        this.divisionService = divisionService;
        this.routeScheduleService = routeScheduleService;
        this.holidayService = holidayService;
        this.settingsService = settingsService;
        this.employeeProfileModel = employeeProfileModel;
        this.userModel = userModel;
        this.employeeDocModel = employeeDocModel;
        this.customerProfileModel = customerProfileModel;
    }
    async getEmployeeAvailability(employeeProfileId, date, excludePickupId) {
        if (!isValidObjectId(employeeProfileId) || !this.employeeProfileModel || !this.userModel)
            throw new NotFoundException('Employee profile not found.');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
            throw new BadRequestException('Date must be in YYYY-MM-DD format.');
        const parsed = new Date(`${date}T00:00:00.000Z`);
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)
            throw new BadRequestException('Select a valid date.');
        if (excludePickupId && !isValidObjectId(excludePickupId))
            throw new BadRequestException('Invalid pickup exclusion.');
        const employee = await this.employeeProfileModel.findById(employeeProfileId).lean();
        if (!employee)
            throw new NotFoundException('Employee profile not found.');
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        const completedStart = new Date(`${today}T00:00:00+05:30`);
        const completedEnd = new Date(completedStart.getTime() + 86_400_000);
        const exclusion = excludePickupId ? { _id: { $ne: excludePickupId } } : {};
        const employeeFilter = { 'assignment.employeeProfileId': employeeProfileId };
        const [account, workingDays, holiday, rules, slots, datePickups, globalDatePickups, activeCount, scheduledCount, inProgressCount, completedToday, upcoming] = await Promise.all([
            this.userModel.findById(employee.userId).select('status').lean(),
            this.settingsService.getWorkingDays(),
            this.holidayService.isHoliday(date),
            this.settingsService.getOrderRules(),
            this.timeSlotModel.find({ isActive: true }).sort({ startTime: 1 }).lean(),
            this.pickupModel.find({ ...employeeFilter, scheduledDate: date, status: { $in: EMPLOYEE_DAY_LOAD_STATUSES }, ...exclusion }).select('pickupCode status scheduledDate timeSlotId timeSlotSnapshot addressSnapshot.city assignment.assignedAt').sort({ 'timeSlotSnapshot.startTime': 1, _id: 1 }).lean(),
            this.pickupModel.find({ scheduledDate: date, status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] }, ...exclusion }).select('timeSlotId').lean(),
            this.pickupModel.countDocuments({ ...employeeFilter, status: { $in: EMPLOYEE_ACTIVE_STATUSES } }),
            this.pickupModel.countDocuments({ ...employeeFilter, status: PickupStatus.ASSIGNED }),
            this.pickupModel.countDocuments({ ...employeeFilter, status: { $in: EMPLOYEE_IN_PROGRESS_STATUSES } }),
            this.pickupModel.countDocuments({ ...employeeFilter, status: PickupStatus.COMPLETED, 'timestamps.completedAt': { $gte: completedStart, $lt: completedEnd } }),
            this.pickupModel.find({ ...employeeFilter, scheduledDate: { $gte: today }, status: { $in: EMPLOYEE_ACTIVE_STATUSES } }).select('pickupCode status scheduledDate timeSlotSnapshot.displayLabel addressSnapshot.city').sort({ scheduledDate: 1, 'timeSlotSnapshot.startTime': 1, _id: 1 }).limit(20).lean(),
        ]);
        const weekday = parsed.getUTCDay() || 7;
        const workingDay = workingDays.includes(weekday);
        const dailyLimit = maxPickupsPerEmployeePerDay();
        const dayLoad = datePickups.length;
        const accountActive = account?.status === UserStatus.ACTIVE;
        const profileApproved = employee.status === EmployeeStatus.APPROVED;
        const dutyActive = Boolean(employee.onDuty);
        const baseReasons = [
            ...(date < today ? ['PAST_DATE'] : []),
            ...(!workingDay ? ['NON_WORKING_DAY'] : []),
            ...(holiday ? ['HOLIDAY'] : []),
            ...(!accountActive ? ['ACCOUNT_NOT_ACTIVE'] : []),
            ...(!profileApproved ? ['PROFILE_NOT_APPROVED'] : []),
            ...(!dutyActive ? ['OFF_DUTY'] : []),
            ...(dayLoad >= dailyLimit ? ['DAY_CAPACITY_REACHED'] : []),
        ];
        const globalBySlot = new Map();
        for (const pickup of globalDatePickups) {
            const id = String(pickup.timeSlotId || '');
            globalBySlot.set(id, (globalBySlot.get(id) || 0) + 1);
        }
        const employeeBySlot = new Map();
        for (const pickup of datePickups) {
            const id = String(pickup.timeSlotId || '');
            const rows = employeeBySlot.get(id) ?? [];
            rows.push(pickup);
            employeeBySlot.set(id, rows);
        }
        const slotRows = slots.map((slot) => {
            const id = String(slot._id);
            const globalBooked = globalBySlot.get(id) || 0;
            const employeeBookings = employeeBySlot.get(id) ?? [];
            const reasons = [
                ...baseReasons,
                ...(globalBooked >= Number(slot.maxPickups) ? ['GLOBAL_SLOT_FULL'] : []),
                ...(employeeBookings.length >= rules.maxPickupsPerEmployeeSlot ? ['EMPLOYEE_SLOT_FULL'] : []),
            ];
            return {
                id,
                displayLabel: slot.displayLabel,
                startTime: slot.startTime,
                endTime: slot.endTime,
                isAvailable: reasons.length === 0,
                reasons,
                globalCapacity: Number(slot.maxPickups),
                globalBooked,
                globalRemaining: Math.max(0, Number(slot.maxPickups) - globalBooked),
                employeeSlotCapacity: rules.maxPickupsPerEmployeeSlot,
                employeeBooked: employeeBookings.length,
                employeeRemaining: Math.max(0, rules.maxPickupsPerEmployeeSlot - employeeBookings.length),
                bookings: employeeBookings.map((pickup) => ({ id: String(pickup._id), pickupCode: pickup.pickupCode, status: pickup.status, scheduledDate: pickup.scheduledDate, timeSlot: pickup.timeSlotSnapshot?.displayLabel ?? null, city: pickup.addressSnapshot?.city ?? null })),
            };
        });
        return {
            employee: { id: String(employee._id), employeeCode: employee.employeeCode, fullName: employee.fullName, accountStatus: account?.status ?? null, profileStatus: employee.status, onDuty: dutyActive, dutyChangedAt: employee.dutyChangedAt ?? null },
            date,
            timezone: 'Asia/Kolkata',
            restrictions: { workingDay, holiday, holidayCoverage: 'GLOBAL_ONLY_EMPLOYEE_AREA_UNAVAILABLE', reasons: baseReasons },
            capacity: { dailyLimit, dayLoad, remaining: Math.max(0, dailyLimit - dayLoad), employeeSlotLimit: rules.maxPickupsPerEmployeeSlot },
            slots: slotRows,
            workload: { activeAssigned: activeCount, scheduled: scheduledCount, inProgress: inProgressCount, completedToday, upcoming },
            excludedPickupId: excludePickupId ?? null,
        };
    }
    async getAvailability(addressId, weightRangeId) {
        const address = await this.addressModel.findById(addressId);
        if (!address) {
            throw new NotFoundException(`Address with ID ${addressId} not found`);
        }
        const weightRange = await this.weightRangeModel.findById(weightRangeId);
        if (!weightRange) {
            throw new NotFoundException(`Weight range with ID ${weightRangeId} not found`);
        }
        const classification = await this.classificationService.classify({
            minGrams: weightRange.minGrams,
            maxGrams: weightRange.maxGrams,
        });
        if (classification.orderType === 'BULK') {
            return this.getBulkSlotsAvailability(address);
        }
        else {
            return this.getWeeklyRouteDaysAvailability(address);
        }
    }
    async getBulkSlotsAvailability(address) {
        const todayParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
        const part = (type) => todayParts.find((item) => item.type === type)?.value;
        const today = new Date(`${part('year')}-${part('month')}-${part('day')}T00:00:00.000Z`);
        const dates = [];
        const workingDays = await this.settingsService.getWorkingDays();
        const division = await this.divisionService.findDivisionForAddress({ pincode: address.pincode, location: address.location });
        for (let i = 0; i < 7; i++) {
            const d = new Date(today);
            d.setUTCDate(today.getUTCDate() + i);
            const iso = d.toISOString().split('T')[0];
            const weekdayNumber = d.getUTCDay() || 7;
            if (!workingDays.includes(weekdayNumber) || await this.holidayService.isHoliday(iso, undefined, division?._id?.toString()))
                continue;
            const weekday = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
            const dayNum = d.getUTCDate();
            const monthStr = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
            const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : weekday;
            dates.push({ iso, label, dayNum, monthStr, weekday });
        }
        const allSlots = await this.timeSlotModel.find({ isActive: true }).sort({ startTime: 1 });
        const slotsByDate = {};
        await Promise.all(dates.map(async (date) => {
            slotsByDate[date.iso] = await Promise.all(allSlots.map(async (slot) => {
                const count = await this.pickupModel.countDocuments({ scheduledDate: date.iso, timeSlotId: slot._id.toString(), status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] } });
                const remaining = Math.max(0, slot.maxPickups - count);
                return { id: slot._id.toString(), isAvailable: remaining > 0, remaining };
            }));
        }));
        const formattedSlots = allSlots.map((s) => {
            const startHour = parseInt(s.startTime.split(':')[0], 10);
            let period = 'morning';
            if (startHour >= 12 && startHour < 17)
                period = 'afternoon';
            else if (startHour >= 17)
                period = 'evening';
            return {
                id: s._id.toString(),
                period,
                displayLabel: s.displayLabel,
                startTime: s.startTime,
                endTime: s.endTime,
                isAvailable: dates.some((date) => slotsByDate[date.iso]?.some((slot) => slot.id === s._id.toString() && slot.isAvailable)),
            };
        });
        return {
            mode: 'SLOTS',
            slotsMode: {
                dates,
                timeSlots: formattedSlots,
                slotsByDate,
            },
        };
    }
    async getWeeklyRouteDaysAvailability(address) {
        const division = await this.divisionService.findDivisionForAddress({
            pincode: address.pincode,
            location: address.location,
        });
        if (!division) {
            return {
                mode: 'ROUTE_DAYS',
                outOfCoverage: true,
                helperText: 'We will confirm a collection day for your area shortly.',
                routeDaysMode: {
                    dates: [],
                },
            };
        }
        const schedules = await this.routeScheduleService.findByDivision(division._id.toString());
        if (!schedules.length) {
            return {
                mode: 'ROUTE_DAYS',
                outOfCoverage: true,
                helperText: 'We will confirm a collection day for your area shortly.',
                routeDaysMode: {
                    dates: [],
                    divisionName: division.name,
                },
            };
        }
        const scheduledWeekdays = new Set(schedules.map((s) => s.weekday));
        const today = new Date();
        const candidateDates = [];
        for (let i = 1; i <= 21; i++) {
            const d = new Date(today);
            d.setDate(today.getDate() + i);
            const jsDay = d.getDay();
            const weekdayNum = jsDay === 0 ? 7 : jsDay;
            if (scheduledWeekdays.has(weekdayNum)) {
                const iso = d.toISOString().split('T')[0];
                const sched = schedules.find((s) => s.weekday === weekdayNum);
                const vehicleId = sched?.vehicleId?._id?.toString() || sched?.vehicleId?.toString();
                const isHol = await this.holidayService.isHoliday(iso, vehicleId, division._id.toString());
                if (!isHol) {
                    const weekdayStr = d.toLocaleDateString('en-US', { weekday: 'short' });
                    const dayNum = d.getDate();
                    const monthStr = d.toLocaleDateString('en-US', { month: 'short' });
                    candidateDates.push({
                        iso,
                        weekday: weekdayStr,
                        dayNum,
                        monthStr,
                        windowLabel: `${sched?.windowStart || '09:00'} – ${sched?.windowEnd || '13:00'}`,
                        startTime: sched?.windowStart || '09:00',
                        endTime: sched?.windowEnd || '13:00',
                        routeScheduleId: sched?._id?.toString(),
                    });
                    if (candidateDates.length >= 3) {
                        break;
                    }
                }
            }
        }
        return {
            mode: 'ROUTE_DAYS',
            helperText: 'We collect from your area on these days.',
            routeDaysMode: {
                dates: candidateDates,
                divisionName: division.name,
            },
        };
    }
    async getDailyDispatchSummary(date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            throw new BadRequestException('Date must be in YYYY-MM-DD format.');
        }
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date());
        const unassignedFilter = {
            scheduledDate: date,
            status: { $in: [PickupStatus.REQUESTED, PickupStatus.SCHEDULED] },
            $or: [
                { unassigned: true },
                { needsAdminReview: true },
                { 'assignment.employeeProfileId': { $exists: false } },
                { 'assignment.employeeProfileId': null },
            ],
        };
        const assignedFilter = {
            scheduledDate: date,
            status: PickupStatus.ASSIGNED,
            'assignment.employeeProfileId': { $exists: true, $ne: null },
        };
        const inProgressFilter = {
            scheduledDate: date,
            status: { $in: EMPLOYEE_IN_PROGRESS_STATUSES },
        };
        const completedFilter = {
            scheduledDate: date,
            status: PickupStatus.COMPLETED,
        };
        const cancelledFilter = {
            scheduledDate: date,
            status: { $in: [PickupStatus.CANCELLED, PickupStatus.FAILED] },
        };
        const overdueFilter = {
            scheduledDate: { $lt: today },
            status: { $nin: [PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED] },
        };
        const [unassigned, assigned, inProgress, completed, cancelled, overdue, totalScheduled, employees,] = await Promise.all([
            this.pickupModel.countDocuments(unassignedFilter),
            this.pickupModel.countDocuments(assignedFilter),
            this.pickupModel.countDocuments(inProgressFilter),
            this.pickupModel.countDocuments(completedFilter),
            this.pickupModel.countDocuments(cancelledFilter),
            this.pickupModel.countDocuments(overdueFilter),
            this.pickupModel.countDocuments({
                scheduledDate: date,
                status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] },
            }),
            this.employeeProfileModel
                ? this.employeeProfileModel.find({ status: EmployeeStatus.APPROVED }).lean()
                : Promise.resolve([]),
        ]);
        const dailyLimit = maxPickupsPerEmployeePerDay();
        let availableEmployees = 0;
        let onDutyEmployees = 0;
        if (employees.length > 0) {
            const onDuty = employees.filter((e) => e.onDuty);
            onDutyEmployees = onDuty.length;
            const counts = await Promise.all(onDuty.map((e) => this.pickupModel.countDocuments({
                'assignment.employeeProfileId': e._id.toString(),
                scheduledDate: date,
                status: { $in: EMPLOYEE_DAY_LOAD_STATUSES },
            })));
            availableEmployees = counts.filter((c) => c < dailyLimit).length;
        }
        return {
            date,
            today,
            totalScheduled,
            unassigned,
            assigned,
            inProgress,
            completed,
            cancelled,
            overdue,
            availableEmployees,
            onDutyEmployees,
            dailyLimit,
        };
    }
    async getEmployeeWorkloads(date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            throw new BadRequestException('Date must be in YYYY-MM-DD format.');
        }
        if (!this.employeeProfileModel || !this.userModel) {
            return { date, dailyLimit: maxPickupsPerEmployeePerDay(), items: [] };
        }
        const employees = await this.employeeProfileModel
            .find({ status: EmployeeStatus.APPROVED })
            .sort({ fullName: 1 })
            .lean();
        const dailyLimit = maxPickupsPerEmployeePerDay();
        const rules = await this.settingsService.getOrderRules();
        const maxSlotLimit = rules.maxPickupsPerEmployeeSlot || 2;
        const userIds = employees.map((e) => e.userId);
        const users = await this.userModel.find({ _id: { $in: userIds } }).select('status isLoggedIn mobile').lean();
        const userMap = new Map();
        for (const u of users) {
            userMap.set(String(u._id), u);
        }
        const docsMap = new Map();
        if (this.employeeDocModel) {
            const allDocs = await this.employeeDocModel
                .find({
                employeeProfileId: { $in: employees.map((e) => e._id.toString()) },
                isCurrent: true,
                status: DocumentStatus.VERIFIED,
            })
                .lean();
            const now = new Date();
            for (const d of allDocs) {
                const empId = String(d.employeeProfileId);
                if (d.expiresOn && new Date(d.expiresOn) < now) {
                    docsMap.set(empId, false);
                }
            }
        }
        const items = await Promise.all(employees.map(async (emp) => {
            const empId = String(emp._id);
            const user = userMap.get(String(emp.userId));
            const loggedIn = Boolean(user?.isLoggedIn);
            const onDuty = Boolean(emp.onDuty);
            const docsValid = docsMap.get(empId) !== false;
            const pickups = await this.pickupModel
                .find({
                'assignment.employeeProfileId': empId,
                scheduledDate: date,
                status: { $in: EMPLOYEE_DAY_LOAD_STATUSES },
            })
                .select('pickupCode status timeSlotId timeSlotSnapshot')
                .lean();
            const assignedCount = pickups.length;
            const remainingCapacity = Math.max(0, dailyLimit - assignedCount);
            const utilizationPercent = dailyLimit > 0 ? Math.min(100, Math.round((assignedCount / dailyLimit) * 100)) : 0;
            const slotDistribution = {};
            for (const p of pickups) {
                const sId = String(p.timeSlotId || 'unspecified');
                slotDistribution[sId] = (slotDistribution[sId] || 0) + 1;
            }
            const slotConflicts = [];
            for (const [sId, count] of Object.entries(slotDistribution)) {
                if (count >= maxSlotLimit && sId !== 'unspecified') {
                    slotConflicts.push(sId);
                }
            }
            const eligible = user?.status === UserStatus.ACTIVE &&
                onDuty &&
                docsValid &&
                remainingCapacity > 0;
            return {
                id: empId,
                divisionId: emp.divisionId ? String(emp.divisionId) : null,
                code: emp.employeeCode || '—',
                name: emp.fullName || '—',
                phone: user?.mobile || '',
                loggedIn,
                onDuty,
                documentsValid: docsValid,
                eligible,
                dailyLimit,
                assignedCount,
                remainingCapacity,
                utilizationPercent,
                slotDistribution,
                slotConflicts,
                activePickupCodes: pickups.map((p) => p.pickupCode),
            };
        }));
        items.sort((a, b) => {
            if (a.onDuty !== b.onDuty)
                return a.onDuty ? -1 : 1;
            return b.remainingCapacity - a.remainingCapacity;
        });
        return {
            date,
            dailyLimit,
            items,
        };
    }
    async getDailyPickups(options) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(options.date)) {
            throw new BadRequestException('Date must be in YYYY-MM-DD format.');
        }
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date());
        const filter = {};
        if (options.includeOverdue && options.date === today) {
            filter.$or = [
                { scheduledDate: options.date },
                {
                    scheduledDate: { $lt: today },
                    status: { $nin: [PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED] },
                },
            ];
        }
        else {
            filter.scheduledDate = options.date;
        }
        if (options.status && options.status !== 'ALL') {
            if (options.status === 'UNASSIGNED') {
                const unassignedCondition = {
                    status: { $in: [PickupStatus.REQUESTED, PickupStatus.SCHEDULED] },
                    $or: [
                        { unassigned: true },
                        { needsAdminReview: true },
                        { 'assignment.employeeProfileId': { $exists: false } },
                        { 'assignment.employeeProfileId': null },
                    ],
                };
                if (filter.$or) {
                    filter.$and = [{ $or: filter.$or }, unassignedCondition];
                    delete filter.$or;
                }
                else {
                    Object.assign(filter, unassignedCondition);
                }
            }
            else if (options.status === 'ASSIGNED') {
                filter.status = PickupStatus.ASSIGNED;
                filter['assignment.employeeProfileId'] = { $exists: true, $ne: null };
            }
            else if (options.status === 'IN_PROGRESS') {
                filter.status = { $in: EMPLOYEE_IN_PROGRESS_STATUSES };
            }
            else if (options.status === 'COMPLETED') {
                filter.status = PickupStatus.COMPLETED;
            }
            else if (options.status === 'CANCELLED') {
                filter.status = { $in: [PickupStatus.CANCELLED, PickupStatus.FAILED] };
            }
            else if (Object.values(PickupStatus).includes(options.status)) {
                filter.status = options.status;
            }
        }
        if (options.timeSlotId) {
            filter.timeSlotId = options.timeSlotId;
        }
        if (options.employeeId) {
            filter['assignment.employeeProfileId'] = options.employeeId;
        }
        if (options.q) {
            const regex = { $regex: options.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
            const searchOr = [
                { pickupCode: regex },
                { customerName: regex },
                { customerPhone: regex },
                { 'addressSnapshot.line1': regex },
                { 'addressSnapshot.city': regex },
                { 'assignment.employeeName': regex },
            ];
            if (filter.$and) {
                filter.$and.push({ $or: searchOr });
            }
            else if (filter.$or) {
                filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
                delete filter.$or;
            }
            else {
                filter.$or = searchOr;
            }
        }
        const pickups = await this.pickupModel
            .find(filter)
            .populate('categories')
            .sort({ scheduledDate: 1, 'timeSlotSnapshot.startTime': 1, createdAt: -1 })
            .lean();
        const customerIds = [...new Set(pickups.map((p) => String(p.customerId)).filter(isValidObjectId))];
        const profiles = customerIds.length && this.customerProfileModel
            ? await this.customerProfileModel.find({ userId: { $in: customerIds } }).select('userId fullName').lean()
            : [];
        const validName = (value) => typeof value === 'string' ? value.trim() || undefined : undefined;
        const customerNames = new Map(profiles.map((profile) => [String(profile.userId), validName(profile.fullName)]));
        return pickups.map((p) => {
            const isOverdue = p.scheduledDate < today &&
                ![PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED].includes(p.status);
            const coords = p.addressSnapshot?.location?.coordinates;
            const hasCoords = Array.isArray(coords) &&
                coords.length >= 2 &&
                Number.isFinite(coords[0]) &&
                Number.isFinite(coords[1]) &&
                !(coords[0] === 0 && coords[1] === 0);
            const lat = hasCoords ? coords[1] : undefined;
            const lng = hasCoords ? coords[0] : undefined;
            const addressText = [
                p.addressSnapshot?.houseNumber,
                p.addressSnapshot?.line1,
                p.addressSnapshot?.line2,
                p.addressSnapshot?.city,
            ]
                .filter(Boolean)
                .join(', ');
            const destination = hasCoords ? `${lat},${lng}` : encodeURIComponent(addressText || '');
            return {
                ...p,
                customerName: customerNames.get(String(p.customerId)) || validName(p.customerName) || validName(p.addressSnapshot?.name) || 'Customer',
                isOverdue,
                coordinates: hasCoords ? { lat, lng } : null,
                hasCoordinates: hasCoords,
                directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`,
                mapUrl: `https://www.google.com/maps/search/?api=1&query=${destination}`,
            };
        });
    }
};
AvailabilityService = AvailabilityService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(Address.name)),
    __param(1, InjectModel(WeightRange.name)),
    __param(2, InjectModel(TimeSlot.name)),
    __param(3, InjectModel(Pickup.name)),
    __param(9, Optional()),
    __param(9, InjectModel(EmployeeProfile.name)),
    __param(10, Optional()),
    __param(10, InjectModel(User.name)),
    __param(11, Optional()),
    __param(11, InjectModel(EmployeeDocument.name)),
    __param(12, Optional()),
    __param(12, InjectModel(CustomerProfile.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model,
        OrderClassificationService,
        DivisionService,
        RouteScheduleService,
        HolidayService,
        AppSettingsService,
        Model,
        Model,
        Model,
        Model])
], AvailabilityService);
export { AvailabilityService };
//# sourceMappingURL=availability.service.js.map