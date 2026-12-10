import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { MongoClient, ObjectId } from 'mongodb';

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

async function main() {
  const localEnv = parseEnvFile(path.resolve(process.cwd(), '.env'));
  const targetUri = localEnv.MONGODB_URI;
  if (!targetUri) throw new Error('MONGODB_URI missing in local .env');

  const url = new URL(targetUri);
  if (decodeURIComponent(url.username) !== 'aslikaata_db_user') {
    throw new Error(`Unexpected MongoDB username: ${url.username}`);
  }
  if (url.hostname !== 'asli-kaata-staging.7ixgwds.mongodb.net') {
    throw new Error(`Unexpected MongoDB host: ${url.hostname}`);
  }
  if (url.pathname.replace(/^\//, '') !== 'aslikaata_staging') {
    throw new Error(`Unexpected database: ${url.pathname}`);
  }

  const client = new MongoClient(targetUri);
  await client.connect();
  try {
    const db = client.db();
    if (db.databaseName !== 'aslikaata_staging') {
      throw new Error(`Refusing to run against unexpected database: ${db.databaseName}`);
    }

    const email = 'admin@aslikaata.com';
    const credsPath = path.resolve(process.cwd(), '.staging-credentials.json');
    const existingAdmin = await db.collection('admincredentials').findOne({ email });

    let status = 'EXISTS_PRESERVED';
    let bcryptVerified = null;

    if (!existingAdmin) {
      const password = crypto.randomBytes(18).toString('base64url');
      const passwordHash = await bcrypt.hash(password, 12);
      const userId = new ObjectId();
      const adminId = new ObjectId();
      const now = new Date();

      await db.collection('users').updateOne(
        { _id: userId },
        {
          $setOnInsert: {
            _id: userId,
            mobile: '9515011754',
            roles: ['ADMIN', 'CUSTOMER'],
            status: 'ACTIVE',
            termsVersion: '1.0',
            lastLoginAt: null,
            deletedAt: null,
            anonymizedAt: null,
            termsAcceptedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );

      await db.collection('admincredentials').updateOne(
        { _id: adminId },
        {
          $setOnInsert: {
            _id: adminId,
            userId,
            email,
            name: 'Staging Super Admin',
            role: 'SUPER_ADMIN',
            assignedDivision: 'All Andhra Divisions',
            passwordHash,
            totpSecretEnc: null,
            isTotpEnabled: false,
            failedLoginAttempts: 0,
            lockedUntil: null,
            productAnalyticsRead: true,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );

      fs.writeFileSync(
        credsPath,
        JSON.stringify(
          {
            database: 'aslikaata_staging',
            role: 'SUPER_ADMIN',
            email,
            password,
            userId: String(userId),
            adminCredentialId: String(adminId),
            generatedAt: now.toISOString(),
          },
          null,
          2,
        ),
        { mode: 0o600 },
      );

      const stored = await db.collection('admincredentials').findOne({ _id: adminId });
      bcryptVerified = await bcrypt.compare(password, stored.passwordHash);
      status = 'CREATED';
    } else {
      const linkedUser = await db.collection('users').findOne({ _id: existingAdmin.userId });
      if (!linkedUser) {
        throw new Error('Existing AdminCredential has no linked User record.');
      }
      if (fs.existsSync(credsPath)) {
        const saved = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        if (saved.password) {
          bcryptVerified = await bcrypt.compare(saved.password, existingAdmin.passwordHash);
        }
      }
    }

    const adminCred = await db.collection('admincredentials').findOne({ email }, { projection: { passwordHash: 0, totpSecretEnc: 0 } });
    const linkedUser = await db.collection('users').findOne({ _id: adminCred.userId });
    const nonZeroAccounts = await db.collection('financial_accounts').countDocuments({
      $or: [{ balancePaise: { $ne: 0 } }, { currentBalancePaise: { $ne: 0 } }],
    });

    console.log(JSON.stringify({
      status,
      database: db.databaseName,
      credentialsFile: credsPath,
      linkedIdentityVerified: Boolean(adminCred && linkedUser && String(adminCred.userId) === String(linkedUser._id) && linkedUser.status === 'ACTIVE' && adminCred.role === 'SUPER_ADMIN'),
      bcryptVerified,
      counts: {
        users: await db.collection('users').countDocuments(),
        admincredentials: await db.collection('admincredentials').countDocuments(),
        customerprofiles: await db.collection('customerprofiles').countDocuments(),
        employeeprofiles: await db.collection('employeeprofiles').countDocuments(),
        pickups: await db.collection('pickups').countDocuments(),
        settlements: await db.collection('settlements').countDocuments(),
        invoices: await db.collection('invoices').countDocuments(),
        financial_accounts: await db.collection('financial_accounts').countDocuments(),
        nonZeroFinancialAccounts: nonZeroAccounts,
      },
    }, null, 2));
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('PROVISION_STAGING_ERROR:', err.message);
  process.exit(1);
});
