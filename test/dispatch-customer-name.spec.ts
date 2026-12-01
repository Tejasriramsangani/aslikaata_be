import { describe, expect, it, vi } from 'vitest';
import { AvailabilityService } from '../src/modules/routing/services/availability.service.js';

const customerId = '000000000000000000000101';
const otherId = '000000000000000000000102';

function harness(rows: any[], profiles: any[]) {
  const pickupQuery = {
    populate: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(rows),
  };
  const profileQuery = { select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(profiles) };
  const customerProfileModel = { find: vi.fn().mockReturnValue(profileQuery) };
  const service = Object.assign(Object.create(AvailabilityService.prototype), {
    pickupModel: { find: vi.fn().mockReturnValue(pickupQuery) }, customerProfileModel,
  }) as AvailabilityService;
  return { service, customerProfileModel, profileQuery };
}

const pickup = (overrides = {}) => ({ customerId, scheduledDate: '2026-11-23', status: 'SCHEDULED', ...overrides });

describe('Dispatch saved customer names', () => {
  it('resolves the saved profile name even though the pickup has no name field', async () => {
    const { service } = harness([pickup()], [{ userId: customerId, fullName: '  Local Test Customer  ' }]);
    expect((await service.getDailyPickups({ date: '2026-11-23' }))[0].customerName).toBe('Local Test Customer');
  });

  it('uses the current profile rather than a stale pickup/address name', async () => {
    const { service } = harness([pickup({ customerName: 'Old Name', addressSnapshot: { name: 'Older Name' } })],
      [{ userId: customerId, fullName: 'Updated Name' }]);
    expect((await service.getDailyPickups({ date: '2026-11-23' }))[0].customerName).toBe('Updated Name');
  });

  it('batch-loads unique customers and keeps their names associated with the correct pickups', async () => {
    const { service, customerProfileModel, profileQuery } = harness(
      [pickup(), pickup({ customerId: otherId }), pickup()],
      [{ userId: otherId, fullName: 'Second Customer' }, { userId: customerId, fullName: 'First Customer' }],
    );
    const result = await service.getDailyPickups({ date: '2026-11-23' });
    expect(result.map((p) => p.customerName)).toEqual(['First Customer', 'Second Customer', 'First Customer']);
    expect(customerProfileModel.find).toHaveBeenCalledExactlyOnceWith({ userId: { $in: [customerId, otherId] } });
    expect(profileQuery.select).toHaveBeenCalledWith('userId fullName');
  });

  it('falls back to a valid legacy name and then Customer for missing, blank or invalid names', async () => {
    const { service } = harness([
      pickup({ customerName: '  Legacy Name  ' }),
      pickup({ customerName: ' ', addressSnapshot: { name: ' Address Name ' } }),
      pickup({ customerName: 123, addressSnapshot: { name: ' ' } }),
      pickup({ customerId: otherId }),
    ], [{ userId: customerId, fullName: ' ' }, { userId: otherId, fullName: null }]);
    expect((await service.getDailyPickups({ date: '2026-11-23' })).map((p) => p.customerName))
      .toEqual(['Legacy Name', 'Address Name', 'Customer', 'Customer']);
  });

  it('reads the name again after refresh and assignment without changing operational fields', async () => {
    const row = pickup({ assignment: null });
    const profiles = [{ userId: customerId, fullName: 'Original Name' }];
    const { service } = harness([row], profiles);
    expect((await service.getDailyPickups({ date: '2026-11-23' }))[0].customerName).toBe('Original Name');
    profiles[0].fullName = 'Current Name';
    row.status = 'ASSIGNED';
    const assigned = (await service.getDailyPickups({ date: '2026-11-23' }))[0];
    expect(assigned).toMatchObject({ customerName: 'Current Name', status: 'ASSIGNED', scheduledDate: row.scheduledDate });
  });

  it('does not query profiles when the dispatch list is empty', async () => {
    const { service, customerProfileModel } = harness([], []);
    expect(await service.getDailyPickups({ date: '2026-11-23' })).toEqual([]);
    expect(customerProfileModel.find).not.toHaveBeenCalled();
  });
});
