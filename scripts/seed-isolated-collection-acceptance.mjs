import { createRequire } from 'node:module';
import { MongoClient, ObjectId } from 'mongodb';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const { loadE2eEnv, assertE2eIsolation } = require('./e2e-safety.cjs');
loadE2eEnv();
const { database, uri } = assertE2eIsolation(process.env);
if (database !== 'aslikaata_e2e') throw new Error('Collection fixture requires the dedicated isolated E2E database.');
const id = (suffix) => new ObjectId(`00000000000000000000${suffix}`);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const now = new Date();
const client = new MongoClient(uri);
await client.connect();
try {
  const db = client.db(database);
  const serviceLocationId = id('1501');
  await db.collection('divisions').insertOne({ _id: serviceLocationId, name: 'Vijayawada', code: 'E2E_VJA',
    city: 'Vijayawada', state: 'Andhra Pradesh', country: 'India', isDefault: true, isActive: true,
    pincodes: ['520001'], createdAt: now, updatedAt: now });
  await db.collection('employeeprofiles').updateOne({ _id: id('0802') }, { $set: { divisionId: serviceLocationId } });
  const productRows = [
    { suffix: '2101', categoryId: id('0402'), name: 'Double Door Refrigerator', code: 'E2E_REFRIGERATOR', pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 120000 },
    { suffix: '2102', categoryId: id('0402'), name: 'Air Conditioner', code: 'E2E_AC', pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 160000 },
    { suffix: '2103', categoryId: id('0401'), name: 'Cardboard', code: 'E2E_CARDBOARD', pricingModel: 'FIXED_PER_KG', ratePerKg: 1200 },
    { suffix: '2104', categoryId: id('0402'), name: 'Geyser', code: 'E2E_GEYSER', pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 50000 },
  ];
  await db.collection('scrapproducts').insertMany(productRows.map((row, index) => ({
    _id: id(row.suffix), categoryId: row.categoryId, name: row.name, code: row.code,
    pricingModel: row.pricingModel, isActive: true, archivedAt: null, displayOrder: index + 1,
  })));
  await db.collection('scraprates').insertMany(productRows.map((row, index) => ({
    _id: id(`22${String(index + 1).padStart(2, '0')}`), productId: id(row.suffix), categoryIdSnapshot: row.categoryId,
    pricingModel: row.pricingModel, measurementUnit: row.pricingModel === 'FIXED_PER_KG' ? 'KG' : 'PIECE',
    ratePerKg: row.ratePerKg ?? null, ratePerPiece: row.ratePerPiece ?? null,
    effectiveFrom: new Date(now.getTime() - 86400_000), effectiveTo: null, isActive: true,
    createdById: id('0001'), publishingSource: 'ADMIN', actorRoleSnapshot: 'ADMIN',
  })));
  const photoBytes = await sharp({ create: { width: 800, height: 600, channels: 3,
    background: { r: 100, g: 150, b: 100 } } }).jpeg().toBuffer();
  const pickupId = id('0701');
  const fridgeLine = 'e2e-fridge-line';
  const acLine = 'e2e-ac-line';
  const evidenceRows = [
    { evidenceId: 'd38616d1-628b-4ad4-9850-b4c7d342e001', lineItemId: fridgeLine, productId: id('2101'), suffix: 'fridge' },
    { evidenceId: 'd38616d1-628b-4ad4-9850-b4c7d342e002', lineItemId: acLine, productId: id('2102'), suffix: 'ac' },
  ];
  await db.collection('scrap_photo_evidence').insertMany(evidenceRows.map((row) => ({
    evidenceId: row.evidenceId, pickupId, lineItemId: row.lineItemId, productId: row.productId,
    employeeId: id('0801'), mediaSource: 'EMPLOYEE_CAMERA', idempotencyKey: `e2e-${row.suffix}`,
    status: 'FINALIZED', cloudinaryAssetId: `aslikaata/purchase-evidence/${pickupId}/${row.lineItemId}/${row.evidenceId}`,
    cloudinaryProviderAssetId: `isolated-${row.evidenceId}`, cloudinaryVersion: 1, cloudinaryFormat: 'jpg',
    cloudinaryBytes: photoBytes.length, cloudinaryWidth: 800, cloudinaryHeight: 600,
    cloudinaryResourceType: 'image', cloudinaryDeliveryType: 'authenticated',
    createdAtServer: new Date(now.getTime() - 60_000), uploadedAtServer: new Date(now.getTime() - 50_000),
    verifiedAtServer: new Date(now.getTime() - 40_000), finalizedAtServer: new Date(now.getTime() - 30_000),
    lifecycleHistory: [], cleanupStatus: 'NOT_REQUIRED', uploadAuthorizationAttempts: 1, verificationAttempts: 1,
  })));
  const items = [
    { lineItemId: fridgeLine, productId: id('2101'), productName: 'Double Door Refrigerator', categoryId: id('0402'),
      pricingModel: 'FIXED_PER_PIECE', unit: 'PIECE', grossWeightGrams: 0, wastageGrams: 0, netWeightGrams: 0,
      pieceCount: 1, appliedUnitRatePaise: 120000, rateId: id('2201'), ratePerKgSnapshot: 0, amount: 120000,
      purchaseEvidence: [{ evidenceId: evidenceRows[0].evidenceId, uploadedBy: id('0801'), uploadedAt: now, verifiedAt: now, verificationStatus: 'FINALIZED' }] },
    { lineItemId: acLine, productId: id('2102'), productName: 'Air Conditioner', categoryId: id('0402'),
      pricingModel: 'FIXED_PER_PIECE', unit: 'PIECE', grossWeightGrams: 0, wastageGrams: 0, netWeightGrams: 0,
      pieceCount: 1, appliedUnitRatePaise: 160000, rateId: id('2202'), ratePerKgSnapshot: 0, amount: 160000,
      purchaseEvidence: [{ evidenceId: evidenceRows[1].evidenceId, uploadedBy: id('0801'), uploadedAt: now, verifiedAt: now, verificationStatus: 'FINALIZED' }] },
  ];
  await db.collection('pickups').updateOne({ _id: pickupId }, { $set: {
    pickupCode: 'E2E-COLLECTION-EDIT', scheduledDate: today, status: 'SUMMARY_READY', unassigned: false, needsAdminReview: false,
    divisionId: serviceLocationId,
    requestedProducts: [id('2101'), id('2102')],
    assignment: { employeeProfileId: id('0802'), employeeCode: 'E2E-EMP-01', employeeName: 'E2E Picker',
      vehicleType: 'AUTO', vehicleNumber: 'E2E-VEH-01', assignedAt: now, assignedBy: id('0001'), method: 'ADMIN' },
    purchaseDraftLines: [
      { lineItemId: fridgeLine, productId: id('2101'), createdByEmployeeUserId: String(id('0801')),
        idempotencyKey: 'e2e-fridge-line', customerRequested: true, createdAt: now, removedAt: null },
      { lineItemId: acLine, productId: id('2102'), createdByEmployeeUserId: String(id('0801')),
        idempotencyKey: 'e2e-ac-line', customerRequested: true, createdAt: now, removedAt: null },
    ],
    items, totals: { grossWeightGrams: 0, wastageGrams: 0, netWeightGrams: 0, totalPieceCount: 2, totalAmount: 280000 },
    confirmation: { summaryHash: 'e2e-initial-review', confirmedBy: null, confirmedAt: null, method: 'IN_APP' },
    summaryVersion: 1, collectionSession: { startedAt: new Date(now.getTime() - 7 * 86400_000),
      expiresAt: new Date(now.getTime() - 6 * 86400_000), revisionVersion: 1 },
    timestamps: { requestedAt: now, scheduledAt: now, assignedAt: now, weighingStartedAt: now, measuredAt: now },
  } });
  console.log(`Seeded isolated collection acceptance pickup ${pickupId} with refrigerator, AC, Cardboard and Geyser catalog products.`);
} finally {
  await client.close();
}
