const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { migrate } = require('../scripts/migrate-dashboard-locations.cjs');
async function main() {
  const uri = process.env.DASHBOARD_TEST_URI;
  if (
    uri !==
    'mongodb://127.0.0.1:27191/aslikaata_dashboard_20261122_e2e?replicaSet=pickupE2E'
  )
    throw Error('Explicit isolated URI required.');
  const c = await mongoose.createConnection(uri).asPromise();
  try {
    const db = c.db;
    const hello = await db.admin().command({ hello: 1 });
    assert.equal(hello.setName, 'pickupE2E');
    assert.deepEqual(hello.hosts, ['127.0.0.1:27191']);
    assert.ok(
      await db
        .collection('dashboard_test_ownership')
        .findOne({ run: 'dashboard-20261122' }),
    );
    const id = (n) =>
      new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
    const a = id(501),
      b = id(502);
    const now = new Date('2026-11-22T06:00:00Z');
    async function put(name, n, doc) {
      await db
        .collection(name)
        .replaceOne(
          { _id: id(n) },
          { _id: id(n), createdAt: now, updatedAt: now, ...doc },
          { upsert: true },
        );
    }
    for (const n of [801, 802, 803, 804]) {
      await put('users', n, {
        mobile: '900000' + String(n).padStart(4, '0'),
        roles: ['CUSTOMER'],
        status: 'ACTIVE',
      });
      await put('customerprofiles', n + 10000, {
        userId: id(n),
        fullName: 'Dashboard Customer ' + n,
        email: `customer${n}.dashboard@aslikaata.test`,
      });
    }
    for (const n of [901, 902, 910, 911, 912, 913]) {
      await put('users', n + 10000, {
        mobile: '900000' + String(n).padStart(4, '0'),
        roles: ['EMPLOYEE'],
        status: 'ACTIVE',
      });
      await put('employeeprofiles', n, {
        userId: id(n + 10000),
        fullName: 'Dashboard Employee ' + n,
        employeeCode: 'DASH-EMP-' + n,
        status: 'APPROVED',
        onDuty: ![902, 912].includes(n),
        divisionId: n === 902 ? b : a,
      });
      await put('sessions', n + 20000, {
        userId: id(n + 10000),
        expiresAt: new Date(Date.now() + 8 * 3600000),
        revokedAt: null,
        refreshTokenHash: 'isolated-dashboard-fixture',
        familyId: 'dashboard-' + n,
      });
    }
    await put('employeedocuments', 2913, {
      employeeProfileId: id(913),
      isCurrent: true,
      status: 'VERIFIED',
      docType: 'DRIVING_LICENSE',
      expiresOn: new Date('2020-01-01'),
    });
    for (let i = 0; i < 30; i++) {
      const completed = i < 20;
      const status = completed
        ? 'COMPLETED'
        : i === 20
          ? 'ON_THE_WAY'
          : 'SCHEDULED';
      await put('pickups', 2000 + i, {
        divisionId: a,
        customerId: id(801),
        pickupCode: 'DASH-RICH-' + String(i).padStart(2, '0'),
        pickupSize: 'LARGE',
        status,
        scheduledDate: i === 20 ? '2026-11-22' : '2026-11-24',
        timeSlotSnapshot: {
          startTime: '09:00',
          endTime: '11:00',
          displayLabel: '9 AM - 11 AM',
        },
        addressSnapshot: {
          line1: 'Dedicated fixture address',
          city: 'Test',
          state: 'AP',
          pincode: '520001',
        },
        categories: [id(601)],
        totals: { netWeightGrams: completed ? 1000 : 0 },
        items: completed
          ? [{ categoryId: id(601), netWeightGrams: 1000, amount: 10000 }]
          : [],
        assignment:
          completed || i === 20
            ? {
                employeeProfileId: id(910),
                employeeName: 'Dashboard Employee 910',
                vehicleType: 'AUTO',
                vehicleNumber: 'LOCAL-TEST',
              }
            : null,
        timestamps: completed ? { completedAt: now } : {},
      });
      if (completed)
        await put('settlements', 3000 + i, {
          pickupId: id(2000 + i),
          type: 'CASH',
          status: 'COMPLETED',
          amount: 10000,
          settledAt: now,
          idempotencyKey: 'dashboard-rich-' + i,
        });
    }
    await put('pickups', 2050, {
      divisionId: a,
      customerId: id(802),
      pickupCode: 'DASH-PAYMENT-ISSUE',
      status: 'PAYMENT_PENDING',
      scheduledDate: '2026-11-22',
      categories: [id(601)],
      totals: { netWeightGrams: 0 },
      timestamps: {},
    });
    await put('settlements', 3050, {
      pickupId: id(2050),
      type: 'CASH',
      status: 'FAILED',
      amount: 12345,
      idempotencyKey: 'dashboard-failed-fixture',
      settledAt: now,
    });
    await put('operations_yard_stock', 1300, {
      divisionId: a,
      categoryName: 'Paper',
      productName: 'DASH-Paper-stock',
      stage: 'BALED_READY_FOR_SALE',
      yardLocation: 'A-Bay-1',
      currentTonnageKg: 200,
    });
    await put('operations_yard_stock', 1301, {
      divisionId: a,
      categoryName: 'Copper and long category description',
      productName: 'DASH-Copper-stock',
      stage: 'BALED_READY_FOR_SALE',
      yardLocation: 'A-Bay-2',
      currentTonnageKg: 70,
    });
    await put('operations_yard_stock', 1302, {
      divisionId: b,
      categoryName: 'Paper',
      productName: 'DASH-B-stock',
      stage: 'BALED_READY_FOR_SALE',
      yardLocation: 'B-Bay-1',
      currentTonnageKg: 12,
    });
    await put('operations_yard_stock', 1399, {
      divisionId: 'legacy-unresolved',
      categoryName: 'Paper',
      productName: 'DASH-Legacy-stock',
      stage: 'BALED_READY_FOR_SALE',
      yardLocation: 'Legacy-Bay',
      currentTonnageKg: 7,
    });
    const manifest = {
      database: db.databaseName,
      runId: 'remaining-dashboard-review',
      mappings: [
        {
          collection: 'operations_yard_stock',
          id: String(id(1399)),
          divisionId: String(a),
          expectedDivisionId: 'legacy-unresolved',
        },
      ],
    };
    assert.equal((await migrate(uri, manifest)).mode, 'DRY_RUN');
    assert.equal(
      (await db.collection('operations_yard_stock').findOne({ _id: id(1399) }))
        .divisionId,
      'legacy-unresolved',
    );
    assert.equal((await migrate(uri, manifest, true)).changes, 1);
    assert.equal((await migrate(uri, manifest, true)).changes, 0);
    await assert.rejects(
      migrate('mongodb+srv://forbidden.invalid/business', manifest, true),
    );
    for (const [n, location, channel, kg, cost, status, paymentStatus] of [
      [1400, a, 'YARD_WALK_IN', 300, 2000.25, 'RECEIVED_VERIFIED', 'PAID'],
      [1401, a, 'DOORSTEP_PICKUP', 4, 400, 'RECEIVED_VERIFIED', 'PAID'],
      [1402, b, 'YARD_WALK_IN', 15, 100, 'RECEIVED_VERIFIED', 'PENDING'],
      [
        1403,
        a,
        'B2B_COMMERCIAL',
        1000,
        10000,
        'PENDING_WEIGHBRIDGE_TARE',
        'PENDING',
      ],
    ])
      await put('operations_inward_vouchers', n, {
        divisionId: location,
        voucherNumber: 'DASH-IV-' + n,
        channel,
        totalNetKg: kg,
        grandTotalRupees: cost,
        status,
        paymentStatus,
      });
    for (const [n, location, kg, amount, paymentStatus] of [
      [1500, a, 60, 3500, 'PAID_FULL'],
      [1501, a, 30, 1700, 'PENDING_REMITTANCE'],
      [1502, b, 5, 250, 'PAID_FULL'],
    ])
      await put('operations_outward_dispatches', n, {
        divisionId: location,
        gatePassNumber: 'DASH-OUT-' + n,
        dispatchedWeightKg: kg,
        totalInvoiceValueRupees: amount,
        paymentStatus,
        dispatchTimestamp: '2026-11-22T08:00:00Z',
      });
    await put('operations_yard_reconciliations', 1600, {
      divisionId: a,
      vehicleReg: 'DASH-A',
      status: 'WEIGHT_SHORTAGE_FLAGGED',
      weightVarianceKg: -10,
      physicalYardScaleKg: 180,
      reportedFieldTotalKg: 190,
    });
    await put('operations_yard_reconciliations', 1601, {
      divisionId: b,
      vehicleReg: 'DASH-B',
      status: 'PERFECT_MATCH',
      weightVarianceKg: 0,
    });
    await put('holidays', 1700, {
      name: 'Dashboard A Holiday',
      date: '2026-11-23',
      scope: 'DIVISIONS',
      divisionIds: [a],
    });
    await put('holidays', 1701, {
      name: 'Dashboard B Holiday',
      date: '2026-11-25',
      scope: 'DIVISIONS',
      divisionIds: [b],
    });
    await put('holidays', 1702, {
      name: 'Dashboard Global Holiday',
      date: '2026-11-26',
      scope: 'ALL',
    });
    const api = 'http://127.0.0.1:4112/api/v1';
    async function call(url, token, method = 'GET', body) {
      const r = await fetch(api + url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: r.status, body: await r.json() };
    }
    const login = await call('/auth/admin/login', null, 'POST', {
      email: 'superadmin.e2e@aslikaata.test',
      password: 'E2ePass!234',
    });
    assert.equal(login.status, 200);
    const token = login.body.data.accessToken;
    for (const [role, suffix] of [
      ['DISPATCHER', '81'],
      ['ACCOUNTANT', '82'],
    ]) {
      const email = role.toLowerCase() + '.dashboard@aslikaata.test';
      let credential = await db
        .collection('admincredentials')
        .findOne({ email });
      if (!credential) {
        const made = await call('/admin/users', token, 'POST', {
          name: 'Isolated Dashboard ' + role,
          email,
          mobile: '90000000' + suffix,
          role,
          password: 'E2ePass!234',
        });
        assert.equal(made.status, 201, JSON.stringify(made.body));
        credential = await db.collection('admincredentials').findOne({ email });
      }
      assert.equal(
        (
          await call(
            '/admin/dashboard/staff-location/' + credential._id,
            token,
            'PATCH',
            { divisionId: String(a) },
          )
        ).status,
        200,
      );
      const staffLogin = await call('/auth/admin/login', null, 'POST', {
        email,
        password: 'E2ePass!234',
      });
      assert.equal(staffLogin.status, 200);
      const staffToken = staffLogin.body.data.accessToken;
      const places = await call('/admin/dashboard/locations', staffToken);
      assert.equal(places.body.data.canConsolidate, false);
      assert.deepEqual(
        places.body.data.items.map((p) => p._id),
        [String(a)],
      );
      assert.equal(
        (
          await call(
            '/admin/dashboard?location=all&from=2026-11-22&to=2026-11-22',
            staffToken,
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await call(
            '/admin/dashboard?location=' + b + '&from=2026-11-22&to=2026-11-22',
            staffToken,
          )
        ).status,
        403,
      );
      const scoped = await call(
        '/admin/dashboard?location=' + a + '&from=2026-11-22&to=2026-11-22',
        staffToken,
      );
      assert.equal(scoped.status, 200);
      assert.equal(
        scoped.body.data.settlements.available,
        role === 'ACCOUNTANT',
      );
      assert.equal(
        (
          await call(
            '/admin/dashboard/staff-location/' + credential._id,
            staffToken,
            'PATCH',
            { divisionId: String(b) },
          )
        ).status,
        403,
      );
      assert.equal(
        (await call('/admin/operations/yard-stock?divisionId=' + b, staffToken))
          .status,
        role === 'ACCOUNTANT' ? 400 : 403,
      );
      assert.equal(
        (
          await call(
            '/admin/dashboard/settlement-exceptions?location=' + a,
            staffToken,
          )
        ).status,
        role === 'ACCOUNTANT' ? 200 : 403,
      );
    }
    const move = await call(
      '/admin/employee-allocations/' + id(901),
      token,
      'PATCH',
      { divisionId: String(b), fullName: 'Relocated Dashboard Employee' },
    );
    assert.equal(move.status, 200, JSON.stringify(move.body));
    assert.equal(
      String(
        (await db.collection('pickups').findOne({ _id: id(701) })).divisionId,
      ),
      String(a),
    );
    const directory = await call(
      '/admin/employees/directory?divisionId=' + b,
      token,
    );
    assert.equal(directory.status, 200);
    assert.ok(
      directory.body.data.items.some(
        (p) =>
          p.id === String(id(901)) && p.assignedArea === 'Isolated Location B',
      ),
    );
    assert.ok(
      directory.body.data.items.every((p) => p.divisionId === String(b)),
    );
    const inwardPickups = await call(
      '/admin/operations/inward-pickups?divisionId=' + a,
      token,
    );
    assert.equal(inwardPickups.status, 200);
    assert.ok(
      inwardPickups.body.data.length > 0 &&
        inwardPickups.body.data.every((p) => p.divisionId === String(a)),
    );
    for (let i = 0; i < 2; i++)
      assert.equal(
        (
          await call('/admin/operations/yard-stock', token, 'POST', {
            divisionId: String(a),
            categoryName: 'Paper',
            productName: 'DASH-Paper-stock',
            stage: 'BALED_READY_FOR_SALE',
            yardLocation: 'A-Bay-1',
            currentTonnageKg: 200,
          })
        ).status,
        201,
      );
    assert.equal(
      await db
        .collection('operations_yard_stock')
        .countDocuments({ divisionId: a, productName: 'DASH-Paper-stock' }),
      1,
    );
    const { DashboardService } = await import(
      pathToFileURL(
        path.resolve(
          '.dashboard-qa/dist/modules/analytics/dashboard.controller.js',
        ),
      ).href
    );
    const service = new DashboardService(c);
    const superUser = {
      userId: login.body.data.admin.userId,
      staffRole: 'SUPER_ADMIN',
      roles: ['ADMIN'],
    };
    const [A, B, all] = await Promise.all([
      service.overview(superUser, '2026-11-22', '2026-11-22', String(a)),
      service.overview(superUser, '2026-11-22', '2026-11-22', String(b)),
      service.overview(superUser, '2026-11-22', '2026-11-22', 'all'),
    ]);
    assert.equal(A.inventory.stockKg, 277);
    assert.equal(B.inventory.stockKg, 12);
    assert.equal(all.inventory.stockKg, 289);
    assert.equal(
      A.inventory.received.reduce((n, r) => n + r.value, 0),
      304,
    );
    assert.equal(
      A.inventory.dispatched.reduce((n, r) => n + r.value, 0),
      90,
    );
    assert.equal(
      B.inventory.received.reduce((n, r) => n + r.value, 0),
      15,
    );
    assert.equal(
      B.inventory.dispatched.reduce((n, r) => n + r.value, 0),
      5,
    );
    assert.equal(A.inventory.exceptions[0].value, 1);
    assert.equal(B.inventory.exceptions.length, 0);
    assert.equal(A.supplierPurchases.total, 200025);
    assert.equal(B.supplierPurchases.total, 0);
    assert.equal(all.resale.total, 375000);
    assert.equal(A.kpis.purchasePaise, 240000);
    assert.equal(all.kpis.purchasePaise, 265000);
    assert.equal(A.employees.signedIn, 2);
    assert.equal(B.employees.signedIn, 1);
    assert.equal(all.employees.total, 6);
    assert.ok(A.productivity.some((r) => r.label === 'Location A Employee'));
    assert.equal(
      A.attention.find((r) => r.id === 'SETTLEMENT_EXCEPTIONS').count,
      1,
    );
    assert.ok(!A.attention.some((r) => r.id === 'PAYMENT_PENDING'));
    for (const key of [
      'total',
      'completed',
      'pending',
      'netGrams',
      'purchasePaise',
    ])
      assert.equal(all.kpis[key], A.kpis[key] + B.kpis[key]);
    const cal = await service.calendar(
      superUser,
      '2026-11-01',
      '2026-11-30',
      String(a),
    );
    assert.ok(cal.holidays.some((h) => h.name === 'Dashboard A Holiday'));
    assert.ok(!cal.holidays.some((h) => h.name === 'Dashboard B Holiday'));
    assert.ok(
      cal.upcomingHolidays.some((h) => h.name === 'Dashboard Global Holiday'),
    );
    assert.equal(cal.total, cal.items.length);
    assert.equal(
      (await service.inventoryRecords(superUser, String(a), 'shortages', '1'))
        .total,
      1,
    );
    assert.equal(
      (await service.settlementExceptions(superUser, String(a), '1')).items[0]
        .code,
      'DASH-PAYMENT-ISSUE',
    );
    await put('divisions', 503, {
      name: 'Dashboard Empty Location',
      isActive: true,
      code: 'DASH-EMPTY',
    });
    const empty = await service.overview(
      superUser,
      '2026-11-22',
      '2026-11-22',
      String(id(503)),
    );
    assert.match(empty.emptyMessage, /location/i);
    assert.equal(empty.inventory.emptyState, 'NO_LOCATION_RECORDS');
    const emptyDate = await service.overview(
      superUser,
      '2026-01-01',
      '2026-01-01',
      String(a),
    );
    assert.equal(emptyDate.kpis.total, 0);
    assert.equal(emptyDate.inventory.stockKg, 277);
    assert.equal(emptyDate.inventory.received.length, 0);
    assert.equal(emptyDate.inventory.emptyState, 'NO_MATCHING_PERIOD_RECORDS');
    const emptyDb = c.useDb('aslikaata_dashboard_empty_20261122_e2e');
    assert.equal(await emptyDb.db.collection('pickups').countDocuments(), 0);
    assert.equal(
      await emptyDb.db.collection('operations_yard_stock').countDocuments(),
      0,
    );
    const noRecords = await new DashboardService(emptyDb).overview(
      superUser,
      '2026-11-22',
      '2026-11-22',
      'all',
    );
    assert.equal(noRecords.emptyMessage, 'No pickup records exist yet.');
    assert.equal(noRecords.inventory.emptyState, 'NO_RECORDS');
    const temporary = [2090, 2091, 2092];
    try {
      for (const [n, status] of [
        [2090, 'REQUESTED'],
        [2091, 'SUMMARY_READY'],
        [2092, 'ASSIGNED'],
      ])
        await put('pickups', n, {
          divisionId: a,
          pickupCode: 'DASH-ATTENTION-' + n,
          customerId: id(801),
          scheduledDate: '2026-11-20',
          status,
          categories: [],
          totals: {},
          timestamps: {},
        });
      const actions = await service.overview(
        superUser,
        '2026-11-22',
        '2026-11-22',
        String(a),
      );
      assert.equal(
        actions.attention.find((x) => x.id === 'REQUESTED').count,
        1,
      );
      assert.equal(
        actions.attention.find((x) => x.id === 'SUMMARY_READY').count,
        1,
      );
      assert.equal(actions.alerts.find((x) => x.id === 'overdue').count, 1);
      const currentCalendar = await service.calendar(
        superUser,
        '2026-11-01',
        '2026-11-30',
        String(a),
      );
      assert.equal(
        currentCalendar.statuses.find((x) => x._id === 'REQUESTED').count,
        1,
      );
    } finally {
      await db
        .collection('pickups')
        .deleteMany({ _id: { $in: temporary.map(id) } });
    }
    const fixtures = {
      database: db.databaseName,
      locations: { a: String(a), b: String(b) },
      editEmployee: String(id(911)),
      aHoliday: 'Dashboard A Holiday',
      bHoliday: 'Dashboard B Holiday',
    };
    fs.writeFileSync(
      '.dashboard-qa/remaining-fixtures.log',
      JSON.stringify(fixtures, null, 2),
    );
    const result = {
      database: db.databaseName,
      checks: [
        'location stock balances',
        'inward/outward chronology',
        'unreconciled shortages',
        'non-doorstep expenditure separation',
        'paid-full resale',
        'employee session/duty/expiry/capacity states',
        'historical ownership after relocation',
        'stock retry idempotency',
        'migration dry-run/apply/rerun',
        'calendar/holiday isolation',
        'settlement exception deduplication',
        'A/B/All reconciliation',
        'staff scope authorization and finance redaction',
        'employee directory primary ownership and scoped inward pickup source',
        'empty database, empty location and empty date distinctions',
        'requested pickups, pending confirmations and overdue alerts',
      ],
      A: { kpis: A.kpis, stockKg: A.inventory.stockKg, employees: A.employees },
      B: { kpis: B.kpis, stockKg: B.inventory.stockKg, employees: B.employees },
      all: { kpis: all.kpis, stockKg: all.inventory.stockKg },
    };
    fs.writeFileSync(
      '.dashboard-qa/remaining-persistence-results.log',
      JSON.stringify(result, null, 2),
    );
    console.log(JSON.stringify(result));
  } finally {
    await c.close();
  }
}
main().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
