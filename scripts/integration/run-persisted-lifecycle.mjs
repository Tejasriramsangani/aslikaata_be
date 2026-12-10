import fs from 'node:fs';
import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient, ObjectId } from 'mongodb';
import jwt from 'jsonwebtoken';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(port, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/catalog/scrap-types`);
      if (res.ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Isolated backend on port ${port} did not become ready within ${timeoutMs}ms`);
}

async function main() {
  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1, name: 'rs0' } });
  const dbName = 'pickup_local_e2e';
  const rawUri = repl.getUri(dbName);
  const parsedUri = new URL(rawUri);
  const mongoPort = Number(parsedUri.port);
  const uri = `mongodb://127.0.0.1:${mongoPort}/${dbName}?replicaSet=rs0`;
  const port = await getFreePort();
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aslikaata-lifecycle-'));
  const jwtSecret = 'isolated-test-jwt-secret-key-min-32-chars';

  const backend = spawn('node', ['dist/main.js'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      MONGODB_URI: uri,
      JWT_ACCESS_SECRET: jwtSecret,
      JWT_REFRESH_SECRET: jwtSecret + '-refresh',
      SMS_PROVIDER: 'mock',
      ISOLATED_TEST_MEDIA_ADAPTER: 'true',
      ENABLE_DEFAULT_CATALOG_SEEDING: 'false',
      REDIS_URL: '',
    },
  });

  try {
    await waitForHealth(port);
    const client = new MongoClient(uri);
    await client.connect();
    const db = client.db(dbName);

    const divisionId = new ObjectId();
    const foreignDivisionId = new ObjectId();
    const adminId = new ObjectId();
    const customerId = new ObjectId();
    const empUserId = new ObjectId();
    const empProfileId = new ObjectId();
    const otherEmpUserId = new ObjectId();
    const otherEmpProfileId = new ObjectId();
    const categoryId = new ObjectId();
    const productId = new ObjectId();
    const rateId = new ObjectId();
    const pieceProductId = new ObjectId();
    const pieceRateId = new ObjectId();
    const pieceScrapTypeId = new ObjectId();
    const mixedScrapTypeId = new ObjectId();
    const slotId = new ObjectId();
    const pickupId = new ObjectId();
    const addressId = new ObjectId();
    const weightRangeId = new ObjectId();
    const historicalDonationId = new ObjectId();
    const donationRecipientId = new ObjectId();
    const pickupCode = 'AK-TEST-LIFE-01';

    await db.collection('divisions').insertOne({
      _id: divisionId,
      name: 'Vijayawada',
      code: 'DIV-VJA-TEST',
      city: 'Vijayawada',
      state: 'Andhra Pradesh',
      isActive: true,
      pincodes: ['520001'],
    });
    await db.collection('divisions').insertOne({
      _id: foreignDivisionId,
      name: 'Other Service Location',
      code: 'DIV-OTHER-TEST',
      city: 'Other City',
      state: 'Andhra Pradesh',
      isActive: true,
    });

    await db.collection('financial_accounts').insertMany(
      ['PICKUP_ACQUISITION_EXPENSE', 'PICKUP_PAYABLES', 'CASH', 'UPI_CLEARING'].map((code) => ({
        _id: new ObjectId(),
        divisionId: null,
        code,
        name: code,
        type: code === 'PICKUP_ACQUISITION_EXPENSE' ? 'EXPENSE' : code === 'PICKUP_PAYABLES' ? 'LIABILITY' : 'ASSET',
        active: true,
      })),
    );

    const mkToken = async (userId, roles, staffRole) => {
      const sessionId = new ObjectId();
      await db.collection('sessions').insertOne({
        _id: sessionId,
        userId,
        role: roles[0],
        isActive: true,
        revokedAt: null,
        lastActivityAt: new Date(),
        idleExpiresAt: new Date(Date.now() + 3600_000),
        absoluteExpiresAt: new Date(Date.now() + 3600_000),
        expiresAt: new Date(Date.now() + 3600_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      return jwt.sign(
        { sub: String(userId), userId: String(userId), sessionId: String(sessionId), roles, ...(staffRole ? { staffRole } : {}) },
        jwtSecret,
        { expiresIn: '1h' },
      );
    };

    await db.collection('users').insertMany([
      { _id: adminId, mobile: '9000010000', fullName: 'Test Admin', roles: ['ADMIN'], status: 'ACTIVE' },
      { _id: customerId, mobile: '9000010001', fullName: 'Isolated Pickup Customer', roles: ['CUSTOMER'], status: 'ACTIVE' },
      { _id: empUserId, mobile: '9000010002', fullName: 'Test Employee', roles: ['EMPLOYEE'], status: 'ACTIVE' },
      { _id: otherEmpUserId, mobile: '9000010003', fullName: 'Other Employee', roles: ['EMPLOYEE'], status: 'ACTIVE' },
    ]);

    await db.collection('admincredentials').insertOne({
      _id: new ObjectId(),
      userId: adminId,
      email: 'admin@test.local',
      passwordHash: 'test-hash',
      role: 'DISPATCHER',
      status: 'ACTIVE',
      divisionId,
      divisionIds: [divisionId],
    });

    await db.collection('employeeprofiles').insertMany([
      { _id: empProfileId, userId: empUserId, employeeCode: 'EMP-TEST-1', fullName: 'Test Employee', divisionId, status: 'APPROVED', onDuty: true },
      { _id: otherEmpProfileId, userId: otherEmpUserId, employeeCode: 'EMP-TEST-2', fullName: 'Other Employee', divisionId, status: 'APPROVED', onDuty: true },
    ]);

    await db.collection('vehicles').insertOne({
      _id: new ObjectId(),
      name: 'Test Auto',
      registrationNumber: 'TEST-E2E-01',
      vehicleType: 'AUTO',
      capacityKg: 500,
      divisionId,
      status: 'ACTIVE',
    });

    await db.collection('scrapcategories').insertOne({
      _id: categoryId,
      name: 'Metals',
      slug: 'metals',
      isActive: true,
      archivedAt: null,
    });

    await db.collection('scrapproducts').insertOne({
      _id: productId,
      categoryId,
      name: 'Copper Wire',
      code: `test-copper-${productId.toString().slice(-8)}`,
      pricingModel: 'FIXED_PER_KG',
      unit: 'KG',
      isActive: true,
      archivedAt: null,
    });

    await db.collection('scraprates').insertOne({
      _id: rateId,
      productId,
      ratePerKg: 2500,
      effectiveFrom: new Date(Date.now() - 86400_000),
      effectiveTo: null,
      isActive: true,
    });
    await db.collection('scrapproducts').insertOne({
      _id: pieceProductId,
      categoryId,
      name: 'Test Piece Product',
      code: `test-piece-product-${pieceProductId.toString().slice(-8)}`,
      pricingModel: 'FIXED_PER_PIECE',
      unit: 'PIECE',
      isActive: true,
      archivedAt: null,
    });
    await db.collection('scraprates').insertOne({
      _id: pieceRateId,
      productId: pieceProductId,
      pricingModel: 'FIXED_PER_PIECE',
      measurementUnit: 'PIECE',
      ratePerPiece: 1750,
      effectiveFrom: new Date(Date.now() - 86400_000),
      effectiveTo: null,
      isActive: true,
    });
    await db.collection('scraptypes').insertOne({
      _id: pieceScrapTypeId,
      code: `test-piece-${pieceProductId.toString().slice(-8)}`,
      name: 'Isolated Test Piece Product',
      mappingMode: 'PRODUCTS',
      mappedCategoryIds: [],
      mappedProductIds: [String(pieceProductId)],
      displayOrder: 999,
      isActive: true,
      archivedAt: null,
    });
    await db.collection('scraptypes').insertOne({
      _id: mixedScrapTypeId,
      code: `test-mixed-${pieceProductId.toString().slice(-8)}`,
      name: 'Isolated Test Mixed Collection',
      mappingMode: 'PRODUCTS',
      mappedCategoryIds: [],
      mappedProductIds: [String(productId), String(pieceProductId)],
      displayOrder: 1000,
      isActive: true,
      archivedAt: null,
    });

    await db.collection('timeslots').insertOne({
      _id: slotId,
      startTime: '10:00',
      endTime: '12:00',
      displayLabel: '10:00 AM - 12:00 PM',
      maxPickups: 10,
      isActive: true,
    });

    await db.collection('addresses').insertOne({
      _id: addressId, userId: customerId, label: 'HOME', line1: '101 Isolated Test Lane',
      city: 'Vijayawada', state: 'Andhra Pradesh', pincode: '520001',
      location: { type: 'Point', coordinates: [80.648, 16.506] }, isDefault: true,
    });
    await db.collection('weightranges').insertOne({
      _id: weightRangeId, name: 'TEST_SMALL', displayLabel: '1–10 kg',
      minGrams: 1000, maxGrams: 10000, revision: 1, isActive: true, isArchived: false,
    });
    await db.collection('donationrecipients').insertOne({
      _id: donationRecipientId, name: 'Historical Test Recipient', displayOrder: 1, isActive: true,
    });

    await db.collection('pickups').insertOne({
      _id: pickupId,
      pickupCode,
      customerId,
      divisionId,
      status: 'SCHEDULED',
      pickupSize: 'SMALL',
      scheduledDate: '2026-12-20',
      timeSlotId: slotId,
      timeSlotSnapshot: { displayLabel: '10:00 AM - 12:00 PM', startTime: '10:00', endTime: '12:00' },
      addressSnapshot: { line1: 'Test St', city: 'Vijayawada', state: 'Andhra Pradesh', pincode: '520001' },
      categories: [categoryId],
      selectedScrapTypes: [`test-mixed-${pieceProductId.toString().slice(-8)}`],
      selectedScrapTypeSnapshots: [{ id: String(mixedScrapTypeId), code: `test-mixed-${pieceProductId.toString().slice(-8)}`, name: 'Isolated Test Mixed Collection', mappedProductIds: [String(productId), String(pieceProductId)] }],
      requestedProducts: [String(productId), String(pieceProductId)],
      estimatedWeightRangeId: new ObjectId(),
      estimatedWeightSnapshot: { name: '10-20 kg', displayLabel: '10-20 kg', minGrams: 10000, maxGrams: 20000 },
      settlementPreference: 'CASH',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await db.collection('pickups').insertOne({
      _id: historicalDonationId, pickupCode: 'AK-TEST-LEGACY-DONATE', customerId, divisionId,
      status: 'SCHEDULED', pickupSize: 'SMALL', scheduledDate: new Date(Date.now() + 3 * 86400_000 + 5.5 * 3600_000).toISOString().slice(0, 10),
      timeSlotId: slotId, timeSlotSnapshot: { displayLabel: '10:00 AM - 12:00 PM', startTime: '10:00', endTime: '12:00' },
      addressSnapshot: { line1: '101 Isolated Test Lane', city: 'Vijayawada', state: 'Andhra Pradesh', pincode: '520001' },
      categories: [categoryId], estimatedWeightRangeId: weightRangeId,
      estimatedWeightSnapshot: { name: 'TEST_SMALL', displayLabel: '1–10 kg', minGrams: 1000, maxGrams: 10000 },
      settlementPreference: 'DONATE', donationRecipientId, createdAt: new Date(), updatedAt: new Date(),
    });

    const tokens = {
      admin: await mkToken(adminId, ['ADMIN'], 'ADMIN'),
      dispatcher: await mkToken(adminId, ['ADMIN'], 'DISPATCHER'),
      customer: await mkToken(customerId, ['CUSTOMER']),
      employeeUser: await mkToken(empUserId, ['EMPLOYEE']),
      otherEmployeeUser: await mkToken(otherEmpUserId, ['EMPLOYEE']),
    };

    await client.close();

    const otherCustomerId = new ObjectId();
    fs.writeFileSync(
      path.join(runtimeDir, 'integration-manifest.json'),
      JSON.stringify({
        runId: crypto.randomBytes(16).toString('hex'),
        nonce: crypto.randomBytes(32).toString('hex'),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        uri,
        database: dbName,
        replicaSet: 'rs0',
        mongoPort,
        apiPort: port,
        dbPath: runtimeDir,
        identities: {
          customer: String(customerId),
          admin: String(adminId),
          employeeUser: String(empUserId),
          employee: String(empProfileId),
          otherCustomer: String(otherCustomerId),
          otherEmployeeUser: String(otherEmpUserId),
        },
      }, null, 2),
    );
    fs.writeFileSync(
      path.join(runtimeDir, 'auth.json'),
      JSON.stringify({
        tokens,
        ids: {
          employee: String(empProfileId),
          employeeUser: String(empUserId),
          division: String(divisionId),
          foreignDivision: String(foreignDivisionId),
          product: String(productId),
          pieceProduct: String(pieceProductId),
          pieceScrapType: String(pieceScrapTypeId),
          mixedScrapType: String(mixedScrapTypeId),
          address: String(addressId),
          weightRange: String(weightRangeId),
          slot: String(slotId),
          category: String(categoryId),
          historicalDonation: String(historicalDonationId),
          vehicleType: 'AUTO',
          vehicleNumber: 'TEST-E2E-01',
        },
        items: [
          { id: String(productId), pricingModel: 'FIXED_PER_KG', unit: 'KG', grossWeightGrams: 10000, wastageGrams: 500 },
          { id: String(pieceProductId), pricingModel: 'FIXED_PER_PIECE', unit: 'PCS', pieceCount: 3 },
        ],
      }, null, 2),
    );
    fs.writeFileSync(
      path.join(runtimeDir, 'pickup.json'),
      JSON.stringify({ id: String(pickupId), code: pickupCode, scenario: 'mixed' }, null, 2),
    );

    const exitCode = await new Promise((resolve) => {
      const vitest = spawn(
        'npx',
        ['vitest', 'run', ...(process.argv.slice(2).length ? process.argv.slice(2) : ['test/integration/pickup-atomic-completion.spec.ts'])],
        {
          stdio: 'inherit',
          shell: true,
          env: {
            ...process.env,
            NODE_ENV: 'test',
            MONGODB_URI: uri,
            SMS_PROVIDER: 'mock',
            INTEGRATION_LIFECYCLE_TESTS: 'explicit-local-run',
            RUN_PERSISTED_LIFECYCLE: 'explicit-local-run',
            INTEGRATION_RUNTIME: runtimeDir,
          },
        },
      );
      vitest.on('exit', resolve);
    });

    process.exitCode = exitCode || 0;
  } finally {
    backend.kill('SIGTERM');
    if (!path.resolve(runtimeDir).startsWith(path.resolve(os.tmpdir()) + path.sep)) throw new Error('Refusing to remove an integration runtime outside the temporary directory');
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    await repl.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
