import mongoose from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { PickupSchema } from '../src/modules/pickups/schemas/pickup.schema.js';

describe('pickup optimistic concurrency using an isolated collection stub', () => {
  it('produces one successful save and one stale conflict for overlapping assignment saves', async () => {
    const connection = mongoose.createConnection();
    const Pickup = connection.model('PickupConcurrencyTest', PickupSchema);
    const id = new mongoose.Types.ObjectId();
    let storedVersion = 0;
    const writes: Array<Record<string, unknown>> = [];
    const update = vi.spyOn(Pickup.collection, 'updateOne').mockImplementation(async (filter: any, changes: any) => {
      writes.push(filter);
      if (filter.__v !== storedVersion) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 } as any;
      storedVersion += changes.$inc?.__v ?? 0;
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 } as any;
    });
    try {
      const first = Pickup.hydrate({ _id: id, __v: 0, status: 'SCHEDULED', assignment: null });
      const second = Pickup.hydrate({ _id: id, __v: 0, status: 'SCHEDULED', assignment: null });
      first.status = 'ASSIGNED' as any;
      second.status = 'ASSIGNED' as any;
      const results = await Promise.allSettled([first.save({ validateBeforeSave: false }), second.save({ validateBeforeSave: false })]);
      expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((item) => item.status === 'rejected');
      expect(rejected && rejected.status === 'rejected' && rejected.reason.name).toBe('VersionError');
      expect(writes).toHaveLength(2);
      expect(writes.every((filter) => filter.__v === 0)).toBe(true);
    } finally {
      update.mockRestore();
      await connection.close();
    }
  });
});
