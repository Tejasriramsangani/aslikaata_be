import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import bcrypt from 'bcrypt';
import { MongoClient } from 'mongodb';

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

function readMaskedPassword(promptText) {
  const cmd = `powershell -NoProfile -Command "$s = Read-Host -AsSecureString '${promptText}'; $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try { [Runtime.InteropServices.Marshal]::PtrToStringAuto($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }"`;
  const val = execSync(cmd, { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] }).replace(/\r?\n$/, '');
  if (!val || val.length < 12) {
    throw new Error('Password must be at least 12 characters long.');
  }
  return val;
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

  const newPassword = readMaskedPassword('Enter new staging Super Admin password (min 12 chars)');
  const confirmPassword = readMaskedPassword('Confirm new staging Super Admin password');
  if (newPassword !== confirmPassword) {
    throw new Error('Passwords do not match.');
  }

  const client = new MongoClient(targetUri);
  await client.connect();
  try {
    const db = client.db();
    if (db.databaseName !== 'aslikaata_staging') {
      throw new Error(`Refusing to run against unexpected database: ${db.databaseName}`);
    }

    const email = 'admin@aslikaata.com';
    const adminCred = await db.collection('admincredentials').findOne({ email });
    if (!adminCred) throw new Error('Staging Super Admin credential not found.');

    const oldHash = adminCred.passwordHash;
    const newHash = await bcrypt.hash(newPassword, 12);
    const now = new Date();

    await db.collection('admincredentials').updateOne(
      { _id: adminCred._id },
      { $set: { passwordHash: newHash, updatedAt: now } },
    );

    const sessionRes = await db.collection('sessions').updateMany(
      { userId: adminCred.userId, revokedAt: null },
      { $set: { revokedAt: now } },
    );

    const credsPath = path.resolve(process.cwd(), '.staging-credentials.json');
    if (fs.existsSync(credsPath)) {
      const saved = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
      saved.password = newPassword;
      saved.updatedAt = now.toISOString();
      fs.writeFileSync(credsPath, JSON.stringify(saved, null, 2), { mode: 0o600 });
    }

    const updated = await db.collection('admincredentials').findOne({ _id: adminCred._id });
    const newMatches = await bcrypt.compare(newPassword, updated.passwordHash);
    const oldStillMatches = await bcrypt.compare(newPassword, oldHash);

    console.log(JSON.stringify({
      status: 'PASSWORD_UPDATED',
      database: db.databaseName,
      email,
      sessionsRevoked: sessionRes.modifiedCount,
      newPasswordVerified: newMatches,
      oldHashDistinct: !oldStillMatches,
    }, null, 2));
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('PASSWORD_CHANGE_ERROR:', err.message);
  process.exit(1);
});
