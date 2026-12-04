import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { DEFAULT_WEIGHT_RANGES } from '../src/modules/catalog/default-weight-ranges.js';
import { visibleCustomerRanges } from '../src/modules/catalog/customer-weight-visibility.js';

function fixture(ranges: any[], marker: boolean) {
  const session = {};
  const rangesModel = { find: vi.fn().mockReturnValue({ session: () => ({ lean: async () => ranges }) }), insertMany: vi.fn().mockResolvedValue([]), updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }) };
  const settings = {
    findOne: vi.fn().mockReturnValue({ session: () => ({ lean: async () => marker ? { value: true } : null }) }),
    findOneAndUpdate: vi.fn().mockResolvedValue({ value: 1 }),
    create: vi.fn().mockResolvedValue([]),
  };
  const runner = { runInTransaction: (work: (s: unknown) => unknown) => work(session) };
  const service = new CatalogService({} as any, {} as any, {} as any, {} as any, rangesModel as any, settings as any, runner as any);
  return { service, rangesModel, settings, session };
}

describe('historical seven-range migration', () => {
  it('does not filter customer ranges based on catalog size, migration, or legacy settings', () => {
    const legacy = { name: 'BULK', minGrams: 50000, maxGrams: 10000000 };
    const migrated = [...DEFAULT_WEIGHT_RANGES, legacy];
    expect(visibleCustomerRanges(migrated, false, true)).toEqual(migrated);
    expect(visibleCustomerRanges(DEFAULT_WEIGHT_RANGES, false, false)).toHaveLength(7);
    const beforeMigration = [...DEFAULT_WEIGHT_RANGES.slice(0, 4), legacy];
    expect(visibleCustomerRanges(beforeMigration, false, false)).toHaveLength(5);
    expect(visibleCustomerRanges(beforeMigration, true, false)).toHaveLength(5);
  });
  it('archives the overlapping legacy bulk range before adding the split ranges', async () => {
    const legacy = { _id: 'legacy-id', name: 'BULK', minGrams: 50000, maxGrams: 10000000 };
    const ranges = [...DEFAULT_WEIGHT_RANGES.slice(0, 4), legacy];
    const { service, rangesModel, settings, session } = fixture(ranges, false);
    await expect(service.migrateDefaultWeightRanges()).resolves.toEqual({ migrated: true });
    expect(rangesModel.insertMany).toHaveBeenCalledWith(DEFAULT_WEIGHT_RANGES.slice(4), { session });
    expect(rangesModel.updateOne).toHaveBeenCalledWith({ _id: 'legacy-id' }, { $set: { isActive: false, isArchived: true }, $inc: { revision: 1 } }, { session, runValidators: true });
    expect(settings.create).toHaveBeenCalledTimes(1);
  });
  it('rejects customized catalogs without writing', async () => {
    const { service, rangesModel, settings } = fixture([], false);
    await expect(service.migrateDefaultWeightRanges()).rejects.toThrow('differs from the supported');
    expect(rangesModel.insertMany).not.toHaveBeenCalled();
    expect(settings.create).not.toHaveBeenCalled();
  });
  it('does not repeat a completed migration', async () => {
    const { service, rangesModel } = fixture([], true);
    await expect(service.migrateDefaultWeightRanges()).resolves.toEqual({ migrated: false });
    expect(rangesModel.find).not.toHaveBeenCalled();
  });
});

describe('slot configuration', () => {
  it('rejects malformed time before entering a transaction', async () => {
    const runInTransaction = vi.fn();
    const service = new CatalogService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any, { runInTransaction } as any);
    await expect(service.createTimeSlot({ startTime: '12:00', endTime: '09:00', displayLabel: 'invalid' })).rejects.toThrow('valid start and end');
    expect(runInTransaction).not.toHaveBeenCalled();
  });
  it('rejects an overlap inside the transaction', async () => {
    const session = {};
    const slots = { findOne: vi.fn().mockReturnValue({ session: async () => ({ _id: 'existing' }) }), create: vi.fn() };
    const settings = { findOneAndUpdate: vi.fn().mockResolvedValue({}) };
    const service = new CatalogService({} as any, {} as any, {} as any, slots as any, {} as any, settings as any, { runInTransaction: (work: (s: unknown) => unknown) => work(session) } as any);
    await expect(service.createTimeSlot({ startTime: '09:00', endTime: '11:00', displayLabel: '9–11' })).rejects.toThrow('overlaps');
    expect(slots.create).not.toHaveBeenCalled();
  });
});
