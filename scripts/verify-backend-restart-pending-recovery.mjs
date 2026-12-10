import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const require = createRequire(import.meta.url);
const { loadE2eEnv, assertE2eIsolation } = require('./e2e-safety.cjs');
loadE2eEnv();
const { database, uri } = assertE2eIsolation(process.env);
if (database !== 'aslikaata_e2e' || Number(new URL(uri).port) !== 27018) {
  throw new Error('Backend restart recovery requires the dedicated local aslikaata_e2e replica set.');
}
if (!process.env.MONGOMS_SYSTEM_BINARY) throw new Error('Set MONGOMS_SYSTEM_BINARY to the cached local mongod executable.');

const port = 4000;
const base = `http://127.0.0.1:${port}/api/v1`;
const pickupId = '000000000000000000000701';
const geyserId = '000000000000000000002104';
const processEnv = { ...process.env, PORT: String(port), REDIS_URL: '', ISOLATED_TEST_MEDIA_ADAPTER: 'true',
  ENABLE_DEFAULT_CATALOG_SEEDING: 'false', CORS_ALLOWED_ORIGINS: 'http://localhost:3000,http://localhost:3001,http://localhost:3002' };
let replica;
let backend;
let client;

const startBackend = async () => {
  backend = spawn(process.execPath, ['dist/main.js'], { cwd: process.cwd(), env: processEnv, windowsHide: true, stdio: 'ignore' });
  const started = Date.now();
  while (Date.now() - started < 30_000) {
    if (backend.exitCode !== null) throw new Error(`Isolated backend exited with code ${backend.exitCode}.`);
    try { if ((await fetch(`${base}/catalog/scrap-types`)).ok) return; } catch { /* Wait for the loopback server. */ }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('Isolated backend did not become healthy after restart.');
};

const stopBackend = async () => {
  if (!backend || backend.exitCode !== null) return;
  const exited = new Promise((resolve) => backend.once('exit', resolve));
  backend.kill('SIGTERM');
  await exited;
  backend = undefined;
};

const request = async (token, endpoint, method = 'GET', payload) => {
  const response = await fetch(`${base}${endpoint}`, { method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
  const json = await response.json();
  const body = json.data ?? json;
  if (!response.ok) throw new Error(`${method} ${endpoint}: ${response.status} ${JSON.stringify(body)}`);
  return body;
};

const runSeed = async (script) => {
  const child = spawn(process.execPath, [script], { cwd: process.cwd(), env: process.env, windowsHide: true, stdio: 'inherit' });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  if (code !== 0) throw new Error(`${script} failed with exit code ${code}.`);
};

try {
  replica = await MongoMemoryReplSet.create({ instanceOpts: [{ port: 27018 }], replSet: { count: 1, name: 'rs0' } });
  if (!replica.getUri(database).includes('127.0.0.1:27018')) throw new Error('Isolated MongoDB did not bind loopback port 27018.');
  await runSeed('scripts/seed-e2e.mjs');
  await runSeed('scripts/seed-isolated-collection-acceptance.mjs');
  client = new MongoClient(uri);
  await client.connect();
  const db = client.db(database);
  await startBackend();

  const challenge = await request(null, '/auth/otp/send', 'POST', { mobile: '9000000801', purpose: 'LOGIN', loginRole: 'EMPLOYEE' });
  if (!/^\d{6}$/.test(challenge.devOtp || '')) throw new Error('Mock employee OTP was not returned in the isolated environment.');
  const session = await request(null, '/auth/otp/verify', 'POST', { mobile: '9000000801', code: challenge.devOtp,
    purpose: 'LOGIN', requestedRole: 'EMPLOYEE' });
  const token = session.accessToken;

  await request(token, `/employee/pickups/${pickupId}/reopen-for-editing`, 'POST', {});
  const line = await request(token, `/employee/pickups/${pickupId}/purchase-lines`, 'POST',
    { productId: geyserId, idempotencyKey: 'backend-restart-pending-line' });
  const slots = await request(token, `/employee/pickups/${pickupId}/purchase-lines/${line.lineItemId}/pieces`, 'PUT', { pieceCount: 1 });
  const slotId = slots.pieceIds?.[0];
  if (!slotId) throw new Error('Piece slot was not persisted before the interrupted upload.');

  const authorization = await request(token, `/employee/pickups/${pickupId}/purchase-lines/${line.lineItemId}/evidence/upload-authorization`,
    'POST', { productId: geyserId, idempotencyKey: 'backend-restart-interrupted-upload', pieceId: slotId });
  const evidenceId = authorization.evidenceId;
  const interruption = await db.collection('scrap_photo_evidence').updateOne({ evidenceId, status: 'PENDING' }, {
    $set: { status: 'FAILED', lastVerificationFailureCode: 'SIMULATED_UPLOAD_RESPONSE_LOST' },
    $push: { lifecycleHistory: { status: 'FAILED', at: new Date(), actorId: 'ISOLATED_RESTART_TEST', reasonCode: 'SIMULATED_UPLOAD_RESPONSE_LOST' } },
    $inc: { __v: 1 },
  });
  if (!interruption.modifiedCount) throw new Error('Could not persist the simulated interrupted upload.');
  await stopBackend();
  await startBackend();

  const recovered = await request(token, `/employee/pickups/${pickupId}/purchase-lines/${line.lineItemId}/evidence/${evidenceId}/recovery-authorization`, 'POST', {});
  const retried = await request(token, `/employee/pickups/${pickupId}/purchase-lines/${line.lineItemId}/evidence/${evidenceId}/recovery-authorization`, 'POST', {});
  const evidence = await db.collection('scrap_photo_evidence').find({ pickupId: new ObjectId(pickupId), lineItemId: line.lineItemId })
    .sort({ createdAtServer: 1 }).toArray();
  const original = evidence.find((entry) => entry.evidenceId === evidenceId);
  const successor = evidence.find((entry) => entry.evidenceId === recovered.evidenceId);
  if (recovered.evidenceId === evidenceId || retried.evidenceId !== recovered.evidenceId || original?.status !== 'FAILED' ||
      successor?.status !== 'PENDING' || successor?.supersedesEvidenceId !== evidenceId || successor?.pieceId !== slotId) {
    throw new Error('Recovered upload did not preserve the failed request and its exact piece identity.');
  }
  const lines = await request(token, `/employee/pickups/${pickupId}/purchase-lines`);
  if (lines.filter((entry) => !entry.removedAt && entry.productId === geyserId).length !== 1) {
    throw new Error('The interrupted workflow created a duplicate purchase line.');
  }
  const listed = await request(token, `/employee/pickups/${pickupId}/purchase-lines/${line.lineItemId}/evidence`);
  if (!listed.some((entry) => entry.evidenceId === recovered.evidenceId && entry.status === 'PENDING' && entry.pieceId === slotId)) {
    throw new Error('The recovered pending upload is not visible after backend restart.');
  }

  // The isolated media adapter supplies a deterministic synthetic image, exercising the same
  // server verification transaction without contacting a real media provider.
  const verified = await request(token, `/employee/pickups/${pickupId}/purchase-lines/${line.lineItemId}/evidence/${recovered.evidenceId}/complete`, 'POST', {});
  const verifyRetry = await request(token, `/employee/pickups/${pickupId}/purchase-lines/${line.lineItemId}/evidence/${recovered.evidenceId}/complete`, 'POST', {});
  if (verified.status !== 'VERIFIED' || verifyRetry.status !== 'VERIFIED' || verifyRetry.evidenceId !== recovered.evidenceId) {
    throw new Error('Recovered upload verification was not idempotent after backend restart.');
  }
  console.log('BACKEND_RESTART_PENDING_RECOVERY_PASS: persisted failed upload, restored auth, reused one successor, preserved piece ID, verified once');
} finally {
  await stopBackend();
  await client?.close();
  await replica?.stop();
}
