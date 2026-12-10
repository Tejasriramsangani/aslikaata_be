import { afterEach, describe, expect, it, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { OperationsService } from '../src/modules/operations/operations.service.js';
import { EmployeeLocationController } from '../src/modules/employees/employee-location.controller.js';
import { RolesGuard } from '../src/common/guards/roles.guard.js';
import { Reflector } from '@nestjs/core';

const id = '640000000000000000000001';
const futureScheduledDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000 + 5.5 * 60 * 60 * 1000)
  .toISOString()
  .slice(0, 10);
afterEach(() => vi.unstubAllEnvs());
function booking(covered = true) {
  const created = vi.fn(async (rows: any[]) =>
    rows.map((row) => ({ ...row, save: vi.fn(async () => undefined) })),
  );
  const service = Object.assign(Object.create(PickupsService.prototype), {
    addressModel: {
      findOne: vi.fn(async () => ({
        line1: 'Local fixture',
        city: 'Test',
        state: 'AP',
        pincode: '520001',
        location: { coordinates: [80.6, 16.5] },
      })),
    },
    canonicalLocationService: {
      getCanonicalDivision: vi.fn(async () => ({
        _id: id,
      })),
    },
    googleGeoService: { reverse: vi.fn(async () => {
      if (!covered) throw new Error('Location lookup unavailable');
      return { resolved: true, city: 'Vijayawada', state: 'Andhra Pradesh', country: 'India' };
    }) },
    financialPosting: { pickupCompletionAccountReadiness: vi.fn(async () => ({ ready: true, missingAccountCodes: [] })) },
    settingsService: {
      getWorkingDays: vi.fn(async () => [1, 2, 3, 4, 5, 6, 7]),
    },
    holidayService: { isHoliday: vi.fn(async () => false) },
    slotModel: {
      findById: vi.fn(() => {
        const record = {
        _id: id,
        isActive: true,
        maxPickups: 10,
        displayLabel: '9–11',
        startTime: '09:00',
        endTime: '11:00',
        };
        return { session: async () => record, then: (resolve: any) => Promise.resolve(record).then(resolve) };
      }),
    },
    weightRangeModel: {
      findById: vi.fn(() => {
        const record = {
        _id: id,
        isActive: true,
        revision: 1,
        name: 'SMALL',
        displayLabel: '10–20kg',
        minGrams: 10000,
        maxGrams: 20000,
        };
        return { session: async () => record, then: (resolve: any) => Promise.resolve(record).then(resolve) };
      }),
      db: { collection: () => ({ findOneAndUpdate: vi.fn(async () => ({})) }) },
    },
    catalogService: {
      listCategories: vi.fn(async () => [{ _id: id }]),
      listProducts: vi.fn(async () => [{ _id: '640000000000000000000002', categoryId: id, name: 'Paper' }]),
      getActiveRates: vi.fn(async () => [{ productId: '640000000000000000000002' }]),
    },
    sequenceService: {
      generatePickupCode: vi.fn(async () => 'AK-LOCATION'),
      getNextSequence: vi.fn(async () => 1),
    },
    transactionRunner: {
      runInTransaction: vi.fn(async (work: Function) => work({})),
    },
    pickupModel: {
      create: created,
      countDocuments: vi.fn(() => ({ session: vi.fn(async () => 0) })),
      exists: vi.fn(async () => null),
    },
    stateMachine: {
      transition: vi.fn(async ({ pickup, toStatus }) => ({
        ...pickup,
        status: toStatus,
      })),
    },
  });
  const requestPickup = PickupsService.prototype.requestPickup;
  service.requestPickup = (customerId: string, dto: any, actor?: any) => requestPickup.call(service, customerId, {
    ...dto,
    deviceLocation: { lat: 16.5, lng: 80.6, accuracyMeters: 20, capturedAt: new Date().toISOString() },
  }, actor);
  return { service, created };
}
describe('Remaining dashboard integration safeguards', () => {
  it('preserves category-only bookings without adding a product selection', async () => {
    const { service, created } = booking();
    await service.requestPickup(id, {
      addressId: id,
      categoryIds: [id],
      productIds: [],
      scheduledDate: futureScheduledDate,
      timeSlotId: id,
      estimatedWeightRangeId: id,
      estimatedWeightRangeRevision: 1,
      settlementPreference: 'CASH',
    });
    expect(created.mock.calls[0][0][0].requestedProducts).toEqual([]);
  });

  it('persists only backend-validated products associated with selected categories', async () => {
    const { service, created } = booking();
    await service.requestPickup(id, {
      addressId: id,
      categoryIds: [id],
      productIds: ['640000000000000000000002'],
      scheduledDate: futureScheduledDate,
      timeSlotId: id,
      estimatedWeightRangeId: id,
      estimatedWeightRangeRevision: 1,
      settlementPreference: 'CASH',
    });
    expect(created.mock.calls[0][0][0].requestedProducts).toEqual(['640000000000000000000002']);
    const invalid = booking().service;
    await expect(invalid.requestPickup(id, {
      addressId: id,
      categoryIds: [id],
      productIds: ['640000000000000000000003'],
      scheduledDate: futureScheduledDate,
      timeSlotId: id,
      estimatedWeightRangeId: id,
      estimatedWeightRangeRevision: 1,
      settlementPreference: 'CASH',
    })).rejects.toThrow('no longer available');
  });

  it('persists backend-resolved canonical location when booking', async () => {
    const { service, created } = booking();
    await service.requestPickup(id, {
      addressId: id,
      categoryIds: [id],
      scheduledDate: futureScheduledDate,
      timeSlotId: id,
      estimatedWeightRangeId: id,
      estimatedWeightRangeRevision: 1,
      settlementPreference: 'CASH',
    });
    expect(created.mock.calls[0][0][0].divisionId).toBe(id);
  });
  it('requests verification when geocoding is unavailable without creating a pickup', async () => {
    const { service, created } = booking(false);
    await expect(
      service.requestPickup(id, {
        addressId: id,
        categoryIds: [id],
        scheduledDate: futureScheduledDate,
        timeSlotId: id,
        estimatedWeightRangeId: id,
        estimatedWeightRangeRevision: 1,
        settlementPreference: 'CASH',
      }),
    ).rejects.toThrow('Check your location and pickup address again');
    expect(created).not.toHaveBeenCalled();
  });
  it('does not auto-insert example stock/financial records in normal startup', async () => {
    vi.stubEnv('SEED_DEMO_DATA', 'false');
    const count = vi.fn(() => {
      throw Error('Unexpected seed query');
    });
    const service = Object.assign(Object.create(OperationsService.prototype), {
      fuelLogModel: { countDocuments: count },
    });
    await service.onModuleInit();
    expect(count).not.toHaveBeenCalled();
  });
  it.each(['ACCOUNTANT', 'YARD_MANAGER'])(
    'does not allow %s to change employee allocation',
    (role) => {
      const guard = new RolesGuard(new Reflector());
      const context = {
        getClass: () => EmployeeLocationController,
        getHandler: () => EmployeeLocationController.prototype.edit,
        switchToHttp: () => ({
          getRequest: () => ({
            method: 'PATCH',
            user: { roles: ['ADMIN'], staffRole: role },
          }),
        }),
      } as any;
      expect(() => guard.canActivate(context)).toThrow();
    },
  );
  it('keeps Dispatcher employee-management permission', () => {
    const guard = new RolesGuard(new Reflector());
    const context = {
      getClass: () => EmployeeLocationController,
      getHandler: () => EmployeeLocationController.prototype.edit,
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'PATCH',
          user: { roles: ['ADMIN'], staffRole: 'DISPATCHER' },
        }),
      }),
    } as any;
    expect(guard.canActivate(context)).toBe(true);
  });
});
