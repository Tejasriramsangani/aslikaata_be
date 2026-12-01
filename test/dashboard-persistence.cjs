// Opt-in persisted integration test. No business .env loading and no external requests.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
async function main() {
  const uri = process.env.DASHBOARD_TEST_URI;
  if (
    uri !==
    'mongodb://127.0.0.1:27191/aslikaata_dashboard_20261122_e2e?replicaSet=pickupE2E'
  )
    throw Error('Explicit isolated dashboard URI required');
  const c = await mongoose
    .createConnection(uri, { serverSelectionTimeoutMS: 5000 })
    .asPromise();
  try {
    const db = c.db;
    const hello = await db.admin().command({ hello: 1 });
    assert.equal(db.databaseName, 'aslikaata_dashboard_20261122_e2e');
    assert.equal(hello.setName, 'pickupE2E');
    assert.deepEqual(hello.hosts, ['127.0.0.1:27191']);
    const opts = await db.admin().command({ getCmdLineOpts: 1 });
    assert.equal(opts.parsed.net.bindIp, '127.0.0.1');
    const existing = await db
      .collection('dashboard_test_ownership')
      .findOne({ run: 'dashboard-20261122' });
    if (!existing) {
      if (await db.collection('pickups').countDocuments())
        throw Error('Refusing to adopt existing pickup data');
      await db
        .collection('dashboard_test_ownership')
        .insertOne({ run: 'dashboard-20261122' });
    }
    const id = (n) =>
      new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
    const now = new Date('2026-11-22T06:00:00Z');
    const earlier = new Date('2026-11-20T06:00:00Z');
    for (const [n, name] of [
      [501, 'Isolated Location A'],
      [502, 'Isolated Location B'],
    ])
      await db
        .collection('divisions')
        .updateOne(
          { _id: id(n) },
          { $set: { name, code: 'DASH-' + n, isActive: true } },
          { upsert: true },
        );
    await db
      .collection('scrapcategories')
      .updateOne(
        { _id: id(601) },
        { $set: { name: 'Paper', code: 'DASH-PAPER', isActive: true } },
        { upsert: true },
      );
    await db
      .collection('scrapcategories')
      .updateOne(
        { _id: id(602) },
        {
          $set: {
            name: 'Copper and long category description',
            code: 'DASH-COPPER',
            isActive: true,
          },
        },
        { upsert: true },
      );
    const rows = [
      {
        _id: id(701),
        divisionId: id(501),
        customerId: id(801),
        pickupCode: 'DASH-A-DONE',
        status: 'COMPLETED',
        createdAt: earlier,
        timestamps: { completedAt: now },
        totals: { netWeightGrams: 4000 },
        items: [
          { categoryId: id(601), netWeightGrams: 1000, amount: 10000 },
          { categoryId: id(602), netWeightGrams: 3000, amount: 30000 },
        ],
        assignment: {
          employeeProfileId: id(901),
          employeeName: 'Location A Employee',
        },
        categories: [id(601), id(602)],
      },
      {
        _id: id(702),
        divisionId: id(501),
        customerId: id(801),
        pickupCode: 'DASH-A-OPEN',
        status: 'SCHEDULED',
        createdAt: now,
        scheduledDate: '2026-11-21',
        categories: [id(601), id(601)],
      },
      {
        _id: id(703),
        divisionId: id(501),
        customerId: id(802),
        pickupCode: 'DASH-A-FAILED',
        status: 'FAILED',
        createdAt: now,
        categories: [],
      },
      {
        _id: id(704),
        divisionId: id(502),
        customerId: id(803),
        pickupCode: 'DASH-B-DONE',
        status: 'COMPLETED',
        createdAt: now,
        timestamps: { completedAt: now },
        totals: { netWeightGrams: 2000 },
        items: [{ categoryId: id(601), netWeightGrams: 2000, amount: 25000 }],
        assignment: {
          employeeProfileId: id(902),
          employeeName: 'Location B Employee',
        },
        categories: [id(601)],
      },
      {
        _id: id(705),
        divisionId: id(502),
        customerId: id(804),
        pickupCode: 'DASH-B-OPEN',
        status: 'SCHEDULED',
        createdAt: now,
        scheduledDate: '2026-11-24',
        categories: [id(602)],
      },
    ];
    for (const row of rows)
      await db
        .collection('pickups')
        .replaceOne({ _id: row._id }, row, { upsert: true });
    for (const [n, pickup, type, amount] of [
      [1001, 701, 'CASH', 40000],
      [1002, 704, 'UPI', 25000],
      [1003, 703, 'DONATE', 99999],
    ])
      await db
        .collection('settlements')
        .replaceOne(
          { _id: id(n) },
          {
            pickupId: id(pickup),
            status: 'COMPLETED',
            type,
            amount,
            settledAt: now,
            idempotencyKey: 'dashboard-' + n,
          },
          { upsert: true },
        );
    for (const [n, pickup, time] of [
      [1101, 701, '06:00'],
      [1102, 704, '07:00'],
    ])
      await db
        .collection('pickupevents')
        .replaceOne(
          { _id: id(n) },
          {
            pickupId: id(pickup),
            eventType: 'STATUS_COMPLETED',
            occurredAt: new Date('2026-11-22T' + time + ':00Z'),
          },
          { upsert: true },
        );
    const { DashboardService } = await import(
      pathToFileURL(
        path.resolve(
          '.dashboard-qa/dist/modules/analytics/dashboard.controller.js',
        ),
      ).href
    );
    const s = new DashboardService(c);
    const user = {
      userId: String(id(1)),
      roles: ['ADMIN'],
      staffRole: 'SUPER_ADMIN',
    };
    const a = await s.overview(
      user,
      '2026-11-22',
      '2026-11-22',
      String(id(501)),
    );
    const b = await s.overview(
      user,
      '2026-11-22',
      '2026-11-22',
      String(id(502)),
    );
    const all = await s.overview(user, '2026-11-22', '2026-11-22', 'all');
    assert.deepEqual(a.kpis, {
      total: 2,
      completed: 1,
      pending: 1,
      netGrams: 4000,
      purchasePaise: 40000,
    });
    assert.deepEqual(b.kpis, {
      total: 2,
      completed: 1,
      pending: 1,
      netGrams: 2000,
      purchasePaise: 25000,
    });
    for (const k of Object.keys(a.kpis))
      assert.equal(all.kpis[k], a.kpis[k] + b.kpis[k], k);
    assert.equal(
      a.requests[0].value,
      1,
      'duplicate selected category cannot duplicate request',
    );
    assert.equal(
      a.weights.reduce((n, r) => n + r.value, 0),
      4000,
    );
    assert.equal(
      a.categoryValues.reduce((n, r) => n + r.value, 0),
      40000,
    );
    assert.equal(a.events.length, 1);
    assert.equal(b.events.length, 1);
    assert.equal(all.events[0].code, 'DASH-B-DONE');
    assert.equal(a.productivity[0].label, 'Location A Employee');
    assert.equal(
      all.customerMix.find((r) => r.label === 'First-time requesters')?.value,
      3,
    );
    assert.equal(
      all.customerMix.find((r) => r.label === 'Returning requesters')?.value,
      1,
    );
    assert.equal(
      a.customerMix.find((r) => r.label === 'Returning requesters')?.value,
      1,
    );
    const records = await s.records(user, String(id(501)), 'SCHEDULED', '1');
    assert.equal(records.total, 1);
    assert.equal(records.items[0].pickupCode, 'DASH-A-OPEN');
    assert.equal(
      (await s.records(user, String(id(502)), 'OVERDUE', '1')).total,
      0,
    );
    const empty = await s.overview(
      user,
      '2026-01-01',
      '2026-01-01',
      String(id(501)),
    );
    assert.equal(empty.kpis.total, 0);
    assert.equal(empty.kpis.purchasePaise, 0);
    await assert.rejects(
      s.overview(
        { ...user, staffRole: 'DISPATCHER' },
        '2026-11-22',
        '2026-11-22',
        'all',
      ),
    );
    await assert.rejects(
      s.overview(
        { ...user, staffRole: 'DISPATCHER' },
        '2026-11-22',
        '2026-11-22',
        String(id(502)),
      ),
    );
    const result = {
      database: db.databaseName,
      persisted: true,
      checks: [
        'IST boundaries',
        'A/B/All reconciliation',
        'category deduplication',
        'mixed-item weights',
        'item amounts',
        'settlement donation exclusion',
        'event order',
        'employee productivity isolation',
        'scoped action records',
        'empty period',
        'forged scope rejection',
      ],
      locations: { a: a.kpis, b: b.kpis, all: all.kpis },
    };
    fs.writeFileSync(
      '.dashboard-qa/persistence-results.log',
      JSON.stringify(result, null, 2),
    );
    console.log(JSON.stringify(result));
  } finally {
    await c.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
