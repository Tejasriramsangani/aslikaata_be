import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import {
  DashboardService,
  dashboardRange,
} from '../src/modules/analytics/dashboard.controller.js';

describe('Dashboard date and scope boundaries', () => {
  it('uses inclusive IST dates with an exclusive next-day boundary', () => {
    const r = dashboardRange('2026-11-22', '2026-11-22');
    expect(r.start.toISOString()).toBe('2026-11-21T18:30:00.000Z');
    expect(r.end.toISOString()).toBe('2026-11-22T18:30:00.000Z');
  });
  it.each([
    ['2026-02-30', '2026-03-01'],
    ['bad', '2026-11-22'],
    ['2026-11-23', '2026-11-22'],
    ['2020-01-01', '2026-11-22'],
  ])('rejects invalid/unbounded ranges %s %s', (from, to) => {
    expect(() => dashboardRange(from, to)).toThrow();
  });
  it('denies consolidated access for non-Super-Admin before querying records', async () => {
    const collection = vi.fn();
    const service = new DashboardService({ db: { collection } } as never);
    await expect(
      service.overview(
        {
          userId: '000000000000000000000001',
          roles: ['ADMIN'],
          staffRole: 'DISPATCHER',
        },
        '2026-11-22',
        '2026-11-22',
      ),
    ).rejects.toThrow('Super Admin');
    expect(collection).not.toHaveBeenCalled();
  });
  it('rejects malformed and forged location access before business queries', async () => {
    const db = {
      collection: vi.fn((name: string) => name === 'divisions'
        ? { findOne: vi.fn(async ({ _id }: { _id: Types.ObjectId }) => ({ _id, isActive: true })),
            find: vi.fn(() => ({ project: vi.fn(() => ({ toArray: vi.fn(async () => []) })) })) }
        : { findOne: vi.fn(async () => ({ divisionId: new Types.ObjectId('000000000000000000000003') })) }),
    };
    const service = new DashboardService({ db } as never);
    const user = {
      userId: '000000000000000000000001',
      roles: ['ADMIN'],
      staffRole: 'DISPATCHER',
    };
    await expect(
      service.overview(user, '2026-11-22', '2026-11-22', 'bad'),
    ).rejects.toThrow('Invalid');
    await expect(
      service.overview(
        user,
        '2026-11-22',
        '2026-11-22',
        '000000000000000000000002',
      ),
    ).rejects.toThrow('access');
    expect(
      db.collection.mock.calls.every(([name]) => ['admincredentials', 'divisions'].includes(name)),
    ).toBe(true);
  });
});
