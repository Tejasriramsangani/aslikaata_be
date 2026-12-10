import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { FinancialPostingService } from '../src/modules/operations/financial-posting.service.js';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';
import { SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

function chain<T>(value: T) {
  const result: Record<string, unknown> = {};
  result.select = vi.fn(() => result);
  result.session = vi.fn(() => result);
  result.lean = vi.fn(() => result);
  result.exec = vi.fn(async () => value);
  return result;
}

describe('pickup completion financial readiness', () => {
  it('checks cash payout and manual UPI clearing accounts for completion', async () => {
    const accounts = { find: vi.fn(() => chain([{ code: 'PICKUP_ACQUISITION_EXPENSE' }, { code: 'PICKUP_PAYABLES' }])) };
    const service = new FinancialPostingService(accounts as never, {} as never, {} as never, {} as never, {} as never);

    const cash = await service.pickupCompletionAccountReadiness('64b000000000000000000001', 'CASH');
    const upi = await service.pickupCompletionAccountReadiness('64b000000000000000000001', 'UPI');

    expect(cash).toMatchObject({ ready: false, missingAccountCodes: ['CASH'] });
    expect(upi).toMatchObject({ ready: false, missingAccountCodes: ['UPI_CLEARING'] });
    expect(accounts.find).toHaveBeenCalledWith(expect.objectContaining({
      code: { $in: ['PICKUP_ACQUISITION_EXPENSE', 'PICKUP_PAYABLES', 'CASH'] }, active: true,
      $or: [{ divisionId: '64b000000000000000000001' }, { divisionId: null }],
    }));
  });

  it('returns a generic completion error when an account lookup races or readiness changes after preflight', async () => {
    const service = new FinancialPostingService({ findOne: vi.fn(() => chain(null)) } as never, {} as never, {} as never, {} as never, {} as never);
    const error = await service.accountId('PICKUP_ACQUISITION_EXPENSE', '64b000000000000000000001', {} as never).catch((value: unknown) => value);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as Error).message).not.toContain('PICKUP_ACQUISITION_EXPENSE');
  });

  it('resolves a mapped legacy pickup to the active canonical financial accounts without changing its location id', async () => {
    const canonicalId = '64b000000000000000000002';
    const divisions = {
      findById: vi.fn()
        .mockReturnValueOnce(chain({ operationalOwnerDivisionId: canonicalId }))
        .mockReturnValueOnce(chain({ isActive: true, operationalOwnerDivisionId: null })),
    };
    const accounts = { find: vi.fn(() => chain([{ code: 'PICKUP_ACQUISITION_EXPENSE' }, { code: 'PICKUP_PAYABLES' }, { code: 'CASH' }])) };
    const service = new FinancialPostingService(accounts as never, {} as never, {} as never, {} as never, {} as never, divisions as never);
    const originalPickupDivisionId = '64b000000000000000000001';

    const readiness = await service.pickupCompletionAccountReadiness(originalPickupDivisionId, 'CASH');

    expect(readiness).toMatchObject({ ready: true, divisionId: originalPickupDivisionId, financialDivisionId: canonicalId, missingAccountCodes: [] });
    expect(accounts.find).toHaveBeenCalledWith(expect.objectContaining({ $or: [{ divisionId: canonicalId }, { divisionId: null }] }));
  });

  it('keeps missing account codes out of the employee readiness response', async () => {
    const service = Object.create(SettlementsService.prototype) as SettlementsService & Record<string, unknown>;
    Object.assign(service, {
      employeeProfileModel: { findOne: vi.fn(() => ({ select: () => chain({ _id: 'employee-1' }) })) },
      pickupModel: { findById: vi.fn(() => chain({
        _id: 'pickup-1', divisionId: '64b000000000000000000001', status: PickupStatus.SUMMARY_READY,
        assignment: { employeeProfileId: 'employee-1' },
      })) },
      settlementModel: { findOne: vi.fn(() => chain(null)) },
      financialPosting: { pickupCompletionAccountReadiness: vi.fn(async () => ({
        ready: false, missingAccountCodes: ['PICKUP_ACQUISITION_EXPENSE'],
      })) },
    });

    const response = await service.getPickupCompletionReadiness('pickup-1', 'user-1', SettlementType.CASH);

    expect(response).toEqual({ ready: false, message: 'Pickup completion is temporarily unavailable. Please ask an administrator to check the payout setup.' });
    expect(JSON.stringify(response)).not.toContain('PICKUP_ACQUISITION_EXPENSE');
  });

  it('revalidates the booked payment method and requires a real UPI ID before readiness', async () => {
    const employeeProfileModel = { findOne: vi.fn(() => ({ select: () => chain({ _id: 'employee-1' }) })) };
    const pickupModel = { findById: vi.fn(() => chain({
      _id: 'pickup-1', status: PickupStatus.SUMMARY_READY,
      assignment: { employeeProfileId: 'employee-1' }, settlementPreference: 'UPI', customerUpiId: null,
    })) };
    const service = Object.create(SettlementsService.prototype) as SettlementsService & Record<string, unknown>;
    Object.assign(service, { employeeProfileModel, pickupModel, settlementModel: { findOne: vi.fn(() => chain(null)) } });

    const staleMethod = await service.getPickupCompletionReadiness('pickup-1', 'user-1', SettlementType.CASH);
    expect(staleMethod).toMatchObject({ ready: false, message: expect.stringContaining('payment method changed') });
    const missingUpi = await service.getPickupCompletionReadiness('pickup-1', 'user-1', SettlementType.UPI);
    expect(missingUpi).toMatchObject({ ready: false, message: expect.stringContaining('UPI ID is missing or invalid') });
  });

  it('rejects completion before OTP consumption when the Service Location account setup is incomplete', async () => {
    const service = Object.create(SettlementsService.prototype) as SettlementsService & Record<string, unknown>;
    const pickup = {
      _id: { toString: () => 'pickup-1' }, divisionId: '64b000000000000000000001',
      assignment: { employeeProfileId: 'employee-1' }, status: PickupStatus.SUMMARY_READY,
      items: [], totals: { totalAmount: 1000 },
    };
    const userLookup = vi.fn();
    Object.assign(service, {
      logger: { error: vi.fn() },
      employeeProfileModel: { findOne: vi.fn(async () => ({ _id: 'employee-1' })) },
      pickupModel: { findById: vi.fn(async () => pickup) },
      settlementModel: { findOne: vi.fn(async () => null) },
      userModel: { findById: userLookup },
      financialPosting: { pickupCompletionAccountReadiness: vi.fn(async () => ({
        ready: false, missingAccountCodes: ['PICKUP_ACQUISITION_EXPENSE'],
      })) },
    });

    const error = await service.verifyClosingOtpAndComplete('pickup-1', 'user-1', { code: '123456' } as never).catch((value: unknown) => value);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as Error).message).not.toContain('PICKUP_ACQUISITION_EXPENSE');
    expect(userLookup).not.toHaveBeenCalled();
  });
});
