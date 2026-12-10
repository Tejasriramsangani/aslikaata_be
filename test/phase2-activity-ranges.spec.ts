import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../src/common/guards/roles.guard.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { AdminPickupActivityController } from '../src/modules/pickups/admin-pickup-activity.controller.js';
import { DEFAULT_WEIGHT_RANGES } from '../src/modules/catalog/default-weight-ranges.js';
import { operationalPickupView } from '../src/modules/pickups/admin-pickup-projection.js';
import { PickupsController } from '../src/modules/pickups/pickups.controller.js';

describe('phase 2 ranges and activity permissions', () => {
  it('only exposes approved operational fields in the restricted pickup view', () => {
    const result = operationalPickupView({ _id: 'id', pickupCode: 'AK1', status: 'MEASURED', totals: { totalAmount: 5000 }, items: [{ ratePerKgSnapshot: 200, amount: 5000 }], settlementPreference: 'UPI', customerUpiId: 'customer@upi', arbitraryFutureFinancialField: 42 });
    expect(result).toMatchObject({ _id: 'id', pickupCode: 'AK1', status: 'MEASURED' });
    expect(result).toMatchObject({ settlementPreference: 'UPI', customerUpiId: 'customer@upi' });
    expect(result).not.toHaveProperty('totals');
    expect(result).not.toHaveProperty('items');
    expect(result).not.toHaveProperty('arbitraryFutureFinancialField');
  });
  it('never exposes stale customer UPI instructions for Cash pickups', () => {
    const result = operationalPickupView({ _id: 'id', settlementPreference: 'CASH', customerUpiId: 'stale@upi' });
    expect(result).toMatchObject({ settlementPreference: 'CASH', customerUpiId: null });
  });
  it('redacts legacy list results for dispatchers while retaining finance access', async () => {
    const pickup = { _id: 'id', pickupCode: 'AK1', totals: { totalAmount: 5000 } };
    const controller = new PickupsController({ listAdminPickups: async () => [pickup] } as any);
    const dispatcher = await controller.listAdminPickups(undefined, undefined, { roles: [UserRole.ADMIN], staffRole: StaffRole.DISPATCHER } as any);
    const accountant = await controller.listAdminPickups(undefined, undefined, { roles: [UserRole.ADMIN], staffRole: StaffRole.ACCOUNTANT } as any);
    expect(dispatcher[0]).not.toHaveProperty('totals');
    expect(accountant[0]).toHaveProperty('totals.totalAmount', 5000);
  });
  it('defines seven consecutive, non-overlapping weight ranges', () => {
    expect(DEFAULT_WEIGHT_RANGES).toHaveLength(7);
    expect(DEFAULT_WEIGHT_RANGES[0].minGrams).toBe(0);
    for (let i = 1; i < DEFAULT_WEIGHT_RANGES.length; i++) expect(DEFAULT_WEIGHT_RANGES[i - 1].maxGrams).toBe(DEFAULT_WEIGHT_RANGES[i].minGrams);
    expect(DEFAULT_WEIGHT_RANGES[6].minGrams).toBe(250000);
  });
  it('separates dispatcher activity and accountant payment permissions', () => {
    const guard = new RolesGuard(new Reflector());
    const context = (handler: Function, role: StaffRole) => ({ getHandler: () => handler, getClass: () => AdminPickupActivityController, switchToHttp: () => ({ getRequest: () => ({ method: 'GET', user: { roles: [UserRole.ADMIN], staffRole: role } }) }) }) as any;
    expect(guard.canActivate(context(AdminPickupActivityController.prototype.activity, StaffRole.DISPATCHER))).toBe(true);
    expect(() => guard.canActivate(context(AdminPickupActivityController.prototype.payment, StaffRole.DISPATCHER))).toThrow();
    expect(guard.canActivate(context(AdminPickupActivityController.prototype.payment, StaffRole.ACCOUNTANT))).toBe(true);
    expect(() => guard.canActivate(context(AdminPickupActivityController.prototype.activity, StaffRole.ACCOUNTANT))).toThrow();
  });
});
