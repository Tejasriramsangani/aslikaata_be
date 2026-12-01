const assert = require('node:assert/strict');
const path = require('node:path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const { chromium } = require('../../aslikaata_admin_fe/node_modules/playwright');
const { PickupSchema } = require('./dist/modules/pickups/schemas/pickup.schema.js');

const env = dotenv.config({ path: path.join(__dirname, '.env') }).parsed;
const uri = new URL(env.MONGODB_URI);
assert.equal(uri.hostname, '127.0.0.1');
assert.equal(uri.port, '27191');
assert.equal(uri.pathname.slice(1), 'aslikaata_dashboard_20261122_e2e');
assert.equal(env.E2E_DATABASE_NAME, uri.pathname.slice(1));

async function main() {
  const conn = await mongoose.createConnection(env.MONGODB_URI).asPromise();
  let browser;
  try {
    const source = await conn.db.collection('pickups').findOne({ divisionId: { $type: 'objectId' }, customerId: { $type: 'objectId' } });
    assert.ok(source, 'Expected isolated test ownership records');
    const code = 'QA-CANCEL-' + Date.now().toString(36).toUpperCase();
    const id = new mongoose.Types.ObjectId();
    {
      const now = new Date();
      const fixture = {
        _id: id, pickupCode: code, customerId: source.customerId, divisionId: source.divisionId,
        status: 'SCHEDULED', pickupSize: 'SMALL',
        addressSnapshot: { line1: 'QA cancellation address', line2: '', houseNumber: '', city: 'QA City', state: 'QA State', pincode: '000000', location: { type: 'Point', coordinates: [80.63, 16.51] }, landmark: 'QA' },
        scheduledDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now),
        timeSlotId: new mongoose.Types.ObjectId(), timeSlotSnapshot: { startTime: '09:00', endTime: '11:00', displayLabel: '9 AM - 11 AM' },
        estimatedWeightRangeId: new mongoose.Types.ObjectId(), estimatedWeightSnapshot: { name: '0-10kg', displayLabel: '0-10 kg', minGrams: 0, maxGrams: 10000 },
        categories: [], requestedProducts: [], settlementPreference: 'CASH', assignment: null,
        timestamps: { requestedAt: now, scheduledAt: now }, preparation: { tools: [], remarks: '' }, photos: [], items: [],
        totals: { grossWeightGrams: 0, wastageGrams: 0, netWeightGrams: 0, totalAmount: 0 }, confirmation: {}, closure: {},
        orderMeta: { orderType: 'BULK', limitKgApplied: 10, rangeMinKg: 0, rangeMaxKg: 10, decidedAt: now },
        unassigned: true, needsAdminReview: false, createdAt: now, updatedAt: now, __v: 0,
      };
      const Model = conn.model('CancellationFixturePickup', PickupSchema);
      const doc = new Model(fixture);
      await doc.validate();
      await conn.db.collection('pickups').insertOne(doc.toObject());
    }
    browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto('http://127.0.0.1:3013/login');
    await page.getByLabel('you@company.com').fill(env.ADMIN_BOOTSTRAP_EMAIL);
    await page.locator('input[type=password]').fill(env.ADMIN_BOOTSTRAP_PASSWORD);
    await page.getByRole('button', { name: /Sign In to Command Center/i }).click();
    await page.waitForURL('http://127.0.0.1:3013/', { timeout: 15000 });
    const adminIdentity = await page.evaluate(() => {
      const token = localStorage.getItem('aslikaata_admin_access_token');
      if (!token) throw new Error('Admin access token missing after login');
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return String(payload.sub || payload.userId || payload.id || '');
    });
    assert.ok(adminIdentity, 'Authenticated admin identity must be available from access token');
    const operationalFixture = await conn.db.collection('pickups').findOne({ _id: id });
    await page.goto('http://127.0.0.1:3013/pickups?pickup=' + encodeURIComponent(code));
    await page.locator('h2').filter({ hasText: code }).waitFor({ timeout: 15000 });
    const operationalBefore = await page.evaluate(async ({ date, code }) => {
      const token = localStorage.getItem('aslikaata_admin_access_token');
      const headers = { authorization: `Bearer ${token}` };
      const [dashboardResponse, calendarResponse] = await Promise.all([
        fetch(`http://127.0.0.1:4113/api/v1/admin/dashboard?from=${date}&to=${date}&location=all`, { headers }),
        fetch(`http://127.0.0.1:4113/api/v1/admin/dashboard/calendar?from=${date}&to=${date}&location=all`, { headers }),
      ]);
      const [dashboard, calendar] = await Promise.all([dashboardResponse.json(), calendarResponse.json()]);
      return { dashboardStatus: dashboardResponse.status, calendarStatus: calendarResponse.status, pending: dashboard.data?.kpis?.pending, calendarHasPickup: calendar.data?.items?.some((item) => item.pickupCode === code) };
    }, { date: operationalFixture.scheduledDate, code });
    assert.equal(operationalBefore.dashboardStatus, 200);
    assert.equal(operationalBefore.calendarStatus, 200);
    assert.equal(operationalBefore.calendarHasPickup, true);
    await page.getByRole('button', { name: 'Cancel Pickup' }).click();
    await page.getByLabel('Cancellation reason').selectOption('Duplicate request');
    await page.getByLabel('Cancellation remarks').fill('Dedicated isolated QA cancellation check');
    const settlementCountBefore = await conn.db.collection('settlements').countDocuments({});
    const stockCountBefore = await conn.db.collection('yardstocks').countDocuments({});
    const cancelledCountBefore = await conn.db.collection('pickups').countDocuments({ status: 'CANCELLED' });
    const responsePromise = page.waitForResponse((response) => response.url().includes(`/admin/pickups/${id}/cancel`) && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Confirm cancellation' }).click();
    const cancelResponse = await responsePromise;
    const responseBody = await cancelResponse.json();
    assert.equal(cancelResponse.status(), 201, JSON.stringify(responseBody));
    await page.getByText('Pickup cancelled.').waitFor();
    const saved = await conn.db.collection('pickups').findOne({ _id: id });
    assert.equal(saved.status, 'CANCELLED');
    assert.equal(saved.closure?.reason, 'Duplicate request');
    assert.equal(saved.closure?.notes, 'Dedicated isolated QA cancellation check');
    assert.ok(saved.timestamps?.cancelledAt);
    assert.equal(String(saved.closure?.closedBy), adminIdentity);
    const event = await conn.db.collection('pickupevents').findOne({ pickupId: id, toStatus: 'CANCELLED' });
    assert.ok(event);
    assert.equal(event.eventType, 'STATUS_CANCELLED');
    assert.equal(String(event.actor.userId), String(saved.closure.closedBy));
    assert.ok(event.occurredAt);
    assert.equal(event.payload.reason, 'Duplicate request');
    assert.equal(event.payload.notes, 'Dedicated isolated QA cancellation check');
    await page.reload();
    await page.locator('h2').filter({ hasText: code }).waitFor({ timeout: 15000 });
    assert.ok(await page.getByText('Duplicate request').count());
    assert.ok(await page.getByText('Dedicated isolated QA cancellation check').count());
    assert.ok(await page.getByText('CANCELLED').count());
    assert.ok(await page.getByText(/STATUS CANCELLED|CANCELLED/).count());
    const cancelledRow = page.locator('tr').filter({ hasText: code });
    await cancelledRow.waitFor({ timeout: 10000 });
    assert.match(await cancelledRow.innerText(), /Cancelled/i);
    const cancelledKpiText = await page.locator('section.grid button').nth(5).innerText();
    assert.match(cancelledKpiText, /Cancelled/i);
    const cancelledKpi = Number(cancelledKpiText.match(/\d+/)?.[0]);
    const countAfter = await conn.db.collection('pickups').countDocuments({ status: 'CANCELLED' });
    assert.equal(cancelledKpi, countAfter);
    assert.equal(await conn.db.collection('pickups').countDocuments({ status: 'CANCELLED', _id: id }), 1);
    assert.equal(await conn.db.collection('pickupevents').countDocuments({ pickupId: id, toStatus: 'CANCELLED' }), 1);
    assert.equal(await conn.db.collection('pickups').countDocuments({ status: 'CANCELLED' }), cancelledCountBefore + 1);
    assert.equal(await conn.db.collection('settlements').countDocuments({}), settlementCountBefore);
    assert.equal(await conn.db.collection('yardstocks').countDocuments({}), stockCountBefore);
    const operationalAfter = await page.evaluate(async ({ date, code }) => {
      const token = localStorage.getItem('aslikaata_admin_access_token');
      const headers = { authorization: `Bearer ${token}` };
      const [dashboardResponse, calendarResponse] = await Promise.all([
        fetch(`http://127.0.0.1:4113/api/v1/admin/dashboard?from=${date}&to=${date}&location=all`, { headers }),
        fetch(`http://127.0.0.1:4113/api/v1/admin/dashboard/calendar?from=${date}&to=${date}&location=all`, { headers }),
      ]);
      const [dashboard, calendar] = await Promise.all([dashboardResponse.json(), calendarResponse.json()]);
      return { dashboardStatus: dashboardResponse.status, calendarStatus: calendarResponse.status, pending: dashboard.data?.kpis?.pending, calendarHasPickup: calendar.data?.items?.some((item) => item.pickupCode === code) };
    }, { date: saved.scheduledDate, code });
    assert.equal(operationalAfter.dashboardStatus, 200);
    assert.equal(operationalAfter.calendarStatus, 200);
    assert.equal(operationalBefore.pending - operationalAfter.pending, 1);
    assert.equal(operationalAfter.calendarHasPickup, false);
    const second = await page.evaluate(async ({ id }) => {
      const token = localStorage.getItem('aslikaata_admin_access_token');
      const response = await fetch(`http://127.0.0.1:4113/api/v1/admin/pickups/${id}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ reason: 'Duplicate attempt' }) });
      return { status: response.status, body: await response.json() };
    }, { id: String(id) });
    assert.equal(second.status, 400);
    assert.equal(await conn.db.collection('pickupevents').countDocuments({ pickupId: id, toStatus: 'CANCELLED' }), 1);

    const invalidId = new mongoose.Types.ObjectId();
    const invalidCode = 'QA-CANCEL-INVALID-' + Date.now().toString(36).toUpperCase();
    await conn.db.collection('pickups').insertOne({
      ...saved, _id: invalidId, pickupCode: invalidCode, status: 'COMPLETED',
      closure: {}, timestamps: { ...saved.timestamps, cancelledAt: undefined, completedAt: new Date() }, __v: 0,
    });
    const unauthorized = await page.evaluate(async ({ id }) => {
      const response = await fetch(`http://127.0.0.1:4113/api/v1/admin/pickups/${id}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'Unauthorized request' }) });
      return { status: response.status, body: await response.json() };
    }, { id: String(invalidId) });
    assert.equal(unauthorized.status, 401);
    const invalidLifecycle = await page.evaluate(async ({ id }) => {
      const token = localStorage.getItem('aslikaata_admin_access_token');
      const response = await fetch(`http://127.0.0.1:4113/api/v1/admin/pickups/${id}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ reason: 'Invalid lifecycle cancellation' }) });
      return { status: response.status, body: await response.json() };
    }, { id: String(invalidId) });
    assert.equal(invalidLifecycle.status, 400);
    assert.equal((await conn.db.collection('pickups').findOne({ _id: invalidId })).status, 'COMPLETED');
    assert.equal(await conn.db.collection('pickupevents').countDocuments({ pickupId: invalidId, toStatus: 'CANCELLED' }), 0);

    const concurrentId = new mongoose.Types.ObjectId();
    const concurrentCode = 'QA-CANCEL-RACE-' + Date.now().toString(36).toUpperCase();
    await conn.db.collection('pickups').insertOne({
      ...saved, _id: concurrentId, pickupCode: concurrentCode, status: 'SCHEDULED',
      closure: {}, timestamps: { ...saved.timestamps, cancelledAt: undefined }, __v: 0,
    });
    const concurrentResponses = await page.evaluate(async ({ id }) => {
      const token = localStorage.getItem('aslikaata_admin_access_token');
      return Promise.all(['Race A', 'Race B'].map(async (reason) => {
        const response = await fetch(`http://127.0.0.1:4113/api/v1/admin/pickups/${id}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ reason }) });
        return { status: response.status, body: await response.json() };
      }));
    }, { id: String(concurrentId) });
    assert.equal(concurrentResponses.filter((response) => response.status === 201).length, 1, JSON.stringify(concurrentResponses));
    assert.equal(await conn.db.collection('pickups').countDocuments({ _id: concurrentId, status: 'CANCELLED' }), 1);
    assert.equal(await conn.db.collection('pickupevents').countDocuments({ pickupId: concurrentId, toStatus: 'CANCELLED' }), 1);
    console.log(JSON.stringify({ checks: 36, status: saved.status, reason: saved.closure.reason, remarksIndependent: saved.closure.notes, actorRecorded: true, timestampRecorded: true, timelineEvent: true, refreshPersistence: true, tableStatus: 'Cancelled', cancelledKpi, cancelledCountBefore, cancelledCountAfter: countAfter, dashboardPendingBefore: operationalBefore.pending, dashboardPendingAfter: operationalAfter.pending, calendarBefore: operationalBefore.calendarHasPickup, calendarAfter: operationalAfter.calendarHasPickup, settlementUnchanged: true, stockUnchanged: true, duplicateRejected: true, unauthorizedStatus: unauthorized.status, invalidLifecycleStatus: invalidLifecycle.status, concurrentStatuses: concurrentResponses.map((response) => response.status), oneConcurrentEvent: true }));
  } finally {
    if (browser) await browser.close();
    await conn.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
