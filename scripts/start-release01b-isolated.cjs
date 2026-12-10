const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const configPath = path.resolve(__dirname, '../.env.release01b.local');
const values = {};
for (const line of fs.readFileSync(configPath, 'utf8').split(/\r?\n/)) {
  const match = /^\s*([^#=]+)=(.*)$/.exec(line);
  if (match) values[match[1].trim()] = match[2].trim().replace(/^['"]|['"]$/g, '');
}
const uri = new URL(values.MONGODB_URI || '');
const db = uri.pathname.slice(1);
if (!['localhost', '127.0.0.1', '::1'].includes(uri.hostname) || !db.endsWith('_e2e') || db.includes('prod') || uri.port !== '27019') {
  throw new Error('Refusing to start: isolated MongoDB URI must be loopback, port 27019, and target a non-production *_e2e database.');
}
if (values.NODE_ENV !== 'test' || values.E2E_BROWSER_TESTS !== 'true' || values.E2E_ISOLATION_CONFIRMED !== 'true' || values.E2E_DATABASE_NAME !== db) {
  throw new Error('Refusing to start: explicit test isolation flags and matching database name are required.');
}
for (const key of ['PAYOUT_EXECUTION_ENABLED', 'FAST2SMS_WA_NOTIFICATIONS_ENABLED', 'FAST2SMS_WA_WEBHOOK_ENABLED', 'SEED_DEMO_DATA', 'ENABLE_DEFAULT_CATALOG_SEEDING']) {
  if (!['false', '0', ''].includes(String(values[key] ?? '').toLowerCase())) throw new Error(`Refusing to start: ${key} must be disabled.`);
}
if (values.SMS_PROVIDER !== 'mock' || values.SKIP_STARTUP_SEEDING !== 'true') throw new Error('Refusing to start: mock SMS and startup seeding suppression are required.');

// dotenv does not override existing process.env values, but it does fill missing
// names from .env. Predeclare every default .env key as empty so staging values
// cannot leak into ConfigModule; isolated values then take precedence.
const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
  TEMP: process.env.TEMP, TMP: process.env.TMP };
const defaultEnvPath = path.resolve(__dirname, '../.env');
if (!fs.existsSync(defaultEnvPath)) throw new Error('Refusing to start: default .env key inventory is unavailable.');
for (const line of fs.readFileSync(defaultEnvPath, 'utf8').split(/\r?\n/)) {
  const match = /^\s*([^#=]+)=/.exec(line);
  if (match) env[match[1].trim()] = '';
}
Object.assign(env, values);
for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
for (const key of ['FAST2SMS_API_KEY', 'FAST2SMS_WA_API_KEY', 'FAST2SMS_WA_PHONE_NUMBER_ID', 'FAST2SMS_WA_OTP_TEMPLATE_ID',
  'FAST2SMS_WA_SIGNUP_OTP_TEMPLATE_ID', 'FAST2SMS_WA_PICKUP_OTP_TEMPLATE_ID', 'FAST2SMS_WA_WEBHOOK_SECRET',
  'FIREBASE_SERVICE_ACCOUNT_JSON', 'GOOGLE_APPLICATION_CREDENTIALS', 'CLOUDINARY_URL', 'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET', 'GOOGLE_MAPS_API_KEY', 'UPSTASH_REDIS_REST_TOKEN', 'REDIS_PASSWORD']) env[key] = '';

const child = spawn(process.execPath, [path.resolve(__dirname, '../dist/main.js')], {
  cwd: path.resolve(__dirname, '..'), env, stdio: 'inherit', windowsHide: true,
});
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
