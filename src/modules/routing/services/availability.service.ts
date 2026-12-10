import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { OrderClassificationService } from './order-classification.service.js';
import { DivisionService } from './division.service.js';
import { RouteScheduleService } from './route-schedule.service.js';
import { HolidayService } from './holiday.service.js';
import { AppSettingsService } from './app-settings.service.js';
import { Address, AddressDocument } from '../../customers/schemas/address.schema.js';
import { CustomerProfile, CustomerProfileDocument } from '../../customers/schemas/customer-profile.schema.js';
import { WeightRange, WeightRangeDocument } from '../../catalog/schemas/weight-range.schema.js';
import { TimeSlot, TimeSlotDocument } from '../../catalog/schemas/time-slot.schema.js';
import { Pickup, PickupDocument } from '../../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../../pickups/schemas/pickup-status.enum.js';
import { EmployeeProfile, EmployeeProfileDocument, EmployeeStatus } from '../../employees/schemas/employee-profile.schema.js';
import { PaymentInstruction, type PaymentInstructionDocument } from '../../payment-authorization/payment-authorization.schema.js';
import { EmployeeDocument, EmployeeDocumentDocument, DocumentStatus } from '../../employees/schemas/employee-document.schema.js';
import { User, UserDocument, UserStatus } from '../../identity/schemas/user.schema.js';
import { maxPickupsPerEmployeePerDay } from '../../../common/utils/capacity.util.js';
import { formatTimeSlotLabel, parseTimeToMinutes } from '../../../common/utils/time-slot-format.util.js';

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

export interface AvailabilityResponse {
  mode: 'SLOTS' | 'ROUTE_DAYS';
  helperText?: string;
  outOfCoverage?: boolean;
  slotsMode?: {
    dates: Array<{
      iso: string;
      label: string;
      dayNum: number;
      monthStr: string;
      weekday: string;
    }>;
    timeSlots: Array<{
      id: string;
      period: 'morning' | 'afternoon' | 'evening';
      displayLabel: string;
      startTime: string;
      endTime: string;
      isAvailable: boolean;
    }>;
    slotsByDate?: Record<string, Array<{ id: string; isAvailable: boolean; remaining: number }>>;
  };
  routeDaysMode?: {
    dates: Array<{
      iso: string;
      weekday: string;
      dayNum: number;
      monthStr: string;
      windowLabel: string; // e.g. "9:00 AM – 1:00 PM"
      startTime: string;
      endTime: string;
      routeScheduleId?: string;
    }>;
    divisionName?: string;
  };
}

@Injectable()
export class AvailabilityService {
  private readonly logger = new Logger(AvailabilityService.name);

  constructor(
    @InjectModel(Address.name)
    private readonly addressModel: Model<AddressDocument>,
    @InjectModel(WeightRange.name)
    private readonly weightRangeModel: Model<WeightRangeDocument>,
    @InjectModel(TimeSlot.name)
    private readonly timeSlotModel: Model<TimeSlotDocument>,
    @InjectModel(Pickup.name)
    private readonly pickupModel: Model<PickupDocument>,
    private readonly classificationService: OrderClassificationService,
    private readonly divisionService: DivisionService,
    private readonly routeScheduleService: RouteScheduleService,
    private readonly holidayService: HolidayService,
    private readonly settingsService: AppSettingsService,
    @Optional() @InjectModel(EmployeeProfile.name)
    private readonly employeeProfileModel?: Model<EmployeeProfileDocument>,
    @Optional() @InjectModel(User.name)
    private readonly userModel?: Model<UserDocument>,
    @Optional() @InjectModel(EmployeeDocument.name)
    private readonly employeeDocModel?: Model<EmployeeDocumentDocument>,
    @Optional() @InjectModel(CustomerProfile.name)
    private readonly customerProfileModel?: Model<CustomerProfileDocument>,
    @Optional() @InjectModel(PaymentInstruction.name)
    private readonly paymentInstructionModel?: Model<PaymentInstructionDocument>,
  ) {}

  /**
   * Read-only employee/date availability. Uses the same slot, working-day, holiday and capacity
   * configuration as customer booking; assignment mutations still revalidate their own rules.
   */
  async getEmployeeAvailability(employeeProfileId: string, date: string, excludePickupId?: string) {
    if (!isValidObjectId(employeeProfileId) || !this.employeeProfileModel || !this.userModel) throw new NotFoundException('Employee profile not found.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Date must be in YYYY-MM-DD format.');
    const parsed = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new BadRequestException('Select a valid date.');
    if (excludePickupId && !isValidObjectId(excludePickupId)) throw new BadRequestException('Invalid pickup exclusion.');
    const employee = await this.employeeProfileModel.findById(employeeProfileId).lean();
    if (!employee) throw new NotFoundException('Employee profile not found.');
    const paymentBlocked = this.paymentInstructionModel
      ? Boolean(await this.paymentInstructionModel.exists({ employeeProfileId,
        state: { $nin: ['SUCCESSFUL'] } }))
      : process.env.ENABLE_TRANSACTION_AUTHORIZATION === 'true';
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
      this.timeSlotModel.find({ isActive: true, isArchived: { $ne: true } }).sort({ startMinutes: 1, startTime: 1, endMinutes: 1, _id: 1 }).lean(),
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
      ...(paymentBlocked ? ['UNRESOLVED_ONLINE_PAYMENT'] : []),
      ...(dayLoad >= dailyLimit ? ['DAY_CAPACITY_REACHED'] : []),
    ];
    const globalBySlot = new Map<string, number>();
    for (const pickup of globalDatePickups as any[]) {
      const id = String(pickup.timeSlotId || '');
      globalBySlot.set(id, (globalBySlot.get(id) || 0) + 1);
    }
    const employeeBySlot = new Map<string, any[]>();
    for (const pickup of datePickups as any[]) {
      const id = String(pickup.timeSlotId || '');
      const rows = employeeBySlot.get(id) ?? [];
      rows.push(pickup);
      employeeBySlot.set(id, rows);
    }
    const slotRows = slots.map((slot: any) => {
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
        bookings: employeeBookings.map((pickup: any) => ({ id: String(pickup._id), pickupCode: pickup.pickupCode, status: pickup.status, scheduledDate: pickup.scheduledDate, timeSlot: pickup.timeSlotSnapshot?.displayLabel ?? null, city: pickup.addressSnapshot?.city ?? null })),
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

  async getAvailability(addressId: string, weightRangeId?: string, estimatedPieceCount?: number): Promise<AvailabilityResponse> {
    const address = await this.addressModel.findById(addressId);
    if (!address) {
      throw new NotFoundException(`Address with ID ${addressId} not found`);
    }

    if (!weightRangeId && Number.isSafeInteger(estimatedPieceCount) && estimatedPieceCount! > 0) {
      return this.getWeeklyRouteDaysAvailability(address);
    }
    if (!weightRangeId) throw new BadRequestException('Provide a weight range or a positive piece estimate.');

    const weightRange = await this.weightRangeModel.findById(weightRangeId);
    if (!weightRange) {
      throw new NotFoundException(`Weight range with ID ${weightRangeId} not found`);
    }

    // 1. Classify order as BULK or WEEKLY
    const classification = await this.classificationService.classify({
      minGrams: weightRange.minGrams,
      maxGrams: weightRange.maxGrams,
    });

    if (classification.orderType === 'BULK') {
      return this.getBulkSlotsAvailability(address);
    } else {
      return this.getWeeklyRouteDaysAvailability(address);
    }
  }

  /**
   * Generates next 7 days and available time slots with capacity check.
   */
  private async getBulkSlotsAvailability(address: AddressDocument): Promise<AvailabilityResponse> {
    const todayParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const part = (type: string) => todayParts.find((item) => item.type === type)?.value;
    const today = new Date(`${part('year')}-${part('month')}-${part('day')}T00:00:00.000Z`);
    const [workingDays, division, allSlots] = await Promise.all([
      this.settingsService.getWorkingDays(),
      this.divisionService.findDivisionForAddress({ pincode: address.pincode, location: address.location }),
      this.timeSlotModel.find({ isActive: true, isArchived: { $ne: true } }).sort({ startMinutes: 1, startTime: 1, endMinutes: 1, _id: 1 }),
    ]);
    allSlots.sort((a, b) =>
      (parseTimeToMinutes(a.startTime) ?? Number.MAX_SAFE_INTEGER) - (parseTimeToMinutes(b.startTime) ?? Number.MAX_SAFE_INTEGER) ||
      (parseTimeToMinutes(a.endTime) ?? Number.MAX_SAFE_INTEGER) - (parseTimeToMinutes(b.endTime) ?? Number.MAX_SAFE_INTEGER) ||
      String(a._id).localeCompare(String(b._id)),
    );

    const candidateDates: Array<{ iso: string; label: string; dayNum: number; monthStr: string; weekday: string }> = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setUTCDate(today.getUTCDate() + i);
      const weekdayNumber = d.getUTCDay() || 7;
      if (!workingDays.includes(weekdayNumber)) continue;

      const iso = d.toISOString().split('T')[0];
      const weekday = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
      const dayNum = d.getUTCDate();
      const monthStr = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
      const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : weekday;
      candidateDates.push({ iso, label, dayNum, monthStr, weekday });
    }

    const holidayDates = await this.holidayService.getHolidayDates(
      candidateDates.map((date) => date.iso),
      undefined,
      division?._id?.toString(),
    );
    const dates = candidateDates.filter((date) => !holidayDates.has(date.iso));

    const slotsByDate: NonNullable<AvailabilityResponse['slotsMode']>['slotsByDate'] = {};
    if (dates.length && allSlots.length) {
      const dateIds = dates.map((date) => date.iso);
      const slotIds = allSlots.map((slot) => slot._id.toString());
      const groupedCounts = await this.pickupModel.aggregate<{
        _id: { scheduledDate: string; timeSlotId: string };
        count: number;
      }>([
        {
          $match: {
            scheduledDate: { $in: dateIds },
            timeSlotId: { $in: slotIds },
            status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] },
          },
        },
        {
          $group: {
            _id: { scheduledDate: '$scheduledDate', timeSlotId: '$timeSlotId' },
            count: { $sum: 1 },
          },
        },
      ]).exec();
      const countByDateAndSlot = new Map(
        groupedCounts.map((row) => [`${row._id.scheduledDate}\u0000${row._id.timeSlotId}`, row.count]),
      );

      for (const date of dates) {
        slotsByDate[date.iso] = allSlots.map((slot) => {
          const id = slot._id.toString();
          const count = countByDateAndSlot.get(`${date.iso}\u0000${id}`) || 0;
          const remaining = Math.max(0, slot.maxPickups - count);
          return { id, isAvailable: remaining > 0, remaining };
        });
      }
    }
    const formattedSlots = allSlots.map((s) => {
      const startHour = parseInt(s.startTime.split(':')[0], 10);
      let period: 'morning' | 'afternoon' | 'evening' = 'morning';
      if (startHour >= 12 && startHour < 17) period = 'afternoon';
      else if (startHour >= 17) period = 'evening';

      return {
        id: s._id.toString(),
        period,
        displayLabel: formatTimeSlotLabel(s.startTime, s.endTime),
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

  /**
   * Generates next 2-3 route collection days for the customer's division with holidays applied.
   */
  private async getWeeklyRouteDaysAvailability(address: AddressDocument): Promise<AvailabilityResponse> {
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

    // Scan next 21 days to find next 3 non-holiday schedule days
    for (let i = 1; i <= 21; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const jsDay = d.getDay();
      const weekdayNum = jsDay === 0 ? 7 : jsDay;

      if (scheduledWeekdays.has(weekdayNum)) {
        const iso = d.toISOString().split('T')[0];

        // Match schedule for window
        const sched = schedules.find((s) => s.weekday === weekdayNum);
        const vehicleId = (sched?.vehicleId as any)?._id?.toString() || (sched?.vehicleId as any)?.toString();

        const isHol = await this.holidayService.isHoliday(
          iso,
          vehicleId,
          division._id.toString(),
        );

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

  /**
   * Daily Dispatch Summary (Phase P3)
   * Provides authoritative counts for scheduled, unassigned, assigned, in-progress, completed,
   * cancelled, and overdue pickups, plus available/on-duty employee counts for a specific operational date.
   */
  async getDailyDispatchSummary(date: string) {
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

    const [
      unassigned,
      assigned,
      inProgress,
      completed,
      cancelled,
      overdue,
      totalScheduled,
      employees,
    ] = await Promise.all([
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
      const counts = await Promise.all(
        onDuty.map((e) =>
          this.pickupModel.countDocuments({
            'assignment.employeeProfileId': e._id.toString(),
            scheduledDate: date,
            status: { $in: EMPLOYEE_DAY_LOAD_STATUSES },
          }),
        ),
      );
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

  /**
   * Employee Workload Management (Phase P3)
   * Calculates real-time employee workload, capacity utilization, slot distribution,
   * and eligibility for all approved field employees on the selected date.
   */
  async getEmployeeWorkloads(date: string) {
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
    const userMap = new Map<string, any>();
    for (const u of users) {
      userMap.set(String(u._id), u);
    }

    const docsMap = new Map<string, boolean>();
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

    const items = await Promise.all(
      employees.map(async (emp) => {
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

        const slotDistribution: Record<string, number> = {};
        for (const p of pickups as any[]) {
          const sId = String(p.timeSlotId || 'unspecified');
          slotDistribution[sId] = (slotDistribution[sId] || 0) + 1;
        }

        const slotConflicts: string[] = [];
        for (const [sId, count] of Object.entries(slotDistribution)) {
          if (count >= maxSlotLimit && sId !== 'unspecified') {
            slotConflicts.push(sId);
          }
        }

        const eligible =
          user?.status === UserStatus.ACTIVE &&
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
      }),
    );

    items.sort((a, b) => {
      if (a.onDuty !== b.onDuty) return a.onDuty ? -1 : 1;
      return b.remainingCapacity - a.remainingCapacity;
    });

    return {
      date,
      dailyLimit,
      items,
    };
  }

  /**
   * Daily Pickups Board (Phase P3)
   * Returns pickups for a given date with status, slot, employee, and search filtering.
   */
  async getDailyPickups(options: {
    date: string;
    status?: string;
    timeSlotId?: string;
    employeeId?: string;
    q?: string;
    includeOverdue?: boolean;
  }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(options.date)) {
      throw new BadRequestException('Date must be in YYYY-MM-DD format.');
    }
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const filter: Record<string, any> = {};

    if (options.includeOverdue && options.date === today) {
      filter.$or = [
        { scheduledDate: options.date },
        {
          scheduledDate: { $lt: today },
          status: { $nin: [PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED] },
        },
      ];
    } else {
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
        } else {
          Object.assign(filter, unassignedCondition);
        }
      } else if (options.status === 'ASSIGNED') {
        filter.status = PickupStatus.ASSIGNED;
        filter['assignment.employeeProfileId'] = { $exists: true, $ne: null };
      } else if (options.status === 'IN_PROGRESS') {
        filter.status = { $in: EMPLOYEE_IN_PROGRESS_STATUSES };
      } else if (options.status === 'COMPLETED') {
        filter.status = PickupStatus.COMPLETED;
      } else if (options.status === 'CANCELLED') {
        filter.status = { $in: [PickupStatus.CANCELLED, PickupStatus.FAILED] };
      } else if (Object.values(PickupStatus).includes(options.status as PickupStatus)) {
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
      } else if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
        delete filter.$or;
      } else {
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
    const validName = (value: unknown): string | undefined =>
      typeof value === 'string' ? value.trim() || undefined : undefined;
    const customerNames = new Map(profiles.map((profile) => [String(profile.userId), validName(profile.fullName)]));

    return pickups.map((p: any) => {
      const isOverdue =
        p.scheduledDate < today &&
        ![PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED].includes(p.status);
      const coords = p.addressSnapshot?.location?.coordinates;
      const hasCoords =
        Array.isArray(coords) &&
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
}
