#!/usr/bin/env node
/*
 * Consolidate the already-approved staging coverage under the existing
 * Vijayawada canonical location. Dry-run is the default; --apply is bounded
 * to location/profile/vehicle metadata and staging test-vehicle inserts.
 */
const { randomUUID } = require('node:crypto');
const dotenv = require('dotenv');
const { MongoClient, ObjectId } = require('mongodb');

dotenv.config();

const EXPECTED_DB = 'aslikaata_staging';
const EXPECTED_REPLICA_SET = 'atlas-1w100o-shard-0';
const EXPECTED_CODES = ['VJA_C', 'VJA_E', 'GNT_01'];
const EXPECTED_PINCODES = ['520001', '520002', '520007', '520008', '520010', '520011'];
const MIGRATION_ID = 'ASLIKAATA-VIJAYAWADA-CONSOLIDATION-2026-11-24';
const VEHICLES = [
  ['001', 'Piaggio Ape Cargo', 'PIAGGIO_APE_CARGO', 500, 8],
  ['002', 'Piaggio Ape Cargo', 'PIAGGIO_APE_CARGO', 500, 8],
  ['003', 'Tata Ace', 'TATA_ACE', 750, 12],
  ['004', 'Mahindra Jeeto', 'MAHINDRA_JEETO', 600, 10],
  ['005', 'Cargo Auto', 'CARGO_AUTO', 400, 6],
].map(([suffix, name, vehicleType, capacityKg, maxStops]) => ({
  registrationNumber: `TEST-AK-VEH-${suffix}`,
  name: `STAGING TEST — ${name} ${suffix}`,
  vehicleType,
  capacityKg,
  maxStops,
  status: 'ACTIVE',
  ownership: 'STAGING_TEST',
}));

const sameStrings = (left, right) => [...new Set(left || [])].sort().join('|') === [...new Set(right)].sort().join('|');
const objectId = (value) => value == null ? null : String(value);

async function plan(db) {
  const divisions = await db.collection('divisions').find({}).toArray();
  if (divisions.length !== 3 || !sameStrings(divisions.map((row) => row.code), EXPECTED_CODES)) {
    throw new Error('Service Location set changed from the reviewed three-location snapshot; stop for review.');
  }
  const canonical = divisions.find((row) => row.code === 'VJA_C');
  const east = divisions.find((row) => row.code === 'VJA_E');
  const guntur = divisions.find((row) => row.code === 'GNT_01');
  if (!canonical || !east || !guntur) throw new Error('Expected canonical, East, or Guntur record is missing.');
  if (!sameStrings([...(canonical.pincodes || []), ...(east.pincodes || [])], EXPECTED_PINCODES)) {
    throw new Error('Central/East pincode set changed from the reviewed snapshot; stop to avoid dropping or expanding coverage.');
  }
  if (guntur.isActive === true) throw new Error('Guntur is active; this differs from the reviewed snapshot.');

  const profiles = await db.collection('employeeprofiles').find({}).toArray();
  const vehicles = await db.collection('vehicles').find({}).toArray();
  const testVehicleCodes = new Set(VEHICLES.map((vehicle) => vehicle.registrationNumber));
  const existingTests = await db.collection('vehicles').find({ registrationNumber: { $in: [...testVehicleCodes] } }).toArray();
  const testByRegistration = new Map(existingTests.map((row) => [row.registrationNumber, row]));
  for (const proposed of VEHICLES) {
    const existing = testByRegistration.get(proposed.registrationNumber);
    if (existing && (existing.name !== proposed.name || existing.vehicleType !== proposed.vehicleType ||
      existing.capacityKg !== proposed.capacityKg || existing.maxStops !== proposed.maxStops ||
      String(existing.divisionId || '') !== String(canonical._id) || existing.status !== 'ACTIVE')) {
      throw new Error(`Synthetic vehicle identifier ${proposed.registrationNumber} already exists with conflicting values.`);
    }
  }
  const activeOther = divisions.filter((row) => row.isActive === true && !['VJA_C', 'VJA_E'].includes(row.code));
  if (activeOther.length) throw new Error('An unexpected active Service Location exists.');

  return {
    canonical,
    east,
    guntur,
    profiles,
    vehicles,
    existingTests,
    locationChanges: [
      { code: 'VJA_C', action: 'keep same ID; set Vijayawada, Andhra Pradesh; merge reviewed six pincodes; active/default' },
      { code: 'VJA_E', action: 'deactivate; retain ID and all historical references' },
      { code: 'GNT_01', action: 'remain inactive; retain ID and all historical references' },
    ],
    profileChanges: profiles.filter((row) => objectId(row.divisionId) !== objectId(canonical._id)).length,
    existingVehicleChanges: vehicles.filter((row) => objectId(row.divisionId) !== objectId(canonical._id) || row.assignedDivision !== 'Vijayawada').length,
    syntheticVehicleCreates: VEHICLES.filter((row) => !testByRegistration.has(row.registrationNumber)).length,
    eligibleEmployeeSnapshot: profiles.filter((row) => row.status === 'APPROVED' && row.onDuty === true).length,
  };
}

async function apply(db, session, proposal) {
  const now = new Date();
  const auditRows = [];
  const migrationId = `${MIGRATION_ID}-${randomUUID()}`;
  const divisions = db.collection('divisions');
  const profiles = db.collection('employeeprofiles');
  const vehicles = db.collection('vehicles');

  const canonicalUpdate = await divisions.updateOne(
    { _id: proposal.canonical._id, code: 'VJA_C' },
    { $set: { name: 'Vijayawada', city: 'Vijayawada', state: 'Andhra Pradesh', country: 'India', isDefault: true, isActive: true, pincodes: EXPECTED_PINCODES } },
    { session },
  );
  if (canonicalUpdate.matchedCount !== 1) throw new Error('Canonical Service Location changed concurrently.');
  const canonicalChanged = proposal.canonical.name !== 'Vijayawada' || proposal.canonical.city !== 'Vijayawada' ||
    proposal.canonical.state !== 'Andhra Pradesh' || proposal.canonical.country !== 'India' ||
    proposal.canonical.isActive !== true || proposal.canonical.isDefault !== true ||
    !sameStrings(proposal.canonical.pincodes, EXPECTED_PINCODES);
  if (canonicalChanged) auditRows.push({ action: 'SERVICE_LOCATION_CONSOLIDATED', resource: 'divisions', resourceId: String(proposal.canonical._id), metadata: { migrationId, code: 'VJA_C', before: { name: proposal.canonical.name, city: proposal.canonical.city || null, state: proposal.canonical.state || null, isActive: proposal.canonical.isActive, isDefault: proposal.canonical.isDefault || false, pincodes: proposal.canonical.pincodes || [] }, after: { name: 'Vijayawada', city: 'Vijayawada', state: 'Andhra Pradesh', isActive: true, isDefault: true, pincodes: EXPECTED_PINCODES } } });

  for (const location of [proposal.east, proposal.guntur]) {
    const active = location.code === 'VJA_E' ? false : location.isActive === true;
    const updated = await divisions.updateOne({ _id: location._id, code: location.code }, { $set: { isActive: active, isDefault: false } }, { session });
    if (updated.matchedCount !== 1) throw new Error(`Service Location ${location.code} changed concurrently.`);
    if (location.isActive !== active || location.isDefault === true) auditRows.push({ action: 'SERVICE_LOCATION_DEACTIVATED', resource: 'divisions', resourceId: String(location._id), metadata: { migrationId, code: location.code, before: { isActive: location.isActive, isDefault: location.isDefault || false }, after: { isActive: active, isDefault: false } } });
  }

  for (const profile of proposal.profiles.filter((row) => objectId(row.divisionId) !== objectId(proposal.canonical._id))) {
    const updated = await profiles.updateOne({ _id: profile._id, divisionId: profile.divisionId ?? null }, { $set: { divisionId: proposal.canonical._id } }, { session });
    if (updated.modifiedCount !== 1) throw new Error(`Employee profile ${profile.employeeCode} changed concurrently.`);
    auditRows.push({ action: 'EMPLOYEE_PRIMARY_LOCATION_UPDATED', resource: 'employeeprofiles', resourceId: String(profile._id), metadata: { migrationId, employeeCode: profile.employeeCode, beforeDivisionId: profile.divisionId ? String(profile.divisionId) : null, afterDivisionId: String(proposal.canonical._id), note: 'Only primary Service Location changed; account, approval, duty, contact and KYC data preserved.' } });
  }

  for (const vehicle of proposal.vehicles.filter((row) => objectId(row.divisionId) !== objectId(proposal.canonical._id) || row.assignedDivision !== 'Vijayawada')) {
    const updated = await vehicles.updateOne({ _id: vehicle._id, divisionId: vehicle.divisionId ?? null }, { $set: { divisionId: proposal.canonical._id, assignedDivision: 'Vijayawada' } }, { session });
    if (updated.modifiedCount !== 1) throw new Error(`Vehicle ${vehicle.registrationNumber} changed concurrently.`);
    auditRows.push({ action: 'VEHICLE_PRIMARY_LOCATION_UPDATED', resource: 'vehicles', resourceId: String(vehicle._id), metadata: { migrationId, registrationNumber: vehicle.registrationNumber, beforeDivisionId: vehicle.divisionId ? String(vehicle.divisionId) : null, beforeAssignedDivision: vehicle.assignedDivision || null, afterDivisionId: String(proposal.canonical._id), afterAssignedDivision: 'Vijayawada', note: 'Only Service Location labels changed.' } });
  }

  const timestampedVehicles = VEHICLES.filter((row) => !proposal.existingTests.some((existing) => existing.registrationNumber === row.registrationNumber)).map((row) => ({
    _id: new ObjectId(),
    ...row,
    divisionId: proposal.canonical._id,
    assignedDivision: 'Vijayawada',
    ownershipDetails: {},
    compliance: {},
    currentOdometer: 0,
    defaultDriver: {},
    defaultEmployeeId: null,
    createdAt: now,
    updatedAt: now,
  }));
  if (timestampedVehicles.length) {
    await vehicles.insertMany(timestampedVehicles, { session, ordered: true });
    for (const row of timestampedVehicles) auditRows.push({ action: 'STAGING_TEST_VEHICLE_CREATED', resource: 'vehicles', resourceId: String(row._id), metadata: { migrationId, registrationNumber: row.registrationNumber, name: row.name, vehicleType: row.vehicleType, divisionId: String(row.divisionId), capacityKg: row.capacityKg, maxStops: row.maxStops, note: 'Synthetic staging-only vehicle; no real registration, compliance, owner, or driver information supplied.' } });
  }

  await db.collection('auditlogs').insertMany(auditRows.map((row) => ({ actorId: null, actorRole: 'APPROVED_MAINTENANCE', ...row, createdAt: now, metadata: { approvalReference: MIGRATION_ID, ...row.metadata } })), { session, ordered: true });
  return { migrationId, auditEvents: auditRows.length, changedProfiles: proposal.profileChanges, changedExistingVehicles: proposal.existingVehicleChanges, createdTestVehicles: timestampedVehicles.length };
}

async function main() {
  const applyMode = process.argv.includes('--apply');
  if (process.env.NODE_ENV !== 'development') throw new Error('Refusing: NODE_ENV must be development.');
  if (process.env.SEED_DEMO_DATA === 'true') throw new Error('Refusing: disable demo-data seeding before maintenance.');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is missing.');
  const parsed = new URL(uri);
  const databaseName = parsed.pathname.replace(/^\//, '');
  if (databaseName !== EXPECTED_DB) throw new Error('Refusing: database is not the explicitly approved staging database.');
  const client = await new MongoClient(uri, { serverSelectionTimeoutMS: 10000 }).connect();
  try {
    const db = client.db();
    const hello = await db.admin().command({ hello: 1 });
    if (hello.setName !== EXPECTED_REPLICA_SET || hello.isWritablePrimary !== true || !Array.isArray(hello.hosts) || hello.hosts.length < 1) {
      throw new Error('Refusing: MongoDB replica-set identity or writable primary check failed.');
    }
    const proposal = await plan(db);
    const report = {
      mode: applyMode ? 'APPLY' : 'DRY_RUN',
      database: databaseName,
      replicaSet: hello.setName,
      locationChanges: proposal.locationChanges,
      employeeProfiles: { total: proposal.profiles.length, primaryLocationChanges: proposal.profileChanges, approvedAndOnDutyBeforeMigration: proposal.eligibleEmployeeSnapshot },
      existingVehicles: { total: proposal.vehicles.length, locationLabelChanges: proposal.existingVehicleChanges },
      syntheticTestVehicles: { proposed: VEHICLES.length, alreadyMatching: proposal.existingTests.length, toCreate: proposal.syntheticVehicleCreates },
      historicalPickupsAndAudits: 'unchanged',
      statusDutyKycAccounts: 'unchanged',
      seedData: 'disabled',
    };
    if (!applyMode) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    const session = client.startSession();
    try {
      let result;
      await session.withTransaction(async () => { result = await apply(db, session, proposal); });
      console.log(JSON.stringify({ ...report, result }, null, 2));
    } finally {
      await session.endSession();
    }
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(error?.message || 'Location consolidation failed safely.');
  process.exitCode = 1;
});
