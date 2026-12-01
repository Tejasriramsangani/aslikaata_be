import { describe, expect, it } from 'vitest';
import { assertCashIssuanceApproval, assertPhysicalCashLimits, calculatePhysicalCashBalance } from '../src/modules/operations/physical-cash-balance.js';
import { CashHandoverSchema, CashIssuanceRequestSchema, EmployeeCashCountSchema, PhysicalCashMovementSchema, PhysicalCashPolicySchema, PickupCashReservationSchema } from '../src/modules/operations/schemas/physical-cash.schema.js';
import { PhysicalCashService } from '../src/modules/operations/physical-cash.service.js';

describe('P7 physical cash custody foundation', () => {
  it('keeps physical employee cash separate and calculates custody from ledger movements', () => {
    expect(calculatePhysicalCashBalance([
      { amountPaise: 10000, fromCustody: 'COMPANY', toCustody: 'EMPLOYEE' },
      { amountPaise: 2500, fromCustody: 'EMPLOYEE', toCustody: 'COMPANY' },
      { amountPaise: 1200, fromCustody: 'EMPLOYEE', toCustody: 'IN_TRANSIT' },
    ], [], 'EMPLOYEE')).toEqual({ expectedPaise: 6300, reservedPaise: 0, availablePaise: 6300 });
  });

  it('counts an open handover reservation once and preserves disputed custody', () => {
    expect(calculatePhysicalCashBalance([{ amountPaise: 5000, fromCustody: 'COMPANY', toCustody: 'EMPLOYEE' }], [
      { amountPaise: 2000, status: 'HANDOVER_PENDING' }, { amountPaise: 500, status: 'DISPUTED' },
    ], 'EMPLOYEE')).toEqual({ expectedPaise: 5000, reservedPaise: 2500, availablePaise: 2500 });
  });

  it('does not invent negative available cash', () => {
    expect(calculatePhysicalCashBalance([{ amountPaise: 100, fromCustody: 'COMPANY', toCustody: 'EMPLOYEE' }], [
      { amountPaise: 200, status: 'ACTIVE' },
    ], 'EMPLOYEE')).toEqual({ expectedPaise: 100, reservedPaise: 200, availablePaise: 0 });
  });

  it('rejects invalid monetary precision and amounts', () => {
    expect(() => calculatePhysicalCashBalance([{ amountPaise: 1.5, fromCustody: 'COMPANY', toCustody: 'EMPLOYEE' }], [], 'EMPLOYEE')).toThrow('INVALID_CASH_MOVEMENT_AMOUNT');
    expect(() => calculatePhysicalCashBalance([], [{ amountPaise: Number.MAX_SAFE_INTEGER + 1, status: 'ACTIVE' }], 'EMPLOYEE')).toThrow('INVALID_CASH_RESERVATION_AMOUNT');
  });

  it('fails closed for missing policies and enforces aggregate limits in paise', () => {
    expect(() => assertPhysicalCashLimits({ limits: null, amountPaise: 10, companyExposurePaise: 0, locationExposurePaise: 0, employeeCustodyPaise: 0, employeeDailySpendPaise: 0, pickupCashPaise: 0, customerDailyCashPaise: 0, unresolvedExposurePaise: 0 })).toThrow('PHYSICAL_CASH_POLICY_UNCONFIGURED');
    const limits = { companyExposureLimitPaise: 1000, locationExposureLimitPaise: 800, employeeCustodyLimitPaise: 500, employeeDailySpendLimitPaise: 400, perPickupLimitPaise: 300, customerDailyLimitPaise: 350, maxUnresolvedExposurePaise: 450 };
    expect(() => assertPhysicalCashLimits({ limits, amountPaise: 100, companyExposurePaise: 100, locationExposurePaise: 100, employeeCustodyPaise: 100, employeeDailySpendPaise: 100, pickupCashPaise: 0, customerDailyCashPaise: 100, unresolvedExposurePaise: 100 })).not.toThrow();
    expect(() => assertPhysicalCashLimits({ limits, amountPaise: 100, companyExposurePaise: 0, locationExposurePaise: 0, employeeCustodyPaise: 0, employeeDailySpendPaise: 0, pickupCashPaise: 0, customerDailyCashPaise: 300, unresolvedExposurePaise: 0 })).toThrow('PHYSICAL_CASH_LIMIT_EXCEEDED');
  });

  it('validates issuance approval against self-approval, request, custody and company cash', () => {
    const base = { requestedBy: 'employee', approvedBy: 'accountant', requestStatus: 'REQUESTED', requestedPaise: 200,
      approvedPaise: 150, companyAvailablePaise: 300, employeeCustodyPaise: 100,
      policy: { companyExposureLimitPaise: 1000, locationExposureLimitPaise: 800, employeeCustodyLimitPaise: 500,
        employeeDailySpendLimitPaise: 400, perPickupLimitPaise: 300, customerDailyLimitPaise: 350, maxUnresolvedExposurePaise: 450 } };
    expect(() => assertCashIssuanceApproval(base)).not.toThrow();
    expect(() => assertCashIssuanceApproval({ ...base, approvedBy: 'employee' })).toThrow('CASH_ISSUANCE_SELF_APPROVAL');
    expect(() => assertCashIssuanceApproval({ ...base, companyAvailablePaise: 10 })).toThrow('INSUFFICIENT_COMPANY_CASH');
    expect(() => assertCashIssuanceApproval({ ...base, employeeCustodyPaise: 450 })).toThrow('EMPLOYEE_CASH_CUSTODY_LIMIT_EXCEEDED');
    expect(() => assertCashIssuanceApproval({ ...base, requestStatus: 'APPROVED' })).toThrow('CASH_ISSUANCE_REQUEST_NOT_PENDING');
  });

  it('declares uniqueness indexes for source events, requests, handovers, reservations and daily counts', () => {
    expect(PhysicalCashMovementSchema.indexes()).toEqual(expect.arrayContaining([expect.arrayContaining([{ sourceType: 1, sourceId: 1, type: 1 }, { unique: true }])]));
    expect(CashIssuanceRequestSchema.indexes()).toEqual(expect.arrayContaining([expect.arrayContaining([{ idempotencyKey: 1 }, { unique: true }])]));
    expect(PickupCashReservationSchema.indexes()).toEqual(expect.arrayContaining([expect.arrayContaining([{ idempotencyKey: 1 }, { unique: true }])]));
    expect(CashHandoverSchema.indexes()).toEqual(expect.arrayContaining([expect.arrayContaining([{ pickupId: 1 }, { unique: true }])]));
    expect(EmployeeCashCountSchema.indexes()).toEqual(expect.arrayContaining([expect.arrayContaining([{ employeeProfileId: 1, businessDate: 1 }, { unique: true }])]));
    expect(PhysicalCashPolicySchema.indexes()).toEqual(expect.arrayContaining([expect.arrayContaining([{ divisionId: 1, revision: 1 }, { unique: true }])]));
  });

  it('keeps cash APIs fail-closed when the feature flag is absent', async () => {
    const previous = process.env.ENABLE_PHYSICAL_CASH_CUSTODY;
    delete process.env.ENABLE_PHYSICAL_CASH_CUSTODY;
    try {
      const service = Object.create(PhysicalCashService.prototype) as PhysicalCashService;
      await expect(service.requestCash({ userId: 'employee' }, { amountPaise: 100, purpose: 'INITIAL', reason: 'cash allocation', idempotencyKey: 'request-1' })).rejects.toThrow('Physical cash custody is not enabled');
    } finally { if (previous !== undefined) process.env.ENABLE_PHYSICAL_CASH_CUSTODY = previous; }
  });
});
