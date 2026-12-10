import { describe, expect, it, vi } from 'vitest';
import { JwtStrategy } from '../src/modules/identity/strategies/jwt.strategy.js';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';
import { PickupStateMachineService } from '../src/modules/pickups/pickup-state-machine.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

const userId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const sessionId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const pickupId = 'cccccccccccccccccccccccc';
const query = (value: unknown) => ({ select: () => ({ lean: async () => value }) });

describe('Phase 1 object and session authorization', () => {
  it('rejects a revoked HTTP session', async () => {
    const strategy = new JwtStrategy({ getOrThrow: () => 'isolated-test-secret' } as any, {} as any,
      { findById: () => query({ status: 'ACTIVE', roles: ['CUSTOMER'] }) } as any,
      { findOne: () => query(null) } as any);
    await expect(strategy.validate({ sub: userId, roles: ['CUSTOMER'], sessionId })).rejects.toThrow();
  });

  it('denies settlement and completion by an unassigned employee before any mutation', async () => {
    const service: any = Object.create(SettlementsService.prototype);
    service.employeeProfileModel = { findOne: vi.fn().mockResolvedValue({ _id: 'employee-a' }) };
    service.pickupModel = { findById: vi.fn().mockResolvedValue({ _id: pickupId, assignment: { employeeProfileId: 'employee-b' } }) };
    service.settlementModel = { findOne: vi.fn() };
    await expect(service.recordSettlement(pickupId, userId, {})).rejects.toThrow('Access denied');
    await expect(service.verifyClosingOtpAndComplete(pickupId, userId, {})).rejects.toThrow('Access denied');
    expect(service.settlementModel.findOne).not.toHaveBeenCalled();
  });

  it('denies invoice access to an unrelated employee before reading the invoice', async () => {
    const service: any = Object.create(SettlementsService.prototype);
    service.pickupModel = { findById: vi.fn().mockResolvedValue({ customerId: 'other', assignment: { employeeProfileId: 'employee-b' } }) };
    service.employeeProfileModel = { findOne: vi.fn().mockResolvedValue({ _id: 'employee-a' }) };
    service.invoiceModel = { findOne: vi.fn() };
    await expect(service.getInvoiceForPickup(pickupId, { userId, roles: ['EMPLOYEE'] })).rejects.toThrow('Access denied');
    expect(service.invoiceModel.findOne).not.toHaveBeenCalled();
  });

  it('rejects an invalid pickup address instead of creating or selecting a different address', async () => {
    const service: any = Object.create(PickupsService.prototype);
    service.addressModel = { findOne: vi.fn().mockResolvedValue(null), create: vi.fn() };
    await expect(service.requestPickup(userId, { addressId: pickupId, settlementPreference: 'CASH' })).rejects.toThrow('Select a valid pickup address');
    expect(service.addressModel.create).not.toHaveBeenCalled();
  });

  it('rejects a failure report from an unassigned employee', async () => {
    const service: any = Object.create(PickupsService.prototype);
    service.pickupModel = { findById: vi.fn().mockResolvedValue({ assignment: { employeeProfileId: 'employee-b' } }) };
    service.employeeProfileModel = { findOne: vi.fn().mockResolvedValue({ _id: 'employee-a' }) };
    service.stateMachine = { transition: vi.fn() };
    await expect(service.failPickup(pickupId, userId, 'EMPLOYEE', { reason: 'test' })).rejects.toThrow('Access denied');
    expect(service.stateMachine.transition).not.toHaveBeenCalled();
  });
  it('rejects QR verification and measurement by an unassigned employee before writes', async () => {
    const service: any = Object.create(PickupsService.prototype);
    service.employeeProfileModel = { findOne: vi.fn().mockResolvedValue({ _id: 'employee-a' }) };
    service.pickupModel = { findById: vi.fn().mockResolvedValue({ assignment: { employeeProfileId: 'employee-b' } }) };
    service.qrTokenModel = { findOne: vi.fn() };
    service.catalogService = { getActiveRateForProduct: vi.fn() };
    await expect(service.verifyQrToken(pickupId, userId, { qrToken: 'test' })).rejects.toThrow('Access denied');
    await expect(service.recordItems(pickupId, userId, { items: [] })).rejects.toThrow('Access denied');
    expect(service.qrTokenModel.findOne).not.toHaveBeenCalled();
    expect(service.catalogService.getActiveRateForProduct).not.toHaveBeenCalled();
  });
  it('rejects employee transitions when assignment or actor profile is missing', () => {
    const machine = new PickupStateMachineService({} as any);
    expect(() => machine.validateTransition({ pickup: { status: PickupStatus.ASSIGNED } as any, toStatus: PickupStatus.ON_THE_WAY, actor: { userId, role: 'EMPLOYEE' } })).toThrow('Only the assigned employee');
  });
});
