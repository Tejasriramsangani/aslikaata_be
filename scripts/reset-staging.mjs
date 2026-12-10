import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { MongoClient } from 'mongodb';

const PRESERVE_COLLECTIONS = new Set([
  'scrapcategories',
  'scraptypes',
  'scrapproducts',
  'scraprates',
  'timeslots',
  'weightranges',
  'divisions',
  'holidays',
  'appsettings',
]);

const RESET_COLLECTIONS = new Set(['financial_accounts']);

const CLEAR_COLLECTIONS = new Set([
  'addresses',
  'admincredentials',
  'auditlogs',
  'authsessions',
  'beneficiaryevents',
  'cashdiscrepancypolicies',
  'cashhandovers',
  'cashissuancerequests',
  'cashreconciliationcorrections',
  'cashreconciliations',
  'communicationtemplates',
  'counters',
  'customer_pickup_photos',
  'customeradminevents',
  'customerbeneficiaries',
  'customerprofiles',
  'dailystats',
  'devicetokens',
  'donationrecipients',
  'employeecashcounts',
  'employeedocuments',
  'employeepaymentidentityevents',
  'employeeprofiles',
  'financial_journal_lines',
  'financial_journals',
  'financialexposurebuckets',
  'financialexposurereservations',
  'financialriskdecisionrecords',
  'financialsecuritypolicies',
  'fundauthorizationapprovals',
  'fundauthorizationevents',
  'fundauthorizationpolicies',
  'fundauthorizationreservations',
  'fundingevidences',
  'fundingpolicies',
  'invoices',
  'marketrates',
  'notifications',
  'operations_cash_floats',
  'operations_fuel_logs',
  'operations_incidental_logs',
  'operations_inward_vouchers',
  'operations_maintenance_logs',
  'operations_outward_dispatches',
  'operations_pickup_receipts',
  'operations_yard_bins',
  'operations_yard_buyers',
  'operations_yard_count_sessions',
  'operations_yard_opening_baselines',
  'operations_yard_processing_batches',
  'operations_yard_purchase_payments',
  'operations_yard_reconciliations',
  'operations_yard_sale_payments',
  'operations_yard_sales',
  'operations_yard_stock',
  'operations_yard_stock_movements',
  'operations_yard_suppliers',
  'operations_yards',
  'otpchallenges',
  'outboxevents',
  'paymentauthorizationevents',
  'paymentinstructions',
  'paymentnotificationdeliveries',
  'payoutaccountingpolicies',
  'payoutbeneficiarylinks',
  'payoutevidenceinbox',
  'payoutfinancialexceptionevents',
  'payoutfinancialexceptions',
  'payoutfinancialpostings',
  'payoutproviderevents',
  'payoutrecoveryevents',
  'payoutrecoveryrecords',
  'payoutretrypolicies',
  'payoutruntimeevents',
  'payoutsuspensionscopes',
  'physicalcashcontrols',
  'physicalcashmovements',
  'physicalcashpolicies',
  'physicalcashreturns',
  'pickerrequests',
  'pickup_evidence_reviews',
  'pickup_inventory_receipts',
  'pickupbeneficiaryselections',
  'pickupcashreservations',
  'pickupevents',
  'pickupqrtokens',
  'pickups',
  'reconciliationmatches',
  'reconciliationperiodclosures',
  'reconciliationruns',
  'routeruns',
  'routeschedules',
  'scrap_photo_evidence',
  'scrapsubcategories',
  'securityauditrecords',
  'securityoperationalalerts',
  'sessions',
  'settlements',
  'statementimportbatches',
  'statementsources',
  'statementtransactions',
  'supportticketevents',
  'supporttickets',
  'transactionauthorizations',
  'users',
  'vehicles',
  'verificationchargeauthorizations',
  'verificationentitlementpolicies',
  'verificationpolicyevents',
]);

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) throw new Error(`Env file not found: ${filePath}`);
  const out = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq > 0) out[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
  }
  return out;
}

function classifyCollection(name) {
  if (PRESERVE_COLLECTIONS.has(name)) return 'PRESERVE';
  if (RESET_COLLECTIONS.has(name)) return 'RESET';
  if (CLEAR_COLLECTIONS.has(name)) return 'CLEAR';
  throw new Error(`Unclassified collection encountered (fail-closed): ${name}`);
}

function canonicalHash(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

function checkNoLocalWriters() {
  if (process.platform !== 'win32') return;
  try {
    const out = execSync(
      'powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name=\'node.exe\'\\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"',
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const procs = JSON.parse(out || '[]');
    const list = Array.isArray(procs) ? procs : [procs];
    for (const p of list) {
      if (!p || p.ProcessId === process.pid) continue;
      const cmd = String(p.CommandLine || '');
      if (cmd.includes('dist/main.js') || cmd.includes('dist\\main.js') || cmd.includes('nest start')) {
        throw new Error(`Local staging writer process detected (PID ${p.ProcessId}): ${cmd.slice(0, 120)}`);
      }
    }
  } catch (err) {
    if (err.message.includes('Local staging writer')) throw err;
  }
}

async function verifyBackup(backupPath, expectedSha256) {
  if (!fs.existsSync(backupPath)) throw new Error(`Backup file not found: ${backupPath}`);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(backupPath)).digest('hex').toUpperCase();
  if (hash !== expectedSha256.toUpperCase()) {
    throw new Error(`Backup SHA256 mismatch: expected ${expectedSha256}, got ${hash}`);
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  const isolated = process.argv.includes('--isolated');
  const uriArg = process.argv.find((a) => a.startsWith('--uri='));
  const confirmArg = process.argv.find((a) => a.startsWith('--confirm='));
  const backupPath = 'C:\\Users\\Dell\\ASLI-KAATA-Database-Backups\\staging_before_reset_20261207_224051\\staging.archive.gz';
  const expectedSha = '6FE6160083972D6B44F72455B814CAB43DE42472672A40F2D4DCAEC62729D546';

  let targetUri;
  if (isolated) {
    targetUri = uriArg ? uriArg.slice('--uri='.length) : 'mongodb://127.0.0.1:27019/aslikaata_staging';
  } else {
    const localEnv = parseEnvFile(path.resolve(process.cwd(), '.env'));
    targetUri = localEnv.MONGODB_URI;
    if (!targetUri) throw new Error('MONGODB_URI missing in local .env');
    const url = new URL(targetUri);
    if (decodeURIComponent(url.username) !== 'aslikaata_db_user') {
      throw new Error(`Unexpected MongoDB username: ${url.username}`);
    }
    if (url.hostname !== 'asli-kaata-staging.7ixgwds.mongodb.net') {
      throw new Error(`Unexpected MongoDB host: ${url.hostname}`);
    }
    if (url.pathname.replace(/^\//, '') !== 'aslikaata_staging') {
      throw new Error(`Unexpected database in .env: ${url.pathname}`);
    }
    const migEnv = parseEnvFile(path.resolve(process.cwd(), '.env.migration'));
    if (!migEnv.MIGRATION_SOURCE_URI || !migEnv.MIGRATION_SOURCE_URI.includes('aslikaata_staging')) {
      throw new Error('.env.migration MIGRATION_SOURCE_URI does not target aslikaata_staging');
    }
  }

  await verifyBackup(backupPath, expectedSha);

  checkNoLocalWriters();

  if (apply && confirmArg !== '--confirm=RESET_STAGING_DATA') {
    throw new Error('Apply mode requires --confirm=RESET_STAGING_DATA');
  }

  const client = new MongoClient(targetUri);
  await client.connect();
  try {
    const db = client.db();
    if (db.databaseName !== 'aslikaata_staging') {
      throw new Error(`Refusing to run against unexpected database: ${db.databaseName}`);
    }

    let prodAccessDenied = 'SKIPPED_ISOLATED';
    if (!isolated) {
      try {
        await client.db('aslikaata_production').collection('admincredentials').countDocuments({}, { limit: 1 });
        throw new Error('SECURITY VIOLATION: staging credentials can read aslikaata_production!');
      } catch (err) {
        if (err.message.includes('SECURITY VIOLATION')) throw err;
        prodAccessDenied = 'DENIED_AS_EXPECTED';
      }
    }

    const ttlCollections = new Set(['sessions', 'otpchallenges', 'pickupqrtokens']);
    const dryRunPath = path.resolve(process.cwd(), 'scripts', '.reset-staging-dryrun.json');

    const cols = await db.listCollections().toArray();
    const classification = [];
    let totalToDelete = 0;
    let totalDeleted = 0;
    let totalIndexesBefore = 0;
    const indexDefsBefore = {};
    const preservedDocsBefore = {};

    for (const col of cols.sort((a, b) => a.name.localeCompare(b.name))) {
      const action = classifyCollection(col.name);
      const count = await db.collection(col.name).countDocuments();
      const idxs = await db.collection(col.name).indexes();
      totalIndexesBefore += idxs.length;
      indexDefsBefore[col.name] = idxs;
      if (action === 'PRESERVE') {
        preservedDocsBefore[col.name] = await db.collection(col.name).find({}).sort({ _id: 1 }).toArray();
      }
      if (action === 'CLEAR') totalToDelete += count;
      classification.push({ name: col.name, action, count, indexes: idxs.length });
    }

    const indexHashBefore = canonicalHash(indexDefsBefore);
    const preservedHashBefore = canonicalHash(preservedDocsBefore);

    if (!apply && !isolated) {
      fs.writeFileSync(dryRunPath, JSON.stringify({
        database: db.databaseName,
        counts: Object.fromEntries(classification.map((c) => [c.name, c.count])),
        indexHashBefore,
        preservedHashBefore,
      }, null, 2));
    }

    if (apply && !isolated) {
      if (!fs.existsSync(dryRunPath)) {
        throw new Error('Approved dry-run inventory (.reset-staging-dryrun.json) not found. Run dry-run first.');
      }
      const approved = JSON.parse(fs.readFileSync(dryRunPath, 'utf8'));
      for (const item of classification) {
        const prev = approved.counts[item.name];
        if (prev === undefined) throw new Error(`New collection appeared since dry-run: ${item.name}`);
        if (item.action === 'CLEAR' && ttlCollections.has(item.name)) {
          if (item.count > prev) throw new Error(`Unexpected count increase in TTL collection ${item.name}: ${prev} -> ${item.count}`);
        } else if (item.count !== prev) {
          throw new Error(`Inventory drift detected in ${item.name}: ${prev} -> ${item.count}`);
        }
      }
    }

    if (apply) {
      for (const item of classification) {
        if (item.action === 'CLEAR' && item.count > 0) {
          const res = await db.collection(item.name).deleteMany({});
          totalDeleted += res.deletedCount;
        } else if (item.action === 'RESET') {
          await db.collection(item.name).updateMany(
            {},
            { $set: { balancePaise: 0, currentBalancePaise: 0, updatedAt: new Date() } },
          );
        }
      }
    }

    let totalIndexesAfter = 0;
    const preservedAfter = {};
    for (const item of classification) {
      totalIndexesAfter += (await db.collection(item.name).indexes()).length;
      if (item.action === 'PRESERVE' || item.action === 'RESET') {
        preservedAfter[item.name] = await db.collection(item.name).countDocuments();
      }
    }

    console.log(JSON.stringify({
      mode: apply ? 'APPLY' : 'DRY_RUN',
      isolated,
      database: db.databaseName,
      backupVerified: true,
      prodAccessDenied,
      totalCollections: classification.length,
      totalToDelete,
      totalDeleted,
      totalIndexesBefore,
      totalIndexesAfter,
      preservedAfter,
    }, null, 2));
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('RESET_STAGING_ERROR:', err.message);
  process.exit(1);
});
