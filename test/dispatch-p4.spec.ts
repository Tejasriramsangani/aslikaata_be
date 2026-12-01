import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RouteRunsService } from '../src/modules/routing/services/route-runs.service.js';
import { AdminRoutingController } from '../src/modules/routing/controllers/admin-routing.controller.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');

describe('Phase P4 — Route Planning & Fleet Dispatch', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  const targetDate = '2026-11-20';
  const empId = OID(20);
  const userAdminId = OID(99);

  function createRouteRunsServiceHarness(options?: {
    pickups?: any[];
    employees?: any[];
    users?: any[];
    vehicles?: any[];
  }) {
    const pickups = options?.pickups ?? [];
    const employees = options?.employees ?? [];
    const users = options?.users ?? [];
    const vehicles = options?.vehicles ?? [];

    const pickupModelMock: any = {
      find: vi.fn().mockImplementation((filter: any) => {
        const filtered = pickups.filter((p) => {
          if (filter['assignment.employeeProfileId'] && p.assignment?.employeeProfileId !== filter['assignment.employeeProfileId']) return false;
          if (filter.scheduledDate && p.scheduledDate !== filter.scheduledDate) return false;
          if (filter._id?.$in && !filter._id.$in.includes(p._id)) return false;
          return true;
        });
        return {
          populate: vi.fn().mockReturnThis(),
          select: vi.fn().mockReturnThis(),
          lean: vi.fn().mockResolvedValue(filtered),
          then: (resolve: any) => Promise.resolve(filtered).then(resolve),
        };
      }),
      updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    const employeeProfileModelMock: any = {
      findById: vi.fn().mockImplementation((id: string) => ({
        lean: vi.fn().mockResolvedValue(employees.find((e) => e._id === id) || null),
      })),
    };

    const userModelMock: any = {
      findById: vi.fn().mockImplementation((id: string) => ({
        lean: vi.fn().mockResolvedValue(users.find((u) => u._id === id) || null),
      })),
    };

    const vehicleModelMock: any = {
      find: vi.fn().mockImplementation(() => ({
        lean: vi.fn().mockResolvedValue(vehicles),
      })),
      findOne: vi.fn().mockImplementation((query: any) => ({
        lean: vi.fn().mockResolvedValue(
          vehicles.find((v) => {
            if (query.registrationNumber && v.registrationNumber === query.registrationNumber) return true;
            if (query.defaultEmployeeId && v.defaultEmployeeId === query.defaultEmployeeId) return true;
            return false;
          }) || null,
        ),
      })),
    };

    const eventModelMock: any = {
      create: vi.fn().mockResolvedValue({}),
    };

    const service = new RouteRunsService(
      {} as any,
      {} as any,
      vehicleModelMock,
      pickupModelMock,
      eventModelMock,
      {} as any,
      employeeProfileModelMock,
      userModelMock,
    );

    return { service, pickupModelMock, employeeProfileModelMock, userModelMock, vehicleModelMock, eventModelMock };
  }

  describe('1. Employee Daily Route Planning', () => {
    it('throws BadRequestException for invalid employee ID or invalid date format', async () => {
      const { service } = createRouteRunsServiceHarness();
      await expect(service.getEmployeeDailyRoute('invalid-id', targetDate)).rejects.toThrow(BadRequestException);
      await expect(service.getEmployeeDailyRoute(empId, '20-11-2026')).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException if employee profile does not exist', async () => {
      const { service } = createRouteRunsServiceHarness({ employees: [] });
      await expect(service.getEmployeeDailyRoute(empId, targetDate)).rejects.toThrow(NotFoundException);
    });

    it('returns ordered daily route sequence with coordinates, cumulative weight, vehicle capacity, and navigation links', async () => {
      const employee = {
        _id: empId,
        userId: OID(101),
        fullName: 'Ravi Kumar',
        employeeCode: 'EMP-001',
        onDuty: true,
        vehicleNumber: 'AP 16 TX 4021',
        status: EmployeeStatus.APPROVED,
      };

      const user = { _id: OID(101), mobile: '9876543210' };

      const vehicle = {
        _id: OID(30),
        name: 'Electric Auto',
        registrationNumber: 'AP 16 TX 4021',
        vehicleType: 'THREE_WHEELER',
        capacityKg: 500,
        maxStops: 10,
      };

      const pickups = [
        {
          _id: OID(1),
          pickupCode: 'AK-001',
          status: PickupStatus.ASSIGNED,
          scheduledDate: targetDate,
          customerName: 'Anil Kumar',
          customerPhone: '9876543210',
          timeSlotId: 'slot-morning',
          timeSlotSnapshot: { displayLabel: '09:00 AM – 12:00 PM', startTime: '09:00', endTime: '12:00' },
          estimatedWeightSnapshot: { displayLabel: '10–20 kg', maxGrams: 20000 },
          addressSnapshot: {
            line1: 'Benz Circle',
            city: 'Vijayawada',
            pincode: '520010',
            location: { type: 'Point', coordinates: [80.648, 16.5062] }, // [lng, lat]
          },
          assignment: { employeeProfileId: empId, vehicleNumber: 'AP 16 TX 4021' },
          createdAt: new Date('2026-11-18T10:00:00Z'),
        },
        {
          _id: OID(2),
          pickupCode: 'AK-002',
          status: PickupStatus.ON_THE_WAY,
          scheduledDate: targetDate,
          customerName: 'Bhavani Prasad',
          customerPhone: '9876543211',
          timeSlotId: 'slot-afternoon',
          timeSlotSnapshot: { displayLabel: '12:00 PM – 03:00 PM', startTime: '12:00', endTime: '15:00' },
          estimatedWeightSnapshot: { displayLabel: '30–50 kg', maxGrams: 50000 },
          addressSnapshot: {
            line1: 'Governorpet',
            city: 'Vijayawada',
            pincode: '520002',
            location: { type: 'Point', coordinates: [80.628, 16.512] },
          },
          assignment: { employeeProfileId: empId, vehicleNumber: 'AP 16 TX 4021' },
          createdAt: new Date('2026-11-18T10:30:00Z'),
        },
      ];

      const { service } = createRouteRunsServiceHarness({
        employees: [employee],
        users: [user],
        vehicles: [vehicle],
        pickups,
      });

      const route = await service.getEmployeeDailyRoute(empId, targetDate);

      expect(route.date).toBe(targetDate);
      expect(route.employee.name).toBe('Ravi Kumar');
      expect(route.vehicle?.registrationNumber).toBe('AP 16 TX 4021');
      expect(route.vehicle?.capacityKg).toBe(500);

      // Summary checks
      expect(route.summary.totalStops).toBe(2);
      expect(route.summary.pendingStops).toBe(1); // ASSIGNED
      expect(route.summary.inProgressStops).toBe(1); // ON_THE_WAY
      expect(route.summary.completedStops).toBe(0);
      expect(route.summary.totalEstimatedWeightKg).toBe(70); // 20 + 50 kg
      expect(route.summary.capacityUtilizationPercent).toBe(14); // 70 / 500 = 14%

      // Stops checks
      expect(route.stops.length).toBe(2);
      const stop1 = route.stops[0];
      expect(stop1.stopNumber).toBe(1);
      expect(stop1.pickupCode).toBe('AK-001');
      expect(stop1.stageLabel).toBe('Planned');
      expect(stop1.hasCoordinates).toBe(true);
      expect(stop1.coordinates).toEqual({ lat: 16.5062, lng: 80.648 });
      expect(stop1.directionsUrl).toContain('16.5062,80.648');
      expect(stop1.mapUrl).toContain('16.5062,80.648');

      const stop2 = route.stops[1];
      expect(stop2.stopNumber).toBe(2);
      expect(stop2.stageLabel).toBe('En Route');
    });

    it('flags schedule conflicts when multiple pickups overlap in the same time slot', async () => {
      const employee = { _id: empId, userId: OID(101), fullName: 'Ravi Kumar', status: EmployeeStatus.APPROVED };
      const pickups = [
        {
          _id: OID(1),
          pickupCode: 'AK-001',
          status: PickupStatus.ASSIGNED,
          scheduledDate: targetDate,
          timeSlotId: 'slot-morning',
          timeSlotSnapshot: { startTime: '09:00', endTime: '12:00' },
          assignment: { employeeProfileId: empId },
        },
        {
          _id: OID(2),
          pickupCode: 'AK-002',
          status: PickupStatus.ASSIGNED,
          scheduledDate: targetDate,
          timeSlotId: 'slot-morning',
          timeSlotSnapshot: { startTime: '09:00', endTime: '12:00' },
          assignment: { employeeProfileId: empId },
        },
      ];

      const { service } = createRouteRunsServiceHarness({ employees: [employee], pickups });
      const route = await service.getEmployeeDailyRoute(empId, targetDate);

      expect(route.conflicts.length).toBeGreaterThan(0);
      expect(route.conflicts[0]).toContain('2 stops scheduled');
    });
  });

  describe('2. Route Sequence Reordering', () => {
    it('reorders pickups, updates stopSequence, and records an audit event', async () => {
      const p1 = { _id: OID(1), pickupCode: 'AK-001', status: PickupStatus.ASSIGNED, scheduledDate: targetDate, assignment: { employeeProfileId: empId } };
      const p2 = { _id: OID(2), pickupCode: 'AK-002', status: PickupStatus.ASSIGNED, scheduledDate: targetDate, assignment: { employeeProfileId: empId } };

      const { service, pickupModelMock, eventModelMock } = createRouteRunsServiceHarness({ pickups: [p1, p2] });

      const result = await service.updateEmployeeRouteSequence(
        empId,
        targetDate,
        [OID(2), OID(1)], // reversed sequence
        userAdminId,
        'Traffic congestion avoidance',
      );

      expect(result.success).toBe(true);
      expect(result.updatedCount).toBe(2);
      expect(pickupModelMock.updateOne).toHaveBeenCalledWith({ _id: OID(2) }, { $set: { stopSequence: 1 } });
      expect(pickupModelMock.updateOne).toHaveBeenCalledWith({ _id: OID(1) }, { $set: { stopSequence: 2 } });
      expect(eventModelMock.create).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'ROUTE_SEQUENCE_REORDERED',
          actor: expect.objectContaining({ userId: userAdminId }),
        }),
      );
    });

    it('rejects sequence update if any pickup is in terminal status', async () => {
      const p1 = { _id: OID(1), pickupCode: 'AK-001', status: PickupStatus.COMPLETED, scheduledDate: targetDate, assignment: { employeeProfileId: empId } };

      const { service } = createRouteRunsServiceHarness({ pickups: [p1] });

      await expect(
        service.updateEmployeeRouteSequence(empId, targetDate, [OID(1)], userAdminId),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('3. Fleet & Vehicle Coordination', () => {
    it('returns fleet vehicle capacity utilization and operational status', async () => {
      const vehicles = [
        { _id: OID(30), registrationNumber: 'AP 16 TX 4021', name: 'Auto 1', vehicleType: 'THREE_WHEELER', capacityKg: 500, maxStops: 10 },
        { _id: OID(31), registrationNumber: 'AP 16 TY 5000', name: 'Truck 1', vehicleType: 'TATA_ACE', capacityKg: 1000, maxStops: 15 },
      ];

      const pickups = [
        {
          _id: OID(1),
          status: PickupStatus.ASSIGNED,
          scheduledDate: targetDate,
          estimatedWeightSnapshot: { maxGrams: 250000 }, // 250 kg
          assignment: { vehicleNumber: 'AP 16 TX 4021', employeeName: 'Ravi Kumar' },
        },
      ];

      const { service } = createRouteRunsServiceHarness({ vehicles, pickups });
      const fleet = await service.getFleetSummary(targetDate);

      expect(fleet.date).toBe(targetDate);
      expect(fleet.totalVehicles).toBe(2);
      expect(fleet.activeVehicles).toBe(1);

      const auto1 = fleet.vehicles.find((v) => v.registrationNumber === 'AP 16 TX 4021');
      expect(auto1).toBeDefined();
      expect(auto1?.assignedStops).toBe(1);
      expect(auto1?.totalEstimatedKg).toBe(250);
      expect(auto1?.utilizationPercent).toBe(50); // 250/500 = 50%
      expect(auto1?.status).toBe('ACTIVE');
      expect(auto1?.assignedEmployeeName).toBe('Ravi Kumar');

      const truck1 = fleet.vehicles.find((v) => v.registrationNumber === 'AP 16 TY 5000');
      expect(truck1?.status).toBe('AVAILABLE');
      expect(truck1?.assignedStops).toBe(0);
    });
  });

  describe('4. AdminRoutingController P4 Endpoints', () => {
    it('controller delegates employee-route, sequence update, and fleet summary to routeRunsService', async () => {
      const routeRunsServiceMock: any = {
        getEmployeeDailyRoute: vi.fn().mockResolvedValue({ totalStops: 2 }),
        updateEmployeeRouteSequence: vi.fn().mockResolvedValue({ success: true }),
        getFleetSummary: vi.fn().mockResolvedValue({ totalVehicles: 2 }),
      };

      const controller = new AdminRoutingController(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        routeRunsServiceMock,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );

      const route = await controller.getEmployeeDailyRoute(empId, targetDate);
      expect(routeRunsServiceMock.getEmployeeDailyRoute).toHaveBeenCalledWith(empId, targetDate);
      expect(route.totalStops).toBe(2);

      const seqRes = await controller.updateEmployeeRouteSequence(
        { employeeId: empId, date: targetDate, pickupIds: [OID(1), OID(2)], reason: 'test' },
        { userId: userAdminId },
      );
      expect(routeRunsServiceMock.updateEmployeeRouteSequence).toHaveBeenCalledWith(
        empId,
        targetDate,
        [OID(1), OID(2)],
        userAdminId,
        'test',
      );
      expect(seqRes.success).toBe(true);

      const fleet = await controller.getFleetSummary(targetDate);
      expect(routeRunsServiceMock.getFleetSummary).toHaveBeenCalledWith(targetDate);
      expect(fleet.totalVehicles).toBe(2);
    });
  });
});
