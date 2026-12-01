// Explicit reviewed ID mappings only. Default dry-run; isolated dashboard DB only.
const fs = require('node:fs');
const { MongoClient, ObjectId } = require('mongodb');
const allowed = new Set([
  'employeeprofiles',
  'admincredentials',
  'vehicles',
  'pickups',
  'operations_yard_stock',
  'operations_inward_vouchers',
  'operations_outward_dispatches',
  'operations_yard_reconciliations',
]);
async function migrate(uri, manifest, apply = false) {
  if (
    !/^mongodb:\/\/127\.0\.0\.1:27191\/aslikaata_dashboard_[A-Za-z0-9_]+_e2e\?replicaSet=pickupE2E$/.test(
      uri || '',
    )
  )
    throw Error('Migration is restricted to the isolated dashboard database.');
  if (
    !manifest.runId ||
    !Array.isArray(manifest.mappings) ||
    manifest.mappings.length > 10000
  )
    throw Error('A bounded reviewed mapping manifest is required.');
  const client = await new MongoClient(uri).connect();
  try {
    const db = client.db();
    if (manifest.database !== db.databaseName)
      throw Error('Manifest database mismatch.');
    const hello = await db.admin().command({ hello: 1 });
    if (
      hello.setName !== 'pickupE2E' ||
      hello.hosts.some((h) => h !== '127.0.0.1:27191')
    )
      throw Error('Unsafe Mongo topology.');
    if (
      !(await db
        .collection('dashboard_test_ownership')
        .findOne({ run: 'dashboard-20261122' }))
    )
      throw Error('Dashboard test ownership is missing.');
    const proposals = [];
    for (const row of manifest.mappings) {
      if (
        !allowed.has(row.collection) ||
        !Object.hasOwn(row, 'expectedDivisionId') ||
        !/^[a-f\d]{24}$/i.test(row.id) ||
        !/^[a-f\d]{24}$/i.test(row.divisionId)
      )
        throw Error('Invalid reviewed mapping.');
      const doc = await db
        .collection(row.collection)
        .findOne({ _id: new ObjectId(row.id) });
      if (
        !doc ||
        !(await db
          .collection('divisions')
          .findOne({ _id: new ObjectId(row.divisionId) }))
      )
        throw Error('Mapping references a missing record/location.');
      if (
        doc.divisionId instanceof ObjectId &&
        String(doc.divisionId) === row.divisionId
      ) {
        proposals.push({ ...row, skipped: true });
        continue;
      }
      if (doc.divisionId instanceof ObjectId)
        throw Error(
          'Existing canonical ownership cannot be overwritten by backfill.',
        );
      if ((doc.divisionId ?? null) !== row.expectedDivisionId)
        throw Error('Legacy preimage mismatch.');
      proposals.push({ ...row, skipped: false });
    }
    if (apply) {
      const session = client.startSession();
      try {
        await session.withTransaction(async () => {
          for (const row of proposals.filter((r) => !r.skipped)) {
            const updated = await db.collection(row.collection).updateOne(
              {
                _id: new ObjectId(row.id),
                divisionId: row.expectedDivisionId,
              },
              { $set: { divisionId: new ObjectId(row.divisionId) } },
              { session },
            );
            if (updated.modifiedCount !== 1)
              throw Error('Concurrent ownership change; migration aborted.');
            await db.collection('auditlogs').insertOne(
              {
                actorRole: 'MIGRATION',
                action: 'LOCATION_BACKFILLED',
                resource: row.collection,
                resourceId: row.id,
                metadata: {
                  runId: manifest.runId,
                  before: row.expectedDivisionId,
                  after: row.divisionId,
                },
                createdAt: new Date(),
              },
              { session },
            );
          }
        });
      } finally {
        await session.endSession();
      }
    }
    return {
      database: db.databaseName,
      mode: apply ? 'APPLY' : 'DRY_RUN',
      changes: proposals.filter((r) => !r.skipped).length,
      skipped: proposals.filter((r) => r.skipped).length,
    };
  } finally {
    await client.close();
  }
}
module.exports = { migrate };
if (require.main === module) {
  const file = process.argv[process.argv.indexOf('--manifest') + 1];
  if (!process.argv.includes('--manifest')) throw Error('--manifest required');
  migrate(
    process.env.DASHBOARD_TEST_URI,
    JSON.parse(fs.readFileSync(file, 'utf8')),
    process.argv.includes('--apply'),
  )
    .then((r) => console.log(JSON.stringify(r)))
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}
