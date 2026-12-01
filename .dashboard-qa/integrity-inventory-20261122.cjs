const assert = require('node:assert/strict');
const path = require('node:path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

const env = dotenv.config({ path: path.join(__dirname, '.env') }).parsed;
const uri = new URL(env.MONGODB_URI);
assert.equal(uri.hostname, '127.0.0.1');
assert.equal(uri.port, '27191');
assert.equal(uri.pathname.slice(1), 'aslikaata_dashboard_20261122_e2e');
assert.equal(env.E2E_DATABASE_NAME, uri.pathname.slice(1));

async function main() {
  const conn = await mongoose.createConnection(env.MONGODB_URI).asPromise();
  try {
    const db = conn.db;
    const pickups = await db.collection('pickups').find({}, { projection: { status: 1, assignment: 1, divisionId: 1 } }).toArray();
    const assigned = pickups.filter((pickup) => pickup.assignment?.employeeProfileId);
    const assignmentByStatus = assigned.reduce((counts, pickup) => ({ ...counts, [pickup.status]: (counts[pickup.status] || 0) + 1 }), {});
    const assignmentEvents = await db.collection('pickupevents').find({ eventType: { $regex: 'ASSIGN' } }, { projection: { pickupId: 1, eventType: 1 } }).toArray();
    const eventPickupIds = new Set(assignmentEvents.map((event) => String(event.pickupId)));
    const assignedWithHistory = assigned.filter((pickup) => eventPickupIds.has(String(pickup._id)));
    const settlements = await db.collection('settlements').find({}, { projection: { pickupId: 1, status: 1 } }).toArray();
    const settledPickupIds = new Set(settlements.map((row) => String(row.pickupId)));
    const assignedWithSettlement = assigned.filter((pickup) => settledPickupIds.has(String(pickup._id)));
    const completedWithSettlement = pickups.filter((pickup) => pickup.status === 'COMPLETED' && settledPickupIds.has(String(pickup._id)));
    const result = {
      isolatedDatabase: conn.name,
      pickupCount: pickups.length,
      assignedPickupCount: assigned.length,
      assignmentByStatus,
      assignmentEventCount: assignmentEvents.length,
      assignedPickupsWithHistory: assignedWithHistory.length,
      statusCounts: pickups.reduce((counts, pickup) => ({ ...counts, [pickup.status]: (counts[pickup.status] || 0) + 1 }), {}),
      settlementCount: settlements.length,
      assignedWithSettlement: assignedWithSettlement.length,
      completedWithSettlement: completedWithSettlement.length,
      yardStockDocuments: await db.collection('operations_yard_stock').countDocuments({}),
      inwardVoucherDocuments: await db.collection('operations_inward_vouchers').countDocuments({}),
      employeeAccounts: await db.collection('admincredentials').countDocuments({ role: 'DISPATCHER' }),
    };
    assert.equal(result.isolatedDatabase, env.E2E_DATABASE_NAME);
    console.log(JSON.stringify(result));
  } finally {
    await conn.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
