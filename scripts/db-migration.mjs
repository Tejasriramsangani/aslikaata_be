import fs from 'fs';
import path from 'path';
import { MongoClient } from 'mongodb';

function loadMigrationEnv() {
  const envPath = path.resolve(process.cwd(), '.env.migration');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

const CATALOGUE_COLLECTIONS = [
  'scrapcategories',
  'scrapproducts',
  'scraprates',
  'scraptypes',
  'timeslots',
  'weightranges',
  'divisions',
  'holidays',
];

function extractDbName(uri) {
  const withoutQuery = (uri || '').split('?')[0] || '';
  const match = withoutQuery.match(/\/([^/]+)$/);
  return (match?.[1] || '').trim();
}

function assertMigrationDirection(sourceUri, targetUri) {
  if (!sourceUri) throw new Error('MIGRATION_SOURCE_URI is required.');
  const srcDb = extractDbName(sourceUri).toLowerCase();
  if (!srcDb) throw new Error('MIGRATION_SOURCE_URI must include a database name.');
  if (targetUri) {
    const dstDb = extractDbName(targetUri).toLowerCase();
    if (!dstDb) throw new Error('MIGRATION_TARGET_URI must include a database name.');
    if (srcDb === dstDb) throw new Error(`Source and target databases must differ (both "${srcDb}").`);
    if (srcDb === 'aslikaata_production' && dstDb === 'aslikaata_staging') {
      throw new Error('Reverse migration from aslikaata_production to aslikaata_staging is prohibited.');
    }
  }
}

async function main() {
  loadMigrationEnv();
  const mode = process.argv.find((a) => ['--inventory', '--dry-run', '--migrate', '--verify'].includes(a));
  if (!mode) {
    throw new Error('Specify one of: --inventory, --dry-run, --migrate, --verify');
  }
  const sourceUri = process.env.MIGRATION_SOURCE_URI;
  const targetUri = process.env.MIGRATION_TARGET_URI;
  assertMigrationDirection(sourceUri, mode === '--inventory' ? undefined : targetUri);

  const srcClient = new MongoClient(sourceUri);
  await srcClient.connect();
  const srcDb = srcClient.db();

  if (mode === '--inventory') {
    const cols = await srcDb.listCollections().toArray();
    const report = [];
    for (const c of cols) {
      const count = await srcDb.collection(c.name).countDocuments();
      const indexes = await srcDb.collection(c.name).indexes();
      report.push({ collection: c.name, count, indexCount: indexes.length });
    }
    console.log(JSON.stringify({ mode: 'INVENTORY', database: srcDb.databaseName, collections: report }, null, 2));
    await srcClient.close();
    return;
  }

  const dstClient = new MongoClient(targetUri);
  await dstClient.connect();
  const dstDb = dstClient.db();

  if (mode === '--dry-run') {
    const preview = [];
    for (const name of CATALOGUE_COLLECTIONS) {
      const srcCount = await srcDb.collection(name).countDocuments();
      const dstCount = await dstDb.collection(name).countDocuments();
      preview.push({ collection: name, sourceCount: srcCount, targetCount: dstCount });
    }
    console.log(JSON.stringify({ mode: 'DRY_RUN', source: srcDb.databaseName, target: dstDb.databaseName, preview }, null, 2));
  } else if (mode === '--migrate') {
    const results = [];
    for (const name of CATALOGUE_COLLECTIONS) {
      const docs = await srcDb.collection(name).find({}).toArray();
      if (docs.length === 0) {
        results.push({ collection: name, sourceCount: 0, inserted: 0 });
        continue;
      }
      const ops = docs.map((doc) => ({
        updateOne: {
          filter: { _id: doc._id },
          update: { $setOnInsert: doc },
          upsert: true,
        },
      }));
      const res = await dstDb.collection(name).bulkWrite(ops, { ordered: false });
      results.push({ collection: name, sourceCount: docs.length, inserted: res.upsertedCount || 0 });
    }
    console.log(JSON.stringify({ mode: 'MIGRATE', source: srcDb.databaseName, target: dstDb.databaseName, results }, null, 2));
  } else if (mode === '--verify') {
    const checks = [];
    for (const name of CATALOGUE_COLLECTIONS) {
      const srcCount = await srcDb.collection(name).countDocuments();
      const dstCount = await dstDb.collection(name).countDocuments();
      checks.push({ collection: name, sourceCount: srcCount, targetCount: dstCount, match: dstCount >= srcCount });
    }
    const allOk = checks.every((c) => c.match);
    console.log(JSON.stringify({ mode: 'VERIFY', allOk, checks }, null, 2));
    if (!allOk) process.exitCode = 1;
  }

  await dstClient.close();
  await srcClient.close();
}

main().catch((err) => {
  console.error('Migration error:', err.message);
  process.exit(1);
});
