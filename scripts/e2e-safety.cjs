const fs = require('node:fs');
const path = require('node:path');

function loadE2eEnv(file = path.resolve(process.cwd(), '.env.e2e')) {
  if (!fs.existsSync(file)) throw new Error(`E2E environment file not found: ${file}. Copy .env.e2e.example and review it.`);
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index < 1) continue;
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '');
    process.env[key] = value;
  }
  assertE2eIsolation(process.env);
  return process.env;
}

function assertE2eIsolation(env) {
  const uri = String(env.MONGODB_URI || '');
  const match = /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/([A-Za-z0-9_-]+)\?(.+)$/.exec(uri);
  const database = match?.[1] || '';
  const query = new URLSearchParams(match?.[2] || '');
  const disabled = (name) => !['true', '1', 'yes'].includes(String(env[name] || '').toLowerCase());
  if (env.NODE_ENV !== 'test' || env.E2E_BROWSER_TESTS !== 'true' || env.E2E_ISOLATION_CONFIRMED !== 'true') throw new Error('E2E safety check failed: explicit test/isolation flags are required.');
  if (!match || !database.endsWith('_e2e') || !query.get('replicaSet') || env.E2E_DATABASE_NAME !== database) throw new Error('E2E safety check failed: only a local replica-set URI targeting the matching *_e2e database is permitted.');
  if (env.SMS_PROVIDER !== 'mock' || !disabled('FAST2SMS_WA_NOTIFICATIONS_ENABLED') || !disabled('FAST2SMS_WA_WEBHOOK_ENABLED')) throw new Error('E2E safety check failed: external messaging must be disabled.');
  if (!disabled('ENABLE_VERIFIED_DISPATCH_ASSIGNMENT') || !disabled('ENABLE_VERIFIED_DISPATCH_UNASSIGN') || !disabled('ENABLE_VERIFIED_DISPATCH_REASSIGNMENT')) throw new Error('E2E safety check failed: dispatch mutations must remain disabled.');
  if (!disabled('SEED_DEMO_DATA')) throw new Error('E2E safety check failed: demo seeding must be disabled.');
  return { database, uri };
}

module.exports = { loadE2eEnv, assertE2eIsolation };
