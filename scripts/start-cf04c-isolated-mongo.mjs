import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const root = process.env.CF04C_ISOLATED_ROOT;
const binary = process.env.MONGOMS_SYSTEM_BINARY;
if (!root || !binary || !fs.existsSync(binary) || !path.isAbsolute(root) ||
  !root.toLowerCase().startsWith('d:\\asli-kaata-testinfrastructure')) throw new Error('Existing isolated D: root and binary required');
const dbPath = path.join(root, `tmp-cf04c-connected-${process.pid}-${Date.now()}`);
fs.mkdirSync(dbPath, { recursive: true });
const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' }, instanceOpts: [{ dbPath }] });
console.log(`CF04C_MONGO_URI=${replSet.getUri('cf04c_connected')}`);
console.log(`CF04C_DB_PATH=${dbPath}`);
const stop = async () => { await replSet.stop(); process.exit(0); };
process.on('SIGINT', () => { void stop(); });
process.on('SIGTERM', () => { void stop(); });
await new Promise(() => {});
