import { describe, expect, it, vi } from 'vitest';
import { Types, type Connection } from 'mongoose';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { DashboardService } from '../src/modules/analytics/dashboard.controller.js';

describe('DashboardService.locations', () => {
  it('returns only active locations for Super Admin operational selection', async () => {
    const toArray = vi.fn().mockResolvedValue([
      {
        _id: 'active-location',
        name: 'Vijayawada East',
        city: 'Vijayawada',
        state: 'Andhra Pradesh',
        isActive: true,
      },
    ]);
    const sort = vi.fn().mockReturnValue({ toArray });
    const find = vi.fn().mockReturnValue({ sort });
    const db = { collection: vi.fn(() => ({ find })) };
    const service = new DashboardService({ db } as unknown as Connection);

    const result = await service.locations({
      userId: 'super-admin-id',
      staffRole: 'SUPER_ADMIN',
    } as CurrentUserPayload);

    expect(db.collection).toHaveBeenCalledWith('divisions');
    expect(find).toHaveBeenCalledWith(
      { isActive: true },
      { projection: { name: 1, code: 1, city: 1, state: 1, isActive: 1, isDefault: 1 } },
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0].name).toBe('Vijayawada East');
  });

  it('returns the active canonical location for staff still assigned to an explicitly mapped archived division', async () => {
    const alias = new Types.ObjectId('64b000000000000000000001');
    const canonical = new Types.ObjectId('64b000000000000000000002');
    const divisions = {
      findOne: vi.fn(async (filter: { _id: Types.ObjectId }) => String(filter._id) === String(alias)
        ? { _id: alias, operationalOwnerDivisionId: canonical }
        : null),
      find: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([{ _id: canonical, name: 'Vijayawada', code: 'VJA_C', isActive: true }]) }),
    };
    const db = { collection: vi.fn((name: string) => name === 'divisions' ? divisions : { findOne: vi.fn().mockResolvedValue({ divisionId: alias }) }) };
    const service = new DashboardService({ db } as unknown as Connection);

    const result = await service.locations({ userId: '64b000000000000000000004', staffRole: 'ACCOUNTANT' } as CurrentUserPayload);

    expect(result.canConsolidate).toBe(false);
    expect(result.items).toMatchObject([{ _id: canonical, name: 'Vijayawada' }]);
    expect(divisions.find).toHaveBeenCalledWith(
      { _id: canonical, isActive: true },
      { projection: { name: 1, code: 1, city: 1, state: 1, isActive: 1, isDefault: 1 } },
    );
  });
});

describe('DashboardService.scope', () => {
  it('scopes a canonical location to its compatibility-mapped pickup references', async () => {
    const alias = new Types.ObjectId('64b000000000000000000001');
    const canonical = new Types.ObjectId('64b000000000000000000002');
    const divisions = {
      findOne: vi.fn(async (filter: { _id: Types.ObjectId }) => String(filter._id) === String(alias)
        ? { _id: alias, operationalOwnerDivisionId: canonical }
        : { _id: canonical, isActive: true, operationalOwnerDivisionId: null }),
      find: vi.fn().mockReturnValue({ project: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([{ _id: alias }]) }) }),
    };
    const db = { collection: vi.fn((name: string) => name === 'divisions' ? divisions : { findOne: vi.fn().mockResolvedValue({ divisionId: alias }) }) };
    const service = new DashboardService({ db } as unknown as Connection) as unknown as {
      scope: (user: CurrentUserPayload, location: string) => Promise<Record<string, unknown>>;
    };

    const scope = await service.scope({ userId: '64b000000000000000000004', staffRole: 'ACCOUNTANT' } as CurrentUserPayload, String(canonical));

    expect(scope).toEqual({ divisionId: { $in: [canonical, alias] } });
  });
});
