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
    assert.equal(conn.name, env.E2E_DATABASE_NAME);
    const { AdminPickupManagementController } = require('./dist/modules/pickups/admin-pickup-management.controller.js');
    const controller = new AdminPickupManagementController(conn);
    const superAdmin = { staffRole: 'SUPER_ADMIN', userId: '000000000000000000000000' };
    const all = await controller.list(superAdmin, { location: 'all', limit: '10' });
    const divisions = await conn.db.collection('divisions').find({}).limit(3).toArray();
    assert.ok(divisions.length >= 2);
    const a = await controller.list(superAdmin, { location: String(divisions[0]._id), limit: '10' });
    const b = await controller.list(superAdmin, { location: String(divisions[1]._id), limit: '10' });
    assert.equal(a.summary.total + b.summary.total, all.summary.total);
    assert.ok(all.summary.total > 0);
    assert.equal(all.items.length, 10);
    assert.ok(all.items.every((item) => item.divisionId && item.customerName && item.locationName));
    assert.ok(all.items.some((item) => item.customerName !== 'Customer'));
    const catalogRows = await controller.list(superAdmin, { location: 'all', limit: '50' });
    assert.ok(catalogRows.items.some((item) => Array.isArray(item.categoryNames) && item.categoryNames.length));
    const second = await controller.list(superAdmin, { location: 'all', page: '2', limit: '10' });
    assert.equal(second.total, all.total);
    assert.ok(!second.items.some((item) => all.items.some((first) => String(first._id) === String(item._id))));
    const code = all.items[0].pickupCode;
    const searched = await controller.list(superAdmin, { location: 'all', search: code, limit: '10' });
    assert.ok(searched.items.some((item) => item.pickupCode === code));
    const unassigned = await controller.list(superAdmin, { location: 'all', quick: 'unassigned', limit: '10' });
    assert.ok(unassigned.items.every((item) => ['REQUESTED', 'SCHEDULED'].includes(item.status) && !item.assignment?.employeeProfileId));
    const completed = await controller.list(superAdmin, { location: 'all', quick: 'completed', limit: '10' });
    assert.equal(completed.total, all.summary.completed);
    const byCustomer = await controller.list(superAdmin, { location: 'all', search: all.items[0].customerName, limit: '10' });
    assert.ok(byCustomer.total > 0);
    const requestedAsc = await controller.list(superAdmin, { location: 'all', sort: 'requestedAt', direction: 'asc', limit: '10' });
    assert.equal(requestedAsc.total, all.total);
    const settled = await controller.list(superAdmin, { location: 'all', paymentStatus: 'COMPLETED', limit: '10' });
    assert.ok(settled.total > 0);
    assert.ok(settled.items.every((item) => !Object.hasOwn(item, 'settlement')));
    const staff = await conn.db.collection('admincredentials').findOne({ divisionId: divisions[0]._id });
    assert.ok(staff?.userId);
    const dispatcher = { staffRole: 'DISPATCHER', userId: String(staff.userId) };
    const scoped = await controller.list(dispatcher, { location: 'all', limit: '10' });
    assert.equal(scoped.summary.total, a.summary.total);
    assert.ok(scoped.items.every((item) => !item.divisionId || String(item.divisionId) === String(divisions[0]._id)));
    await assert.rejects(() => controller.list(dispatcher, { location: String(divisions[1]._id), limit: '10' }));
    await assert.rejects(() => controller.list(superAdmin, { location: 'all', category: 'invalid' }));
    console.log(JSON.stringify({ all: all.summary.total, locationA: a.summary.total, locationB: b.summary.total, firstPage: all.items.length, secondPage: second.items.length, search: searched.total, unassigned: unassigned.total, checks: 18 }));
  } finally {
    await conn.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
