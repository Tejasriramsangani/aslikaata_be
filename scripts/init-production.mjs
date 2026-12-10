import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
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
  loadMigrationEnv();
  const srcUri = process.env.MIGRATION_SOURCE_URI;
  const dstUri = process.env.MIGRATION_TARGET_URI;
  if (!srcUri || !dstUri) throw new Error('MIGRATION_SOURCE_URI and MIGRATION_TARGET_URI are required.');

  const src = new MongoClient(srcUri);
  const dst = new MongoClient(dstUri);
  await src.connect();
  await dst.connect();

  const srcDb = src.db();
  const dstDb = dst.db();
  if (srcDb.databaseName !== 'aslikaata_staging' || dstDb.databaseName !== 'aslikaata_production') {
    throw new Error(`Unexpected DB names: ${srcDb.databaseName} -> ${dstDb.databaseName}`);
  }

  // 1. Provision approved SUPER_ADMIN (6ae824d969e3b6cee0aada21)
  const approvedId = new ObjectId('6ae824d969e3b6cee0aada21');
  const srcAdmin = await srcDb.collection('admincredentials').findOne({ _id: approvedId });
  if (!srcAdmin) throw new Error('Approved SUPER_ADMIN not found in source.');

  const existingProdAdmin = await dstDb.collection('admincredentials').findOne({ email: srcAdmin.email });
  let adminStatus = 'EXISTS_PRESERVED';
  const credsPath = path.resolve(process.cwd(), '.production-credentials.json');

  if (!existingProdAdmin) {
    const newPassword = crypto.randomBytes(18).toString('base64url');
    const passwordHash = await bcrypt.hash(newPassword, 12);
    const { _id, ...rest } = srcAdmin;
    await dstDb.collection('admincredentials').insertOne({
      ...rest,
      _id: approvedId,
      passwordHash,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    fs.writeFileSync(
      credsPath,
      JSON.stringify(
        {
          database: 'aslikaata_production',
          role: srcAdmin.role,
          email: srcAdmin.email,
          password: newPassword,
          generatedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
    adminStatus = 'CREATED';
  }

  // 1b. Provision linked Super Admin User identity (idempotent $setOnInsert)
  const adminUserId = (existingProdAdmin?.userId ?? srcAdmin.userId);
  let userStatus = 'EXISTS_PRESERVED';
  if (adminUserId) {
    const existingProdUser = await dstDb.collection('users').findOne({ _id: adminUserId });
    if (!existingProdUser) {
      const srcUser = await srcDb.collection('users').findOne({ _id: adminUserId });
      const userDoc = srcUser
        ? { ...srcUser, _id: adminUserId, status: 'ACTIVE', updatedAt: new Date() }
        : {
            _id: adminUserId,
            mobile: '9848022334',
            roles: ['ADMIN'],
            status: 'ACTIVE',
            termsVersion: '1.0',
            termsAcceptedAt: new Date(),
            createdAt: new Date(),
            updatedAt: new Date(),
          };
      await dstDb.collection('users').updateOne(
        { _id: adminUserId },
        { $setOnInsert: userDoc },
        { upsert: true },
      );
      userStatus = 'CREATED';
    }
  }

  // 2. Initialize appsettings (idempotent $setOnInsert)
  const appSettings = await srcDb.collection('appsettings').find({}).toArray();
  let settingsInserted = 0;
  if (appSettings.length > 0) {
    const res = await dstDb.collection('appsettings').bulkWrite(
      appSettings.map((d) => ({ updateOne: { filter: { _id: d._id }, update: { $setOnInsert: d }, upsert: true } })),
      { ordered: false },
    );
    settingsInserted = res.upsertedCount || 0;
  }

  // 3. Initialize clean financial_accounts (zero balances, idempotent $setOnInsert)
  const finAccounts = await srcDb.collection('financial_accounts').find({}).toArray();
  let accountsInserted = 0;
  if (finAccounts.length > 0) {
    const res = await dstDb.collection('financial_accounts').bulkWrite(
      finAccounts.map((d) => ({
        updateOne: {
          filter: { _id: d._id },
          update: {
            $setOnInsert: {
              ...d,
              balancePaise: 0,
              currentBalancePaise: 0,
              updatedAt: new Date(),
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
    accountsInserted = res.upsertedCount || 0;
  }

  // 4. Read-only verification of aslikaata_production
  const counts = {
    admincredentials: await dstDb.collection('admincredentials').countDocuments(),
    appsettings: await dstDb.collection('appsettings').countDocuments(),
    financial_accounts: await dstDb.collection('financial_accounts').countDocuments(),
    users: await dstDb.collection('users').countDocuments(),
    employeeprofiles: await dstDb.collection('employeeprofiles').countDocuments(),
    customerprofiles: await dstDb.collection('customerprofiles').countDocuments(),
    pickups: await dstDb.collection('pickups').countDocuments(),
    settlements: await dstDb.collection('settlements').countDocuments(),
    invoices: await dstDb.collection('invoices').countDocuments(),
    sessions: await dstDb.collection('sessions').countDocuments(),
  };

  console.log(
    JSON.stringify(
      {
        status: 'OK',
        adminStatus,
        credentialsFile: credsPath,
        settingsInserted,
        accountsInserted,
        productionCounts: counts,
      },
      null,
      2,
    ),
  );

  await dst.close();
  await src.close();
}

main().catch((err) => {
  console.error('Init error:', err.message);
  process.exit(1);
});
