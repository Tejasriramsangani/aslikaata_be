import { afterEach, describe, expect, it, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');

describe('dispatch reassignment', () => {
  afterEach(() => vi.unstubAllEnvs());

  function setup() {
    vi.stubEnv('ENABLE_VERIFIED_DISPATCH_REASSIGNMENT', 'true');
    const session = {};
    const pickup: any = {
      _id: OID(10), pickupCode: 'AK-REASSIGN', customerId: OID(20), scheduledDate: '2026-11-15', divisionId: OID(500), estimatedWeightSnapshot: { maxGrams: 10000 },
      status: PickupStatus.ASSIGNED,
      assignment: { employeeProfileId: OID(1), employeeName: 'Previous', vehicleType: 'BIKE', vehicleNumber: 'OLD' },
      save: vi.fn().mockResolvedValue(undefined),
    };
    const lock = vi.fn().mockResolvedValue(1);
    const eventCreate = vi.fn().mockResolvedValue([]);
    const outbox = vi.fn().mockResolvedValue(undefined);
    const service = Object.assign(Object.create(PickupsService.prototype), {
      pickupModel: {
        findById: vi.fn(() => ({ session: vi.fn(async () => pickup) })),
        findOne: vi.fn(() => ({ select: vi.fn(() => ({ session: vi.fn(async () => null) })) })),
        countDocuments: vi.fn(() => ({ session: vi.fn(async () => 1) })),
        find: vi.fn(() => ({ select: vi.fn(() => ({ session: vi.fn(async () => []) })) })),
      },
      vehicleModel: { findOne: vi.fn(() => ({ session: vi.fn(async () => ({ registrationNumber: 'NEW-1', vehicleType: 'VAN', divisionId: OID(500), status: 'ACTIVE', maxStops: 20, capacityKg: 500 })) })) },
      employeeProfileModel: { findById: vi.fn(() => ({ session: vi.fn(async () => ({
        _id: OID(2), userId: OID(22), employeeCode: 'EMP-2', fullName: 'Next', status: 'APPROVED', onDuty: true, divisionId: OID(500),
      })) })) },
      employeeDocModel: { find: vi.fn(() => ({ session: vi.fn(async () => []) })) },
      sequenceService: { getNextSequence: lock },
      pickupEventModel: { create: eventCreate },
      outboxService: { createEvent: outbox },
      transactionRunner: { runInTransaction: (work: any) => work(session) },
    }) as PickupsService;
    return { service, session, pickup, lock, eventCreate, outbox };
  }

  it('locks employee/day buckets in stable order and persists assignment history and notification in one transaction', async () => {
    const { service, session, pickup, lock, eventCreate, outbox } = setup();
    await service.reassignPickup(OID(10), OID(30), {
      employeeProfileId: OID(2), vehicleType: 'VAN', vehicleNumber: 'NEW-1', reason: 'Route coverage change',
    });

    expect(lock.mock.calls.map(([name]) => name)).toEqual([
      `employee-assignment:${OID(1)}:2026-11-15`,
      `employee-assignment:${OID(2)}:2026-11-15`,
      'vehicle-assignment:NEW-1:2026-11-15',
    ]);
    expect(pickup.assignment).toMatchObject({ employeeProfileId: OID(2), employeeName: 'Next', vehicleNumber: 'NEW-1' });
    expect(pickup.save).toHaveBeenCalledWith({ session });
    expect(eventCreate).toHaveBeenCalledWith([expect.objectContaining({ eventType: 'ASSIGNMENT_REASSIGNED', payload: expect.objectContaining({ reason: 'Route coverage change', previousEmployeeProfileId: OID(1) }) })], { session, ordered: true });
    expect(outbox).toHaveBeenCalledWith('pickup.assigned', expect.objectContaining({ reassigned: true, previousEmployeeProfileId: OID(1) }), session);
  });

  it('fails closed until reassignment is explicitly enabled', async () => {
    vi.stubEnv('ENABLE_VERIFIED_DISPATCH_REASSIGNMENT', 'false');
    const service = Object.create(PickupsService.prototype) as PickupsService;
    await expect(service.reassignPickup(OID(10), OID(30), {} as any)).rejects.toThrow('disabled pending transaction verification');
  });
});
