import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { matchesActiveWeightRangeRevision, snapshotWeightRange } from '../src/modules/catalog/weight-range-contract.js';
import { formatTimeSlotLabel } from '../src/common/utils/time-slot-format.util.js';

const query = <T>(initialRows: T[]) => {
  let rows = [...initialRows];
  const result: any = {
    sort(spec?: Record<string, 1 | -1>) {
      if (spec) rows.sort((a: any, b: any) => {
        for (const [key, direction] of Object.entries(spec)) {
          const left = key === '_id' ? String(a[key]) : a[key];
          const right = key === '_id' ? String(b[key]) : b[key];
          if (left < right) return -1 * direction;
          if (left > right) return 1 * direction;
        }
        return 0;
      });
      return result;
    },
    lean: async () => rows,
    session: () => result,
    then: (resolve: (value: T[]) => unknown, reject: (error: unknown) => unknown) => Promise.resolve(rows).then(resolve, reject),
  };
  return result;
};

function harness(initialRanges: any[] = [], overlap: any = null) {
  const session = { transaction: true };
  let committed = false;
  const settingsValues = new Map<string, number>();
  const settings = {
    findOneAndUpdate: vi.fn(async ({ key }: { key: string }) => {
      const value = (settingsValues.get(key) ?? 0) + 1;
      settingsValues.set(key, value);
      return { key, value };
    }),
    findOne: vi.fn(({ key }: { key: string }) => ({ lean: async () => {
      const value = settingsValues.get(key);
      return value === undefined ? null : { key, value };
    } })),
    create: vi.fn(async (rows: any[]) => rows),
  };
  const ranges = {
    findOne: vi.fn(() => ({ session: async () => overlap })),
    find: vi.fn(() => query(initialRanges)),
    create: vi.fn(async (rows: any[]) => rows.map((row, index) => ({ ...row, _id: `created-${index}` }))),
    insertMany: vi.fn(async () => []),
    updateOne: vi.fn(async () => ({ modifiedCount: 1 })),
    deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
    db: { collection: () => ({ countDocuments: async () => 0 }) },
  };
  const timeSlots = {
    find: vi.fn(() => query(initialRanges)),
    findOne: vi.fn(() => ({ session: async () => overlap })),
    create: vi.fn(async (rows: any[]) => rows.map((row, index) => ({ ...row, _id: `slot-${index}` }))),
  };
  const gateway = { emitCatalogConfigurationChanged: vi.fn(async () => {
    if (!committed) throw new Error('configuration event emitted before transaction committed');
  }) };
  const transactionRunner = { runInTransaction: async (work: (value: any) => Promise<any>) => {
    const result = await work(session);
    committed = true;
    return result;
  } };
  const service = new CatalogService(
    {} as any, {} as any, {} as any, timeSlots as any, ranges as any, settings as any,
    transactionRunner as any, undefined, undefined, undefined, gateway as any,
  );
  return { service, ranges, timeSlots, settings, gateway, session, settingsValues };
}

describe('Admin-managed weight catalog synchronization contract', () => {
  it.each([3, 6, 7, 10])('returns all %i active configured ranges in numerical order', async (count) => {
    const rows = Array.from({ length: count }, (_, index) => ({
      _id: `id-${String(count - index).padStart(2, '0')}`,
      name: `RANGE_${index}`,
      displayLabel: `Range ${index}`,
      minGrams: index * 1000,
      maxGrams: (index + 1) * 1000,
      isActive: true,
      isArchived: false,
      revision: 1,
    })).reverse();
    const { service } = harness(rows);
    const response = await service.listCustomerWeightRanges();
    expect(response.ranges).toHaveLength(count);
    expect(response.ranges.map((range) => range.displayLabel)).toEqual(Array.from({ length: count }, (_, index) => `Range ${index}`));
    expect(response.ranges.map((range) => range.id)).toEqual(Array.from({ length: count }, (_, index) => `id-${String(count - index).padStart(2, '0')}`));
    expect(response.ranges.every((range) => range.scope === 'GLOBAL' && range.revision === 1)).toBe(true);
  });

  it('commits a dynamic range before broadcasting its revision invalidation', async () => {
    const { service, ranges, gateway, settings, session } = harness();
    const result = await service.createWeightRange({
      name: 'CUSTOM_35_39', displayLabel: 'Custom 35–39 kg', minGrams: 35000,
      maxGrams: 39000, isOpenEnded: false,
    });
    expect(result.displayLabel).toBe('Custom 35–39 kg');
    expect(ranges.findOne).toHaveBeenCalledWith(expect.objectContaining({
      isActive: true, isArchived: { $ne: true }, minGrams: { $lt: 39000 }, maxGrams: { $gt: 35000 },
    }));
    expect(settings.findOneAndUpdate).toHaveBeenCalledWith(
      { key: 'catalogConfigurationMutationLock' }, { $inc: { value: 1 } },
      { upsert: true, session, returnDocument: 'after' },
    );
    expect(gateway.emitCatalogConfigurationChanged).toHaveBeenCalledWith('weight-ranges', 1);
  });

  it('rejects active overlaps, invalid precision, and open-ended ranges in the middle', async () => {
    const active = { _id: 'overlap', displayLabel: '20–30 kg' };
    const conflict = harness([], active);
    await expect(conflict.service.createWeightRange({ name: 'BAD', displayLabel: '25–29 kg', minGrams: 25000, maxGrams: 29000 })).rejects.toThrow('overlaps active range');
    expect(conflict.ranges.create).not.toHaveBeenCalled();
    expect(conflict.gateway.emitCatalogConfigurationChanged).not.toHaveBeenCalled();

    const invalidPrecision = harness();
    await expect(invalidPrecision.service.createWeightRange({ name: 'BAD', displayLabel: '1.05–2 kg', minGrams: 1050, maxGrams: 2000 })).rejects.toThrow('0.1 kg precision');
    expect(invalidPrecision.settings.findOneAndUpdate).not.toHaveBeenCalled();

    const open = harness();
    await open.service.createWeightRange({ name: 'OPEN', displayLabel: '15 kg and above', minGrams: 15000, maxGrams: Number.MAX_SAFE_INTEGER, isOpenEnded: true });
    open.ranges.findOne.mockImplementation(() => ({ session: async () => ({ displayLabel: '15 kg and above' }) }));
    await expect(open.service.createWeightRange({ name: 'AFTER', displayLabel: '20–30 kg', minGrams: 20000, maxGrams: 30000 })).rejects.toThrow('overlaps active range');
  });

  it('reports conflicts without changing existing configurations', async () => {
    const ranges = [
      { _id: 'a', displayLabel: '15 kg+', minGrams: 15000, maxGrams: Number.MAX_SAFE_INTEGER },
      { _id: 'b', displayLabel: '20–30 kg', minGrams: 20000, maxGrams: 30000 },
      { _id: 'c', displayLabel: '30–40 kg', minGrams: 30000, maxGrams: 40000 },
    ];
    const h = harness(ranges);
    const report = await h.service.getWeightRangeConflictReport();
    expect(report.conflicts).toHaveLength(2);
    expect(report.conflicts[0]).toMatchObject({ first: { id: 'a' }, second: { id: 'b' } });
    expect(report.boundarySemantics).toContain('[minimum, maximum)');
    expect(report.remediationPlan.join(' ')).toContain('no records are changed');
    expect(h.ranges.updateOne).not.toHaveBeenCalled();
    expect(h.ranges.deleteOne).not.toHaveBeenCalled();
  });

  it('checks selected range revisions and snapshots immutable historical meaning', () => {
    const range = {
      _id: 'range-id', name: 'CUSTOM', displayLabel: '15 kg and above', minGrams: 15000,
      maxGrams: Number.MAX_SAFE_INTEGER, isOpenEnded: true, isActive: true, revision: 4,
    };
    expect(matchesActiveWeightRangeRevision(range, 4)).toBe(true);
    expect(matchesActiveWeightRangeRevision(range, 3)).toBe(false);
    expect(matchesActiveWeightRangeRevision({ ...range, isActive: false }, 4)).toBe(false);
    const snapshot = snapshotWeightRange(range);
    expect(snapshot).toEqual({ name: 'CUSTOM', displayLabel: '15 kg and above', minGrams: 15000, maxGrams: Number.MAX_SAFE_INTEGER, isOpenEnded: true, revision: 4 });
    range.displayLabel = 'Admin changed label';
    range.minGrams = 20000;
    expect(snapshot.displayLabel).toBe('15 kg and above');
    expect(snapshot.minGrams).toBe(15000);
  });

  it('canonicalizes and numerically sorts customer time slots', async () => {
    const slots = [
      { _id: 'late', startTime: '13:00', endTime: '14:00', displayLabel: 'legacy' },
      { _id: 'early', startTime: '09:00', endTime: '10:00', displayLabel: 'legacy' },
    ];
    const { service } = harness(slots);
    const result = await service.listTimeSlots(true);
    expect(result.map((slot) => slot._id)).toEqual(['early', 'late']);
    expect(result.map((slot) => slot.displayLabel)).toEqual(['9:00AM - 10:00AM', '1:00PM - 2:00PM']);
    expect(formatTimeSlotLabel('09:00', '10:00')).toBe('9:00AM - 10:00AM');
  });
});
