import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const require = createRequire(import.meta.url);
const { loadE2eEnv, assertE2eIsolation } = require('./e2e-safety.cjs');
loadE2eEnv();
const { uri } = assertE2eIsolation(process.env);
const expectedPort = Number(new URL(uri).port);
if (expectedPort !== 27018) throw new Error('Isolated acceptance requires the dedicated loopback MongoDB port 27018.');
if (!process.env.MONGOMS_SYSTEM_BINARY) throw new Error('Set MONGOMS_SYSTEM_BINARY to the cached local mongod executable.');

let replica;
let backend;
let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  backend?.kill('SIGTERM');
  await replica?.stop();
};
process.on('SIGINT', () => { void shutdown().then(() => process.exit(0)); });
process.on('SIGTERM', () => { void shutdown().then(() => process.exit(0)); });

try {
  replica = await MongoMemoryReplSet.create({ instanceOpts: [{ port: expectedPort }], replSet: { count: 1, name: 'rs0' } });
  if (!replica.getUri('aslikaata_e2e').includes(`127.0.0.1:${expectedPort}`)) throw new Error('Replica set did not bind the dedicated loopback port.');
  const seed = spawn(process.execPath, ['scripts/seed-e2e.mjs'], { cwd: process.cwd(), env: process.env, stdio: 'inherit', windowsHide: true });
  const seedCode = await new Promise((resolve) => seed.on('exit', resolve));
  if (seedCode !== 0) throw new Error(`Isolated fixture seeding failed with exit code ${seedCode}.`);
  const collectionSeed = spawn(process.execPath, ['scripts/seed-isolated-collection-acceptance.mjs'],
    { cwd: process.cwd(), env: process.env, stdio: 'inherit', windowsHide: true });
  const collectionSeedCode = await new Promise((resolve) => collectionSeed.on('exit', resolve));
  if (collectionSeedCode !== 0) throw new Error(`Isolated collection fixture seeding failed with exit code ${collectionSeedCode}.`);
  backend = spawn(process.execPath, ['dist/main.js'], { cwd: process.cwd(), stdio: 'inherit', windowsHide: true,
    env: { ...process.env, PORT: '4000', REDIS_URL: '', ISOLATED_TEST_MEDIA_ADAPTER: 'true', ENABLE_DEFAULT_CATALOG_SEEDING: 'false',
      CORS_ALLOWED_ORIGINS: ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:3002',
        'http://127.0.0.1:3000', 'http://127.0.0.1:3001', 'http://127.0.0.1:3002'].join(',') } });
  const started = Date.now();
  while (Date.now() - started < 30_000) {
    if (backend.exitCode !== null) throw new Error(`Isolated backend exited with code ${backend.exitCode}.`);
    try {
      const result = await fetch('http://127.0.0.1:4000/api/v1/catalog/scrap-types');
      if (result.ok) break;
    } catch { /* Wait for the loopback server. */ }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  const health = await fetch('http://127.0.0.1:4000/api/v1/catalog/scrap-types');
  if (!health.ok) throw new Error('Isolated backend did not become healthy.');
  console.log('ISOLATED_COLLECTION_ACCEPTANCE_READY backend=http://localhost:4000/api/v1 database=aslikaata_e2e');
  await new Promise((resolve) => backend.on('exit', resolve));
} finally {
  await shutdown();
}
