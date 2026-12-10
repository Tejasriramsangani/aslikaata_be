import fs from 'node:fs';
import path from 'node:path';
import { MongoClient, ObjectId } from 'mongodb';

function loadMigrationEnv() {
  const envPath = path.resolve(process.cwd(), '.env.migration');
  if (!fs.existsSync(envPath)) throw new Error('.env.migration not found.');
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq > 0 && !process.env[t.slice(0, eq).trim()]) {
      process.env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
    }
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  loadMigrationEnv();
  const targetUri = process.env.MIGRATION_TARGET_URI;
  if (!targetUri) throw new Error('MIGRATION_TARGET_URI is required.');

  const client = new MongoClient(targetUri);
  await client.connect();
  try {
    const db = client.db();
    if (db.databaseName !== 'aslikaata_production') {
      throw new Error(`Refusing to run against unexpected database: ${db.databaseName}`);
    }

    const approvedId = new ObjectId('6ae824d969e3b6cee0aada21');
    const adminCred = await db.collection('admincredentials').findOne(
      { _id: approvedId },
      { projection: { passwordHash: 0, totpSecretEnc: 0 } },
    );
    if (!adminCred) {
      throw new Error('Approved AdminCredential (6ae824d969e3b6cee0aada21) not found in aslikaata_production.');
    }

    const userId = adminCred.userId;
    const existingUser = await db.collection('users').findOne({ _id: userId });

    const intendedUserDoc = {
      _id: userId,
      mobile: '9848022334',
      roles: ['ADMIN', 'CUSTOMER'],
      status: 'ACTIVE',
      termsVersion: '1.0',
      lastLoginAt: null,
      deletedAt: null,
      anonymizedAt: null,
      termsAcceptedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    if (!apply) {
      console.log(JSON.stringify({
        mode: 'DRY_RUN',
        database: db.databaseName,
        adminCredentialId: String(adminCred._id),
        linkedUserId: String(userId),
        adminRole: adminCred.role,
        existingUserFound: Boolean(existingUser),
        intendedAction: existingUser ? 'NO_OP_USER_EXISTS' : 'UPSERT_MISSING_USER_WITH_SET_ON_INSERT',
      }, null, 2));
      return;
    }

    const res = await db.collection('users').updateOne(
      { _id: userId },
      { $setOnInsert: intendedUserDoc },
      { upsert: true },
    );
    console.log(JSON.stringify({
      mode: 'APPLY',
      database: db.databaseName,
      linkedUserId: String(userId),
      upsertedCount: res.upsertedCount,
      matchedCount: res.matchedCount,
    }, null, 2));
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('REPAIR_ERROR:', err.message);
  process.exit(1);
});
