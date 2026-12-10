import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

describe('P0 Isolated Replica-Set Concurrency & Transaction Integration', () => {
  let replSet: MongoMemoryReplSet | undefined;
  let dbPath: string | undefined;

  beforeAll(async () => {
    dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'aslikaata-p0-replset-'));
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
      instanceOpts: [{ dbPath }],
    });
    await mongoose.connect(replSet.getUri());
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
    if (dbPath) {
      const tempRoot = path.resolve(os.tmpdir());
      const target = path.resolve(dbPath);
      if (!target.startsWith(`${tempRoot}${path.sep}`) || !path.basename(target).startsWith('aslikaata-p0-replset-')) {
        throw new Error('Refusing to remove a non-test MongoDB directory.');
      }
      fs.rmSync(target, { recursive: true, force: true });
    }
  }, 30_000);

  it('enforces atomic slot capacity=5 under concurrent final-slot booking requests', async () => {
    const db = mongoose.connection.db!;
    const slots = db.collection('test_slots');
    const bookings = db.collection('test_bookings');
    await slots.insertOne({ _id: 'slot-1', maxPickups: 5, reserved: 4 });

    const attemptBooking = async (customerId: string) => {
      const session = await mongoose.startSession();
      try {
        let booked = false;
        await session.withTransaction(async () => {
          const res = await slots.updateOne(
            { _id: 'slot-1', $expr: { $lt: ['$reserved', '$maxPickups'] } } as never,
            { $inc: { reserved: 1 } },
            { session },
          );
          if (res.modifiedCount === 1) {
            await bookings.insertOne({ slotId: 'slot-1', customerId, status: 'SCHEDULED' }, { session });
            booked = true;
          }
        });
        return booked;
      } finally {
        await session.endSession();
      }
    };

    const [r1, r2] = await Promise.all([attemptBooking('cust-5'), attemptBooking('cust-6')]);
    expect([r1, r2].filter(Boolean)).toHaveLength(1);
    const slot = await slots.findOne({ _id: 'slot-1' });
    expect(slot?.reserved).toBe(5);
    expect(await bookings.countDocuments({ slotId: 'slot-1' })).toBe(1);
  });

  it('allows concurrent photo authorization on different purchase lines without __v conflict', async () => {
    const db = mongoose.connection.db!;
    const pickups = db.collection('test_pickups');
    await pickups.insertOne({
      _id: 'pickup-auth-1',
      status: 'IN_PROGRESS',
      __v: 0,
      assignment: { employeeProfileId: 'emp-1' },
      purchaseDraftLines: [
        { lineItemId: 'line-1', productId: 'prod-1', createdByEmployeeUserId: 'user-1', removedAt: null },
        { lineItemId: 'line-2', productId: 'prod-2', createdByEmployeeUserId: 'user-1', removedAt: null },
      ],
    });

    const authorizeLine = async (lineItemId: string, productId: string) => {
      const res = await pickups.updateOne(
        {
          _id: 'pickup-auth-1',
          status: 'IN_PROGRESS',
          'assignment.employeeProfileId': 'emp-1',
          purchaseDraftLines: {
            $elemMatch: { lineItemId, productId, createdByEmployeeUserId: 'user-1', removedAt: null },
          },
        } as never,
        { $set: { updatedAt: new Date() } },
      );
      return res.matchedCount;
    };

    const [m1, m2] = await Promise.all([
      authorizeLine('line-1', 'prod-1'),
      authorizeLine('line-2', 'prod-2'),
    ]);
    expect(m1).toBe(1);
    expect(m2).toBe(1);
  });
});
