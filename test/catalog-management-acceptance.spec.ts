import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

function makeService() {
  const slots: any[] = [];
  const ranges: any[] = [];
  let pickupRefs = 0;

  const slotModel: any = {
    findOne: vi.fn((q: any) => {
      const hit = slots.find((s) => {
        if (q._id?.$ne && String(s._id) === String(q._id.$ne)) return false;
        if (q.isActive !== undefined && s.isActive !== q.isActive) return false;
        if (q.isArchived?.$ne && s.isArchived === q.isArchived.$ne) return false;
        if (q.startTime?.$lt && !(s.startTime < q.startTime.$lt)) return false;
        if (q.endTime?.$gt && !(s.endTime > q.endTime.$gt)) return false;
        return true;
      });
      return { session: () => Promise.resolve(hit ?? null), then: (r: any) => Promise.resolve(hit ?? null).then(r) };
    }),
    findById: vi.fn((id: string) => {
      const hit = slots.find((s) => String(s._id) === String(id)) ?? null;
      return { session: () => Promise.resolve(hit), then: (r: any) => Promise.resolve(hit).then(r) };
    }),
    find: vi.fn((filter: any) => ({
      sort: vi.fn(() =>
        slots
          .filter((s) => (filter.isActive ? s.isActive : true) && (filter.isArchived?.$ne ? !s.isArchived : true))
          .sort((a, b) => (a.startMinutes ?? 0) - (b.startMinutes ?? 0) || (a.endMinutes ?? 0) - (b.endMinutes ?? 0)),
      ),
    })),
    create: vi.fn(async (docs: any[]) => {
      const doc = { ...docs[0], _id: `slot-${slots.length + 1}`, save: async () => doc };
      slots.push(doc);
      return [doc];
    }),
    deleteOne: vi.fn(async (q: any) => {
      const idx = slots.findIndex((s) => String(s._id) === String(q._id));
      if (idx >= 0) slots.splice(idx, 1);
      return { deletedCount: 1 };
    }),
    db: { collection: () => ({ countDocuments: vi.fn(async () => pickupRefs) }) },
  };

  const weightRangeModel: any = {
    findOne: vi.fn((q: any) => {
      const hit = ranges.find((r) => {
        if (q._id?.$ne && String(r._id) === String(q._id.$ne)) return false;
        if (q.isActive !== undefined && r.isActive !== q.isActive) return false;
        if (q.isArchived?.$ne && r.isArchived === q.isArchived.$ne) return false;
        if (q.minGrams?.$lt && !(r.minGrams < q.minGrams.$lt)) return false;
        if (q.maxGrams?.$gt && !(r.maxGrams > q.maxGrams.$gt)) return false;
        return true;
      }) ?? null;
      return { session: () => Promise.resolve(hit), then: (r: any) => Promise.resolve(hit).then(r) };
    }),
    findById: vi.fn((id: string) => {
      const hit = ranges.find((r) => String(r._id) === String(id)) ?? null;
      return { session: () => Promise.resolve(hit), then: (r: any) => Promise.resolve(hit).then(r) };
    }),
    find: vi.fn((filter: any) => ({
      sort: vi.fn(async () =>
        ranges
          .filter((r) => (filter.isActive ? r.isActive : true) && (filter.isArchived?.$ne ? !r.isArchived : true))
          .sort((a, b) => a.minGrams - b.minGrams || a.maxGrams - b.maxGrams),
      ),
    })),
    create: vi.fn(async (docs: any[]) => {
      const doc = Array.isArray(docs) ? docs[0] : docs;
      const created = { ...doc, _id: `range-${ranges.length + 1}`, save: async () => created };
      ranges.push(created);
      return Array.isArray(docs) ? [created] : created;
    }),
    deleteOne: vi.fn(async (q: any) => {
      const idx = ranges.findIndex((r) => String(r._id) === String(q._id));
      if (idx >= 0) ranges.splice(idx, 1);
      return { deletedCount: 1 };
    }),
    countDocuments: vi.fn(async () => ranges.length),
    db: { collection: () => ({ countDocuments: vi.fn(async () => pickupRefs) }) },
  };

  const appSettingModel: any = {
    findOneAndUpdate: vi.fn(async () => ({ value: 1 })),
    findOne: vi.fn(async () => null),
  };
  const transactionRunner: any = {
    runInTransaction: async (fn: any) => fn({}),
  };

  const service = new CatalogService(
    {} as any,
    {} as any,
    {} as any,
    slotModel,
    weightRangeModel,
    appSettingModel,
    transactionRunner,
  );
  (service as any).ensureWeightRangesAndSlots = vi.fn(async () => undefined);

  return { service, setPickupRefs: (n: number) => { pickupRefs = n; } };
}

describe('CatalogService Time Slot & Weight Range Management Acceptance', () => {
  it('creates, sorts chronologically, edits, rejects overlaps, and distinguishes delete vs archive for time slots', async () => {
    const { service, setPickupRefs } = makeService();
    const afternoon = await service.createTimeSlot({ startTime: '13:00', endTime: '14:00', displayLabel: 'ignored', maxPickups: 5 });
    const morning = await service.createTimeSlot({ startTime: '09:00', endTime: '10:00', displayLabel: 'ignored', maxPickups: 5 });
    expect(afternoon.displayLabel).toBe('1:00PM - 2:00PM');
    expect(morning.displayLabel).toBe('9:00AM - 10:00AM');

    const listed = await service.listTimeSlots(true);
    expect(listed.map((s) => s.displayLabel)).toEqual(['9:00AM - 10:00AM', '1:00PM - 2:00PM']);

    await expect(service.createTimeSlot({ startTime: '09:30', endTime: '10:30', displayLabel: 'x', maxPickups: 5 })).rejects.toThrow(ConflictException);
    await expect(service.createTimeSlot({ startTime: '22:00', endTime: '02:00', displayLabel: 'x', maxPickups: 5 })).rejects.toThrow(BadRequestException);

    const updated = await service.updateTimeSlot(String(afternoon._id), { startTime: '08:00', endTime: '09:00' });
    expect(updated.displayLabel).toBe('8:00AM - 9:00AM');
    expect((await service.listTimeSlots(true)).map((s) => s.displayLabel)).toEqual(['8:00AM - 9:00AM', '9:00AM - 10:00AM']);

    setPickupRefs(1);
    expect(await service.deleteTimeSlot(String(morning._id))).toEqual({ success: true, archived: true });
    setPickupRefs(0);
    expect(await service.deleteTimeSlot(String(afternoon._id))).toEqual({ success: true, deleted: true });
  });

  it('creates, sorts numerically, rejects overlaps/invalid bounds, and distinguishes delete vs archive for weight ranges', async () => {
    const { service, setPickupRefs } = makeService();
    const r2 = await service.createWeightRange({ name: 'MED', displayLabel: '10 - 25 kg', minGrams: 10000, maxGrams: 25000 });
    const r1 = await service.createWeightRange({ name: 'SMALL', displayLabel: '0 - 10 kg', minGrams: 0, maxGrams: 10000 });
    expect((await service.listWeightRanges(true)).map((r) => r.displayLabel)).toEqual(['0 - 10 kg', '10 - 25 kg']);

    await expect(service.createWeightRange({ name: 'BAD', displayLabel: 'bad', minGrams: -1, maxGrams: 5000 })).rejects.toThrow(BadRequestException);
    await expect(service.createWeightRange({ name: 'OVERLAP', displayLabel: '5 - 15 kg', minGrams: 5000, maxGrams: 15000 })).rejects.toThrow(ConflictException);

    setPickupRefs(2);
    expect(await service.deleteWeightRange(String(r1._id))).toEqual({ success: true, archived: true });
    setPickupRefs(0);
    expect(await service.deleteWeightRange(String(r2._id))).toEqual({ success: true, deleted: true });
  });
});
