import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { DocumentStatus } from '../src/modules/employees/schemas/employee-document.schema.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');

describe('Phase P2 — Dispatch Assignment & Reassignment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  function createServiceHarness(pickupData: any, employeeData: any, docs: any[] = []) {
    vi.stubEnv('ENABLE_VERIFIED_DISPATCH_ASSIGNMENT', 'true');
    vi.stubEnv('ENABLE_VERIFIED_DISPATCH_REASSIGNMENT', 'true');

    const session = {};
    const pickup: any = {
      _id: OID(10),
      pickupCode: 'AK-P2-001',
      customerId: OID(100),
      status: PickupStatus.REQUESTED,
      scheduledDate: '2026-11-20',
      divisionId: OID(500),
      estimatedWeightSnapshot: { maxGrams: 10000 },
      timeSlotId: 'SLOT-MORNING',
      assignment: null,
      save: vi.fn().mockResolvedValue(undefined),
      ...pickupData,
    };

    const targetEmployee: any = {
      _id: OID(2),
      userId: OID(20),
      employeeCode: 'EMP-002',
      fullName: 'Ravi Kumar',
      status: EmployeeStatus.APPROVED,
      onDuty: true,
      divisionId: OID(500),
      ...employeeData,
    };

    const lockMock = vi.fn().mockResolvedValue(1);
    const eventCreateMock = vi.fn().mockResolvedValue([]);
    const outboxMock = vi.fn().mockResolvedValue(undefined);
    const transitionMock = vi.fn().mockImplementation(async ({ pickup, toStatus, actor: _actor, payload: _payload }) => {
      pickup.status = toStatus;
      return pickup;
    });

    const countDocumentsMock = vi.fn().mockImplementation((query: any) => ({
      session: vi.fn().mockResolvedValue(query.timeSlotId ? 0 : 0),
    }));

    let findCallCount = 0;
    const initialAssignmentCopy = pickup.assignment ? { ...pickup.assignment } : null;

    const service = Object.assign(Object.create(PickupsService.prototype), {
      pickupModel: {
        findOne: vi.fn(() => ({ select: vi.fn(() => ({ session: vi.fn(async () => null) })) })),
        findById: vi.fn(() => ({
          session: vi.fn(async () => {
            findCallCount++;
            if (findCallCount === 1) {
              return { ...pickup, assignment: initialAssignmentCopy };
            }
            return pickup;
          }),
        })),
        countDocuments: countDocumentsMock,
        find: vi.fn(() => ({ select: vi.fn(() => ({ session: vi.fn(async () => []) })) })),
      },
      vehicleModel: {
        findOne: vi.fn(({ registrationNumber }: { registrationNumber: string }) => ({ session: vi.fn(async () => ({
          registrationNumber, vehicleType: 'THREE_WHEELER',
          divisionId: OID(500), status: 'ACTIVE', maxStops: 20, capacityKg: 500,
        })) })),
      },
      employeeProfileModel: {
        findById: vi.fn((id: string) => ({
          session: vi.fn(async () => {
            if (id === String(targetEmployee._id)) return targetEmployee;
            return null;
          }),
        })),
      },
      employeeDocModel: {
        find: vi.fn(() => ({
          session: vi.fn(async () => docs),
        })),
      },
      userModel: {
        findById: vi.fn(() => ({ session: vi.fn(async () => ({ status: 'ACTIVE', roles: [UserRole.EMPLOYEE] })) })),
      },
      sequenceService: {
        getNextSequence: lockMock,
      },
      stateMachine: {
        transition: transitionMock,
      },
      pickupEventModel: {
        create: eventCreateMock,
      },
      outboxService: {
        createEvent: outboxMock,
      },
      transactionRunner: {
        runInTransaction: (work: any) => work(session),
      },
    }) as PickupsService;

    const assignAsSuperAdmin = service.assignPickup.bind(service);
    service.assignPickup = ((id: string, actor: string, dto: any) => assignAsSuperAdmin(id, actor, dto, 'SUPER_ADMIN')) as any;

    return {
      service,
      session,
      pickup,
      targetEmployee,
      lockMock,
      eventCreateMock,
      outboxMock,
      transitionMock,
      countDocumentsMock,
    };
  }

  describe('Initial Assignment Workflow', () => {
    it.each([
      ['unregistered', null, /not registered/],
      ['inactive', { registrationNumber: 'AP-09-AB-1234', vehicleType: 'THREE_WHEELER', divisionId: OID(500), status: 'MAINTENANCE', maxStops: 20, capacityKg: 500 }, /not active/],
      ['wrong type', { registrationNumber: 'AP-09-AB-1234', vehicleType: 'BIKE', divisionId: OID(500), status: 'ACTIVE', maxStops: 20, capacityKg: 500 }, /does not match/],
      ['over capacity', { registrationNumber: 'AP-09-AB-1234', vehicleType: 'THREE_WHEELER', divisionId: OID(500), status: 'ACTIVE', maxStops: 20, capacityKg: 5 }, /pickup estimate exceeds the selected vehicle capacity/],
    ])('rejects %s vehicle', async (_case, vehicle, message) => {
      const { service } = createServiceHarness({ status: PickupStatus.REQUESTED }, {});
      (service as any).vehicleModel.findOne.mockReturnValue({ session: vi.fn(async () => vehicle) });
      await expect(service.assignPickup(OID(10), OID(999), {
        employeeProfileId: OID(2), vehicleType: 'THREE_WHEELER', vehicleNumber: 'AP-09-AB-1234',
      })).rejects.toThrow(message);
    });

    it('does not require the dynamic daily stop report for manual assignment', async () => {
      const { service } = createServiceHarness({ status: PickupStatus.REQUESTED }, {});
      (service as any).vehicleModel.findOne.mockReturnValue({ session: vi.fn(async () => ({
        registrationNumber: 'AP-09-AB-1234', vehicleType: 'THREE_WHEELER', divisionId: OID(500), status: 'ACTIVE', maxStops: 1, capacityKg: 500,
      })) });
      await expect(service.assignPickup(OID(10), OID(999), {
        employeeProfileId: OID(2), vehicleType: 'THREE_WHEELER', vehicleNumber: 'AP-09-AB-1234',
      })).resolves.toMatchObject({ status: PickupStatus.ASSIGNED });
    });
    it('rejects manual assignment across distinct Service Locations', async () => {
      const { service, targetEmployee } = createServiceHarness(
        { status: PickupStatus.REQUESTED, divisionId: OID(500) },
        { _id: OID(2), fullName: 'Ravi Kumar', status: EmployeeStatus.APPROVED, onDuty: true, divisionId: OID(501) },
      );
      (service as any).vehicleModel.findOne.mockReturnValue({ session: vi.fn(async () => ({
        registrationNumber: 'AP-09-AB-1234', vehicleType: 'THREE_WHEELER', divisionId: OID(502), status: 'ACTIVE', maxStops: 20, capacityKg: 500,
      })) });
      await expect(service.assignPickup(OID(10), OID(999), {
        employeeProfileId: String(targetEmployee._id), vehicleType: 'THREE_WHEELER', vehicleNumber: 'AP-09-AB-1234',
      })).rejects.toThrow('different Service Location');
    });
    it('successfully assigns an unassigned pickup to an eligible employee', async () => {
      const { service, session, pickup, lockMock, transitionMock, outboxMock } =
        createServiceHarness(
          { status: PickupStatus.REQUESTED, assignment: null },
          { _id: OID(2), fullName: 'Ravi Kumar', status: EmployeeStatus.APPROVED, onDuty: true },
        );

      await service.assignPickup(OID(10), OID(999), {
        employeeProfileId: OID(2),
        vehicleType: 'THREE_WHEELER',
        vehicleNumber: 'AP-09-AB-1234',
        notes: 'Customer requested a call on arrival.',
      });

      expect(lockMock).toHaveBeenCalledWith(`employee-assignment:${OID(2)}:2026-11-20`, 0, session);
      expect(pickup.status).toBe(PickupStatus.ASSIGNED);
      expect(pickup.assignment).toMatchObject({
        employeeProfileId: OID(2),
        employeeCode: 'EMP-002',
        employeeName: 'Ravi Kumar',
        vehicleType: 'THREE_WHEELER',
        vehicleNumber: 'AP-09-AB-1234',
        assignedBy: OID(999),
        method: 'ADMIN',
        notes: 'Customer requested a call on arrival.',
      });
      expect(pickup.unassigned).toBe(false);
      expect(transitionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          toStatus: PickupStatus.ASSIGNED,
          actor: expect.objectContaining({ userId: OID(999), role: UserRole.ADMIN }),
        }),
      );
      expect(outboxMock).toHaveBeenCalledWith(
        'pickup.assigned',
        expect.objectContaining({
          pickupId: OID(10),
          pickupCode: 'AK-P2-001',
          employeeProfileId: OID(2),
        }),
        session,
      );
    });

    it('rejects double assignment when pickup is already assigned', async () => {
      const { service } = createServiceHarness(
        {
          status: PickupStatus.ASSIGNED,
          assignment: { employeeProfileId: OID(1), employeeName: 'Existing' },
        },
        {},
      );

      await expect(
        service.assignPickup(OID(10), OID(999), {
          employeeProfileId: OID(2),
          vehicleType: 'THREE_WHEELER',
          vehicleNumber: 'AP-09-AB-1234',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects assignment to an unapproved employee', async () => {
      const { service } = createServiceHarness(
        { status: PickupStatus.REQUESTED, assignment: null },
        { status: EmployeeStatus.PENDING },
      );

      await expect(
        service.assignPickup(OID(10), OID(999), {
          employeeProfileId: OID(2),
          vehicleType: 'THREE_WHEELER',
          vehicleNumber: 'AP-09-AB-1234',
        }),
      ).rejects.toThrow(/Only APPROVED employees can be assigned/);
    });

    it('rejects assignment to an off-duty employee', async () => {
      const { service } = createServiceHarness(
        { status: PickupStatus.REQUESTED, assignment: null },
        { status: EmployeeStatus.APPROVED, onDuty: false },
      );

      await expect(
        service.assignPickup(OID(10), OID(999), {
          employeeProfileId: OID(2),
          vehicleType: 'THREE_WHEELER',
          vehicleNumber: 'AP-09-AB-1234',
        }),
      ).rejects.toThrow(/currently off duty/);
    });

    it('rejects an approved profile linked to a suspended or non-employee account', async () => {
      const { service } = createServiceHarness(
        { status: PickupStatus.REQUESTED, assignment: null },
        { status: EmployeeStatus.APPROVED, onDuty: true },
      );
      (service as any).userModel.findById.mockReturnValue({ session: vi.fn(async () => ({ status: 'SUSPENDED', roles: [UserRole.EMPLOYEE] })) });
      await expect(service.assignPickup(OID(10), OID(999), {
        employeeProfileId: OID(2), vehicleType: 'THREE_WHEELER', vehicleNumber: 'AP-09-AB-1234',
      })).rejects.toThrow(/linked employee account is not active/);
    });

    it('rejects assignment when employee documents are expired', async () => {
      const expiredDoc = {
        isCurrent: true,
        status: DocumentStatus.VERIFIED,
        expiresOn: new Date(Date.now() - 86400000), // Yesterday
      };
      const { service } = createServiceHarness(
        { status: PickupStatus.REQUESTED, assignment: null },
        { status: EmployeeStatus.APPROVED, onDuty: true },
        [expiredDoc],
      );

      await expect(
        service.assignPickup(OID(10), OID(999), {
          employeeProfileId: OID(2),
          vehicleType: 'THREE_WHEELER',
          vehicleNumber: 'AP-09-AB-1234',
        }),
      ).rejects.toThrow(/required documents have expired/);
    });

    it('rejects a direct same-slot employee conflict without workload reports', async () => {
      const { service, countDocumentsMock } = createServiceHarness(
        { status: PickupStatus.REQUESTED, assignment: null, timeSlotId: 'SLOT-MORNING' },
        { status: EmployeeStatus.APPROVED, onDuty: true },
      );

      (service as any).pickupModel.findOne.mockImplementation((query: any) => ({
        select: vi.fn(() => ({ session: vi.fn(async () => query['assignment.employeeProfileId'] ? { _id: OID(11) } : null) })),
      }));

      await expect(
        service.assignPickup(OID(10), OID(999), {
          employeeProfileId: OID(2),
          vehicleType: 'THREE_WHEELER',
          vehicleNumber: 'AP-09-AB-1234',
        }),
      ).rejects.toThrow(/already has a pickup in this time slot/);
      expect(countDocumentsMock).not.toHaveBeenCalled();
    });

    it('allows manual assignment without daily workload calculation', async () => {
      const { service, countDocumentsMock } = createServiceHarness(
        { status: PickupStatus.REQUESTED, assignment: null },
        { status: EmployeeStatus.APPROVED, onDuty: true },
      );

      // Return 3 daily bookings (limit 3)
      countDocumentsMock.mockImplementation((_query: any) => ({
        session: vi.fn().mockResolvedValue(3),
      }));

      await expect(
        service.assignPickup(OID(10), OID(999), {
          employeeProfileId: OID(2),
          vehicleType: 'THREE_WHEELER',
          vehicleNumber: 'AP-09-AB-1234',
        }),
      ).resolves.toMatchObject({ status: PickupStatus.ASSIGNED });
    });
  });

  describe('Reassignment Workflow', () => {
    it('successfully reassigns an assigned pickup to an eligible replacement with reason', async () => {
      const { service, session, pickup, lockMock, eventCreateMock, outboxMock } =
        createServiceHarness(
          {
            status: PickupStatus.ASSIGNED,
            assignment: {
              employeeProfileId: OID(1),
              employeeName: 'Previous Driver',
              employeeCode: 'EMP-001',
              vehicleType: 'BIKE',
              vehicleNumber: 'OLD-VEHICLE',
            },
          },
          { _id: OID(2), fullName: 'New Driver', employeeCode: 'EMP-002', status: EmployeeStatus.APPROVED, onDuty: true },
        );

      await service.reassignPickup(OID(10), OID(999), {
        employeeProfileId: OID(2),
        vehicleType: 'THREE_WHEELER',
        vehicleNumber: 'AP-09-NEW-99',
        reason: 'Driver requested route shift',
      });

      expect(lockMock.mock.calls.map(([name]) => name)).toEqual([
        `employee-assignment:${OID(1)}:2026-11-20`,
        `employee-assignment:${OID(2)}:2026-11-20`,
        'vehicle-assignment:AP-09-NEW-99:2026-11-20',
      ]);

      expect(pickup.assignment).toMatchObject({
        employeeProfileId: OID(2),
        employeeName: 'New Driver',
        employeeCode: 'EMP-002',
        vehicleType: 'THREE_WHEELER',
        vehicleNumber: 'AP-09-NEW-99',
        assignedBy: OID(999),
        method: 'ADMIN',
      });

      expect(eventCreateMock).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            pickupId: OID(10),
            eventType: 'ASSIGNMENT_REASSIGNED',
            fromStatus: PickupStatus.ASSIGNED,
            toStatus: PickupStatus.ASSIGNED,
            actor: expect.objectContaining({ userId: OID(999), role: UserRole.ADMIN }),
            payload: expect.objectContaining({
              action: 'REASSIGNED',
              reason: 'Driver requested route shift',
              previousEmployeeProfileId: OID(1),
              previousEmployeeName: 'Previous Driver',
              employeeProfileId: OID(2),
              employeeName: 'New Driver',
            }),
          }),
        ],
        { session, ordered: true },
      );

      expect(outboxMock).toHaveBeenCalledWith(
        'pickup.assigned',
        expect.objectContaining({
          pickupId: OID(10),
          pickupCode: 'AK-P2-001',
          employeeProfileId: OID(2),
          reassigned: true,
          previousEmployeeProfileId: OID(1),
        }),
        session,
      );
    });

    it('rejects reassignment to the exact same employee', async () => {
      const { service } = createServiceHarness(
        {
          status: PickupStatus.ASSIGNED,
          assignment: { employeeProfileId: OID(1), employeeName: 'Same Driver' },
        },
        { _id: OID(1) },
      );

      await expect(
        service.reassignPickup(OID(10), OID(999), {
          employeeProfileId: OID(1),
          vehicleType: 'THREE_WHEELER',
          vehicleNumber: 'AP-09-NEW-99',
          reason: 'Same driver test',
        }),
      ).rejects.toThrow(/Choose a different employee for reassignment/);
    });

    it('rejects reassignment for terminal or in-progress pickups', async () => {
      const terminalStatuses = [
        PickupStatus.COMPLETED,
        PickupStatus.CANCELLED,
        PickupStatus.FAILED,
        PickupStatus.ON_THE_WAY,
        PickupStatus.IN_PROGRESS,
      ];

      for (const st of terminalStatuses) {
        const { service } = createServiceHarness(
          {
            status: st,
            assignment: { employeeProfileId: OID(1) },
          },
          { _id: OID(2) },
        );

        await expect(
          service.reassignPickup(OID(10), OID(999), {
            employeeProfileId: OID(2),
            vehicleType: 'THREE_WHEELER',
            vehicleNumber: 'AP-09-NEW-99',
            reason: 'Terminal reassignment test',
          }),
        ).rejects.toThrow(/Only an assigned pickup that has not started can be reassigned/);
      }
    });

    it('rejects reassignment when replacement employee exceeds slot capacity', async () => {
      const { service, countDocumentsMock } = createServiceHarness(
        {
          status: PickupStatus.ASSIGNED,
          scheduledDate: '2026-11-20',
          timeSlotId: 'SLOT-EVENING',
          assignment: { employeeProfileId: OID(1), employeeName: 'Old' },
        },
        { _id: OID(2), fullName: 'Target', status: EmployeeStatus.APPROVED, onDuty: true },
      );

      countDocumentsMock.mockImplementation((query: any) => ({
        session: vi.fn().mockResolvedValue(query.timeSlotId ? 2 : 1),
      }));

      await expect(
        service.reassignPickup(OID(10), OID(999), {
          employeeProfileId: OID(2),
          vehicleType: 'THREE_WHEELER',
          vehicleNumber: 'AP-09-NEW-99',
          reason: 'Slot capacity test',
        }),
      ).rejects.toThrow(/already has 2 pickups scheduled in this time slot/);
    });
  });
});
