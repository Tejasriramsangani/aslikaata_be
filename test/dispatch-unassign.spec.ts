import { afterEach, describe, expect, it, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { PickupStateMachineService } from '../src/modules/pickups/pickup-state-machine.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';

describe('dispatch unassignment', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it('locks the employee/day and records the transition within the same transaction', async () => {
    vi.stubEnv('ENABLE_VERIFIED_DISPATCH_UNASSIGN', 'true');
    const pickup = { status: PickupStatus.ASSIGNED, scheduledDate: '2026-11-15', assignment: { employeeProfileId: 'employee-id' } };
    const session = {};
    const lock = vi.fn();
    const transition = vi.fn(async (ctx) => ctx.pickup);
    const service = Object.assign(Object.create(PickupsService.prototype), {
      pickupModel: { findById: () => ({ session: async () => pickup }) },
      sequenceService: { getNextSequence: lock },
      stateMachine: { transition },
      transactionRunner: { runInTransaction: (work: any) => work(session) },
    }) as PickupsService;
    await service.unassignPickup('pickup-id', 'admin-id', 'Vehicle unavailable');
    expect(lock).toHaveBeenCalledWith('employee-assignment:employee-id:2026-11-15', 0, session);
    expect(pickup.assignment).toBeNull();
    expect(transition).toHaveBeenCalledWith(expect.objectContaining({ toStatus: PickupStatus.SCHEDULED, reason: 'Vehicle unavailable', session }));
  });
  it('fails closed until the unassignment path is explicitly enabled', async () => {
    vi.stubEnv('ENABLE_VERIFIED_DISPATCH_UNASSIGN', 'false');
    const service = Object.assign(Object.create(PickupsService.prototype), {}) as PickupsService;
    await expect(service.unassignPickup('pickup-id', 'admin-id', 'Reason')).rejects.toThrow('disabled pending transaction verification');
  });
  it('allows the new transition only for an admin with a reason', () => {
    const stateMachine = new PickupStateMachineService({} as any);
    const pickup = { status: PickupStatus.ASSIGNED } as any;
    expect(() => stateMachine.validateTransition({ pickup, toStatus: PickupStatus.SCHEDULED, actor: { role: UserRole.ADMIN }, reason: 'Driver unavailable' })).not.toThrow();
    expect(() => stateMachine.validateTransition({ pickup, toStatus: PickupStatus.SCHEDULED, actor: { role: 'SYSTEM' }, reason: 'x' })).toThrow();
    expect(() => stateMachine.validateTransition({ pickup, toStatus: PickupStatus.SCHEDULED, actor: { role: UserRole.ADMIN } })).toThrow();
  });
});
