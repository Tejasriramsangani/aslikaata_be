const assert = require('node:assert/strict');
const path = require('node:path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const { chromium } = require('../../aslikaata_admin_fe/node_modules/playwright');
const { PickupSchema } = require('./dist/modules/pickups/schemas/pickup.schema.js');
const { PickupEventSchema } = require('./dist/modules/pickups/schemas/pickup-event.schema.js');

const env = dotenv.config({ path: path.join(__dirname, '.env') }).parsed;
const uri = new URL(env.MONGODB_URI);
assert.equal(uri.hostname, '127.0.0.1');
assert.equal(uri.port, '27191');
assert.equal(uri.pathname.slice(1), 'aslikaata_dashboard_20261122_e2e');
assert.equal(env.E2E_DATABASE_NAME, uri.pathname.slice(1));

async function recordsForDivision(db, divisionId) {
  const variants = [divisionId, String(divisionId)];
  const [stock, inward, outward] = await Promise.all([
    db.collection('operations_yard_stock').find({ divisionId: { $in: variants } }).sort({ _id: 1 }).toArray(),
    db.collection('operations_inward_vouchers').find({ divisionId: { $in: variants } }).sort({ _id: 1 }).toArray(),
    db.collection('operations_outward_dispatches').find({ divisionId: { $in: variants } }).sort({ _id: 1 }).toArray(),
  ]);
  return JSON.stringify({ stock, inward, outward });
}

async function main() {
  const conn = await mongoose.createConnection(env.MONGODB_URI).asPromise();
  let browser;
  try {
    const db = conn.db;
    const source = await db.collection('pickups').findOne({
      status: 'ON_THE_WAY',
      'assignment.employeeProfileId': { $type: 'objectId' },
    });
    assert.ok(source, 'Expected an isolated assigned pickup suitable for admin cancellation');
    const base = await db.collection('pickups').findOne({
      divisionId: source.divisionId,
      timeSlotId: { $type: 'objectId' },
      estimatedWeightRangeId: { $type: 'objectId' },
      estimatedWeightSnapshot: { $type: 'object' },
      addressSnapshot: { $type: 'object' },
    });
    assert.ok(base, 'Expected a complete canonical pickup fixture for this Service Location');
    const sourceEvents = await db.collection('pickupevents').find({ pickupId: source._id }).sort({ occurredAt: 1 }).toArray();
    assert.ok(sourceEvents.some((event) => String(event.eventType).includes('ASSIGN')) || source.assignment);
    const employee = await db.collection('employeeprofiles').findOne({ _id: source.assignment.employeeProfileId });
    const assignedBy = source.assignment.assignedBy || sourceEvents.find((event) => /ASSIGN/i.test(event.eventType))?.actor?.userId || (await db.collection('admincredentials').findOne({ role: 'SUPER_ADMIN' }))?.userId;
    assert.ok(employee?.employeeCode && assignedBy, 'Existing assignment must resolve to real employee and actor identities');
    const assignment = {
      ...source.assignment,
      employeeCode: source.assignment.employeeCode || employee.employeeCode,
      assignedBy,
    };

    const id = new mongoose.Types.ObjectId();
    const code = 'QA-LINKED-CANCEL-' + Date.now().toString(36).toUpperCase();
    const now = new Date();
    const Model = conn.model('LinkedCancellationFixturePickup', PickupSchema);
    const fixture = new Model({
      ...base,
      _id: id,
      pickupCode: code,
      status: source.status,
      assignment,
      closure: {},
      timestamps: { ...base.timestamps, ...source.timestamps, cancelledAt: undefined },
      createdAt: now,
      updatedAt: now,
      __v: 0,
    });
    await fixture.validate();
    const persistedFixture = fixture.toObject();
    await db.collection('pickups').insertOne(persistedFixture);
    const clonedHistory = sourceEvents.map((event) => ({
      ...event,
      _id: new mongoose.Types.ObjectId(),
      pickupId: id,
    }));
    const EventModel = conn.model('LinkedCancellationFixtureEvent', PickupEventSchema);
    const assignmentEvent = new EventModel({
      pickupId: id,
      eventType: 'STATUS_ASSIGNED',
      fromStatus: 'SCHEDULED',
      toStatus: 'ASSIGNED',
      occurredAt: assignment.assignedAt || now,
      actor: { userId: assignedBy, role: 'ADMIN', name: 'QA fixture assignment actor' },
      payload: {
        employeeProfileId: String(assignment.employeeProfileId),
        employeeName: assignment.employeeName,
        employeeCode: assignment.employeeCode,
        vehicleNumber: assignment.vehicleNumber,
        vehicleType: assignment.vehicleType,
      },
    });
    await assignmentEvent.validate();
    clonedHistory.push(assignmentEvent.toObject());
    await db.collection('pickupevents').insertMany(clonedHistory);

    const assignmentSnapshot = JSON.stringify(persistedFixture.assignment);
    const assignmentHistoryBefore = await db.collection('pickupevents').find({ pickupId: id }).sort({ occurredAt: 1 }).toArray();
    const inventoryBefore = await recordsForDivision(db, source.divisionId);
    const settlementBefore = await db.collection('settlements').find({}, { projection: { _id: 1, pickupId: 1, status: 1, type: 1, amount: 1, receiptNumber: 1, settledAt: 1 } }).sort({ _id: 1 }).toArray();
    const invoicesBefore = await db.collection('invoices').find({}, { projection: { _id: 1, pickupId: 1, invoiceNumber: 1, status: 1, totalAmount: 1 } }).sort({ _id: 1 }).toArray();

    const completedSettled = await db.collection('pickups').findOne({
      status: 'COMPLETED',
      _id: { $in: settlementBefore.map((row) => new mongoose.Types.ObjectId(String(row.pickupId))) },
    });
    assert.ok(completedSettled, 'Expected a completed pickup with a persisted settlement');
    const linkedSettlementBefore = settlementBefore.filter((row) => String(row.pickupId) === String(completedSettled._id));
    assert.ok(linkedSettlementBefore.length);

    browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto('http://127.0.0.1:3013/login');
    await page.getByLabel('you@company.com').fill(env.ADMIN_BOOTSTRAP_EMAIL);
    await page.locator('input[type=password]').fill(env.ADMIN_BOOTSTRAP_PASSWORD);
    await page.getByRole('button', { name: /Sign In to Command Center/i }).click();
    await page.waitForURL('http://127.0.0.1:3013/', { timeout: 15000 });
    const adminIdentity = await page.evaluate(() => {
      const token = localStorage.getItem('aslikaata_admin_access_token');
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return String(payload.sub || payload.userId || payload.id || '');
    });
    assert.ok(adminIdentity);
    await page.goto('http://127.0.0.1:3013/pickups?pickup=' + encodeURIComponent(code));
    await page.locator('h2').filter({ hasText: code }).waitFor({ timeout: 15000 });
    assert.ok(await page.getByText(persistedFixture.assignment.employeeName, { exact: false }).count());
    assert.ok(await page.getByText(persistedFixture.assignment.vehicleNumber, { exact: false }).count());
    await page.getByRole('button', { name: 'Cancel Pickup' }).click();
    await page.getByLabel('Cancellation reason').selectOption('Unable to fulfill');
    await page.getByLabel('Cancellation remarks').fill('Assigned fixture cancellation integrity check');
    const responsePromise = page.waitForResponse((response) => response.url().includes(`/admin/pickups/${id}/cancel`) && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Confirm cancellation' }).click();
    const cancelResponse = await responsePromise;
    assert.equal(cancelResponse.status(), 201, await cancelResponse.text());

    const cancelled = await db.collection('pickups').findOne({ _id: id });
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(JSON.stringify(cancelled.assignment), assignmentSnapshot);
    assert.equal(String(cancelled.closure.closedBy), adminIdentity);
    const cancelledEvent = await db.collection('pickupevents').findOne({ pickupId: id, toStatus: 'CANCELLED' });
    assert.ok(cancelledEvent?.occurredAt);
    const assignmentHistoryAfter = await db.collection('pickupevents').find({ pickupId: id, eventType: { $regex: 'ASSIGN' } }).sort({ occurredAt: 1 }).toArray();
    const assignmentHistoryExpected = assignmentHistoryBefore.filter((event) => /ASSIGN/i.test(event.eventType));
    assert.deepEqual(assignmentHistoryAfter.map((event) => event.eventType), assignmentHistoryExpected.map((event) => event.eventType));
    assert.equal(await recordsForDivision(db, source.divisionId), inventoryBefore);
    const settlementAfter = await db.collection('settlements').find({}, { projection: { _id: 1, pickupId: 1, status: 1, type: 1, amount: 1, receiptNumber: 1, settledAt: 1 } }).sort({ _id: 1 }).toArray();
    const invoicesAfter = await db.collection('invoices').find({}, { projection: { _id: 1, pickupId: 1, invoiceNumber: 1, status: 1, totalAmount: 1 } }).sort({ _id: 1 }).toArray();
    assert.deepEqual(settlementAfter, settlementBefore);
    assert.deepEqual(invoicesAfter, invoicesBefore);

    await page.reload();
    await page.locator('h2').filter({ hasText: code }).waitFor({ timeout: 15000 });
    const timelineHeading = page.getByRole('heading', { name: 'Lifecycle timeline' });
    await timelineHeading.waitFor();
    const timelineText = await timelineHeading.locator('..').innerText();
    assert.match(timelineText, /Cancelled/i);
    assert.match(timelineText, /ADMIN/i);
    assert.match(timelineText, /Unable to fulfill/);
    const timestampText = new Date(cancelledEvent.occurredAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    assert.ok(timelineText.includes(timestampText), `Timeline did not render persisted event time ${timestampText}`);
    assert.ok(await page.getByText('Assigned fixture cancellation integrity check').count());

    const settledCancel = await page.evaluate(async ({ pickupId }) => {
      const token = localStorage.getItem('aslikaata_admin_access_token');
      const response = await fetch(`http://127.0.0.1:4113/api/v1/admin/pickups/${pickupId}/cancel`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: 'Should not cancel settled pickup' }),
      });
      return { status: response.status, body: await response.json() };
    }, { pickupId: String(completedSettled._id) });
    assert.equal(settledCancel.status, 400);
    assert.equal((await db.collection('pickups').findOne({ _id: completedSettled._id })).status, 'COMPLETED');
    const linkedSettlementAfter = await db.collection('settlements').find({ pickupId: completedSettled._id }, { projection: { _id: 1, pickupId: 1, status: 1, type: 1, amount: 1, receiptNumber: 1, settledAt: 1 } }).sort({ _id: 1 }).toArray();
    assert.deepEqual(linkedSettlementAfter, linkedSettlementBefore);

    console.log(JSON.stringify({
      checks: 18,
      isolatedFixtureSchemaValid: true,
      assignedCancellationStatus: cancelled.status,
      assignmentPointerPreserved: true,
      assignmentHistoryPreserved: assignmentHistoryAfter.length,
      cancellationActorRendered: true,
      cancellationTimestampRendered: true,
      inventorySnapshotUnchanged: true,
      settlementsUnchanged: true,
      invoicesUnchanged: true,
      completedWithSettlementCancellationStatus: settledCancel.status,
      linkedSettlementPreserved: linkedSettlementAfter.length,
    }));
  } finally {
    if (browser) await browser.close();
    await conn.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
