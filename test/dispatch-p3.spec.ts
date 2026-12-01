import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { AvailabilityService } from '../src/modules/routing/services/availability.service.js';
import { AdminRoutingController } from '../src/modules/routing/controllers/admin-routing.controller.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { DocumentStatus } from '../src/modules/employees/schemas/employee-document.schema.js';
import { UserStatus } from '../src/modules/identity/schemas/user.schema.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');

describe('Phase P3 — Dispatch Board & Employee Workload Management', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  const targetDate = '2026-11-20';

  function createAvailabilityServiceHarness(options?: {
    pickups?: any[];
    employees?: any[];
    users?: any[];
    docs?: any[];
    orderRules?: any;
  }) {
    const pickups = options?.pickups ?? [];
    const employees = options?.employees ?? [];
    const users = options?.users ?? [];
    const docs = options?.docs ?? [];
    const orderRules = options?.orderRules ?? { maxPickupsPerEmployeeSlot: 2 };

    const pickupModelMock: any = {
      countDocuments: vi.fn().mockImplementation((filter: any) => {
        if (filter.scheduledDate && typeof filter.scheduledDate === 'object' && filter.scheduledDate.$lt) {
          return Promise.resolve(pickups.filter((p) => p.isOverdue).length);
        }
        if (filter.status?.$in && Array.isArray(filter.status.$in) && filter.status.$in.includes(PickupStatus.REQUESTED)) {
          return Promise.resolve(pickups.filter((p) => p.status === PickupStatus.REQUESTED && p.scheduledDate === targetDate).length);
        }
        if (filter.status === PickupStatus.ASSIGNED) {
          return Promise.resolve(pickups.filter((p) => p.status === PickupStatus.ASSIGNED && p.scheduledDate === targetDate).length);
        }
        if (filter.status === PickupStatus.COMPLETED) {
          return Promise.resolve(pickups.filter((p) => p.status === PickupStatus.COMPLETED && p.scheduledDate === targetDate).length);
        }
        if (filter.status?.$in && Array.isArray(filter.status.$in) && filter.status.$in.includes(PickupStatus.CANCELLED)) {
          return Promise.resolve(pickups.filter((p) => [PickupStatus.CANCELLED, PickupStatus.FAILED].includes(p.status) && p.scheduledDate === targetDate).length);
        }
        if (filter.status?.$in && Array.isArray(filter.status.$in) && filter.status.$in.includes(PickupStatus.ON_THE_WAY)) {
          return Promise.resolve(pickups.filter((p) => p.status === PickupStatus.ON_THE_WAY && p.scheduledDate === targetDate).length);
        }
        if (filter.scheduledDate === targetDate && filter.status?.$nin) {
          return Promise.resolve(pickups.filter((p) => p.scheduledDate === targetDate && ![PickupStatus.CANCELLED, PickupStatus.FAILED].includes(p.status)).length);
        }
        if (filter['assignment.employeeProfileId']) {
          const empId = filter['assignment.employeeProfileId'];
          return Promise.resolve(pickups.filter((p) => p.assignment?.employeeProfileId === empId && p.scheduledDate === targetDate).length);
        }
        return Promise.resolve(0);
      }),
      find: vi.fn().mockImplementation((filter: any) => ({
        select: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        sort: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue(
          pickups.filter((p) => {
            if (filter['assignment.employeeProfileId'] && p.assignment?.employeeProfileId !== filter['assignment.employeeProfileId']) return false;
            if (filter.timeSlotId && p.timeSlotId !== filter.timeSlotId) return false;
            if (filter.status && typeof filter.status === 'string' && p.status !== filter.status) return false;
            return true;
          }),
        ),
      })),
    };

    const employeeProfileModelMock: any = {
      find: vi.fn().mockImplementation(() => ({
        sort: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue(employees),
      })),
    };

    const userModelMock: any = {
      find: vi.fn().mockImplementation(() => ({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue(users),
      })),
    };

    const employeeDocModelMock: any = {
      find: vi.fn().mockImplementation(() => ({
        lean: vi.fn().mockResolvedValue(docs),
      })),
    };

    const settingsServiceMock: any = {
      getOrderRules: vi.fn().mockResolvedValue(orderRules),
    };

    const service = new AvailabilityService(
      {} as any,
      {} as any,
      {} as any,
      pickupModelMock,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      settingsServiceMock,
      employeeProfileModelMock,
      userModelMock,
      employeeDocModelMock,
    );

    return { service, pickupModelMock, employeeProfileModelMock, userModelMock, employeeDocModelMock };
  }

  describe('1. Daily Dispatch Summary', () => {
    it('validates date format and throws BadRequestException on invalid date', async () => {
      const { service } = createAvailabilityServiceHarness();
      await expect(service.getDailyDispatchSummary('20-11-2026')).rejects.toThrow(BadRequestException);
      await expect(service.getDailyDispatchSummary('invalid')).rejects.toThrow(BadRequestException);
    });

    it('returns authoritative counts for unassigned, assigned, in-progress, completed, overdue, and employee capacities', async () => {
      const pickups = [
        { _id: OID(1), status: PickupStatus.REQUESTED, scheduledDate: targetDate },
        { _id: OID(2), status: PickupStatus.ASSIGNED, scheduledDate: targetDate, assignment: { employeeProfileId: OID(20) } },
        { _id: OID(3), status: PickupStatus.ON_THE_WAY, scheduledDate: targetDate, assignment: { employeeProfileId: OID(20) } },
        { _id: OID(4), status: PickupStatus.COMPLETED, scheduledDate: targetDate, assignment: { employeeProfileId: OID(21) } },
        { _id: OID(5), status: PickupStatus.CANCELLED, scheduledDate: targetDate },
        { _id: OID(6), status: PickupStatus.REQUESTED, scheduledDate: '2026-11-18', isOverdue: true },
      ];

      const employees = [
        { _id: OID(20), fullName: 'Ravi Kumar', employeeCode: 'EMP-001', onDuty: true, status: EmployeeStatus.APPROVED },
        { _id: OID(21), fullName: 'Suresh Babu', employeeCode: 'EMP-002', onDuty: true, status: EmployeeStatus.APPROVED },
        { _id: OID(22), fullName: 'Kalyan G', employeeCode: 'EMP-003', onDuty: false, status: EmployeeStatus.APPROVED },
      ];

      const { service } = createAvailabilityServiceHarness({ pickups, employees });
      const summary = await service.getDailyDispatchSummary(targetDate);

      expect(summary.date).toBe(targetDate);
      expect(summary.unassigned).toBe(1);
      expect(summary.assigned).toBe(1);
      expect(summary.inProgress).toBe(1);
      expect(summary.completed).toBe(1);
      expect(summary.cancelled).toBe(1);
      expect(summary.overdue).toBe(1);
      expect(summary.totalScheduled).toBe(4); // 4 active pickups on targetDate
      expect(summary.onDutyEmployees).toBe(2);
      expect(summary.availableEmployees).toBe(2); // both on-duty have capacity (< 3)
      expect(summary.dailyLimit).toBeGreaterThan(0);
    });
  });

  describe('2. Employee Workload Management', () => {
    it('calculates workload utilization, remaining capacity, slot distribution, and conflicts', async () => {
      const emp1Id = OID(20);
      const emp2Id = OID(21);
      const user1Id = OID(101);
      const user2Id = OID(102);

      const employees = [
        { _id: emp1Id, userId: user1Id, fullName: 'Ravi Kumar', employeeCode: 'EMP-001', onDuty: true, status: EmployeeStatus.APPROVED },
        { _id: emp2Id, userId: user2Id, fullName: 'Suresh Babu', employeeCode: 'EMP-002', onDuty: true, status: EmployeeStatus.APPROVED },
      ];

      const users = [
        { _id: user1Id, status: UserStatus.ACTIVE, isLoggedIn: true, mobile: '9876543210' },
        { _id: user2Id, status: UserStatus.ACTIVE, isLoggedIn: true, mobile: '9876543211' },
      ];

      // Employee 1 has 2 pickups in slot-morning (conflict: 2 bookings in 1 slot)
      const pickups = [
        { _id: OID(1), pickupCode: 'AK-101', status: PickupStatus.ASSIGNED, timeSlotId: 'slot-morning', assignment: { employeeProfileId: emp1Id } },
        { _id: OID(2), pickupCode: 'AK-102', status: PickupStatus.ASSIGNED, timeSlotId: 'slot-morning', assignment: { employeeProfileId: emp1Id } },
        { _id: OID(3), pickupCode: 'AK-103', status: PickupStatus.ASSIGNED, timeSlotId: 'slot-afternoon', assignment: { employeeProfileId: emp2Id } },
      ];

      const { service } = createAvailabilityServiceHarness({ employees, users, pickups });
      const result = await service.getEmployeeWorkloads(targetDate);

      expect(result.date).toBe(targetDate);
      expect(result.items.length).toBe(2);

      const ravi = result.items.find((i) => i.id === emp1Id);
      expect(ravi).toBeDefined();
      expect(ravi?.assignedCount).toBe(2);
      expect(ravi?.remainingCapacity).toBe(result.dailyLimit - 2);
      expect(ravi?.utilizationPercent).toBe(Math.round((2 / result.dailyLimit) * 100));
      expect(ravi?.slotDistribution['slot-morning']).toBe(2);
      expect(ravi?.slotConflicts).toContain('slot-morning'); // slot-morning has 2 >= 2
      expect(ravi?.eligible).toBe(true);

      const suresh = result.items.find((i) => i.id === emp2Id);
      expect(suresh).toBeDefined();
      expect(suresh?.assignedCount).toBe(1);
      expect(suresh?.slotConflicts.length).toBe(0);
    });

    it('marks employee as ineligible if required documents are expired or employee is off duty', async () => {
      const empId = OID(20);
      const userId = OID(101);

      const employees = [
        { _id: empId, userId, fullName: 'Ravi Kumar', employeeCode: 'EMP-001', onDuty: false, status: EmployeeStatus.APPROVED },
      ];
      const users = [{ _id: userId, status: UserStatus.ACTIVE, isLoggedIn: true, mobile: '9876543210' }];

      // Document expired in 2020
      const docs = [
        { employeeProfileId: empId, isCurrent: true, status: DocumentStatus.VERIFIED, expiresOn: new Date('2020-01-01') },
      ];

      const { service } = createAvailabilityServiceHarness({ employees, users, docs });
      const result = await service.getEmployeeWorkloads(targetDate);

      const item = result.items[0];
      expect(item.onDuty).toBe(false);
      expect(item.documentsValid).toBe(false);
      expect(item.eligible).toBe(false);
    });
  });

  describe('3. Daily Pickups Filtering & Search', () => {
    it('filters pickups by status and marks overdue pickups accurately', async () => {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

      const pickups = [
        {
          _id: OID(1),
          pickupCode: 'AK-001',
          status: PickupStatus.REQUESTED,
          scheduledDate: today,
          customerName: 'Anil Kumar',
          customerPhone: '9876543210',
          timeSlotId: 'slot-morning',
        },
        {
          _id: OID(2),
          pickupCode: 'AK-002',
          status: PickupStatus.ASSIGNED,
          scheduledDate: '2026-01-01', // past date
          customerName: 'Bhavani Prasad',
          customerPhone: '9876543211',
          timeSlotId: 'slot-afternoon',
          assignment: { employeeName: 'Ravi Kumar', employeeProfileId: OID(20) },
        },
      ];

      const { service } = createAvailabilityServiceHarness({ pickups });
      const items = await service.getDailyPickups({ date: today, includeOverdue: true });

      expect(items.length).toBe(2);
      const regular = items.find((i) => i.pickupCode === 'AK-001');
      const overdue = items.find((i) => i.pickupCode === 'AK-002');

      expect(regular?.isOverdue).toBe(false);
      expect(overdue?.isOverdue).toBe(true);
    });
  });

  describe('4. AdminRoutingController Dispatch Endpoints', () => {
    it('controller delegates daily-summary, workload, and daily-pickups to availability service', async () => {
      const availabilityServiceMock: any = {
        getDailyDispatchSummary: vi.fn().mockResolvedValue({ totalScheduled: 5, unassigned: 2 }),
        getEmployeeWorkloads: vi.fn().mockResolvedValue({ items: [] }),
        getDailyPickups: vi.fn().mockResolvedValue([]),
      };

      const pickupModelMock: any = {
        find: vi.fn().mockReturnValue({
          populate: vi.fn().mockReturnThis(),
          sort: vi.fn().mockResolvedValue([]),
        }),
      };

      const controller = new AdminRoutingController(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        availabilityServiceMock,
        {} as any,
        pickupModelMock,
      );

      const summary = await controller.getDailyDispatchSummary(targetDate);
      expect(availabilityServiceMock.getDailyDispatchSummary).toHaveBeenCalledWith(targetDate);
      expect(summary.totalScheduled).toBe(5);

      const workload = await controller.getEmployeeWorkloads(targetDate);
      expect(availabilityServiceMock.getEmployeeWorkloads).toHaveBeenCalledWith(targetDate);
      expect(workload.items).toEqual([]);

      const pickups = await controller.getDailyPickups(targetDate, 'UNASSIGNED', undefined, undefined, 'AK-001');
      expect(availabilityServiceMock.getDailyPickups).toHaveBeenCalledWith({
        date: targetDate,
        status: 'UNASSIGNED',
        timeSlotId: undefined,
        employeeId: undefined,
        q: 'AK-001',
        includeOverdue: false,
      });
      expect(pickups).toEqual([]);

      // Test date-filtered unassigned queue
      await controller.getUnassignedQueue(targetDate);
      expect(pickupModelMock.find).toHaveBeenCalledWith(expect.objectContaining({ scheduledDate: targetDate }));

      // Test date-filtered assigned queue
      await controller.getAssignedQueue(targetDate);
      expect(pickupModelMock.find).toHaveBeenCalledWith(expect.objectContaining({ scheduledDate: targetDate }));
    });
  });
});
