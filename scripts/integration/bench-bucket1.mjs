import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient, ObjectId } from 'mongodb';
import jwt from 'jsonwebtoken';

const getFreePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

async function main() {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, name: 'rs0', storageEngine: 'wiredTiger' } });
  const uri = replSet.getUri('pickup_bench_e2e');
  const port = await getFreePort();
  const jwtSecret = 'bench-secret-key-at-least-32-chars-long';

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();

  const divisionId = new ObjectId();
  const custId = new ObjectId();
  const empUserId = new ObjectId();
  const empProfileId = new ObjectId();

  await db.collection('divisions').insertOne({ _id: divisionId, name: 'Vijayawada', city: 'Vijayawada', state: 'Andhra Pradesh', isActive: true });
  await db.collection('users').insertMany([
    { _id: custId, fullName: 'Bench Customer', mobile: '9000010001', roles: ['CUSTOMER'], isActive: true },
    { _id: empUserId, fullName: 'Bench Employee', mobile: '9000020001', roles: ['EMPLOYEE'], isActive: true },
  ]);
  await db.collection('employeeprofiles').insertOne({ _id: empProfileId, userId: empUserId, employeeCode: 'EMP-BENCH-1', fullName: 'Bench Employee', divisionId, status: 'APPROVED', onDuty: true });

  const mkToken = async (userId, roles) => {
    const sid = new ObjectId();
    await db.collection('sessions').insertOne({ _id: sid, userId: String(userId), role: roles[0], expiresAt: new Date(Date.now() + 3600_000), revokedAt: null });
    return jwt.sign({ sub: String(userId), roles, sid: String(sid), tokenVersion: 1 }, jwtSecret, { expiresIn: '1h' });
  };

  const custToken = await mkToken(custId, ['CUSTOMER']);
  const empToken = await mkToken(empUserId, ['EMPLOYEE']);

  const api = spawn('node', ['dist/main.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      MONGODB_URI: uri,
      JWT_SECRET: jwtSecret,
      JWT_REFRESH_SECRET: jwtSecret,
      SMS_PROVIDER: 'mock',
      REDIS_URL: '',
      DISABLE_REDIS: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const base = `http://127.0.0.1:${port}/api/v1`;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }

  const measure = async (name, url, token, samples = 20) => {
    const times = [];
    let failures = 0;
    for (let i = 0; i < samples; i++) {
      const t0 = performance.now();
      const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      await res.text();
      times.push(performance.now() - t0);
      if (!res.ok) failures++;
    }
    times.sort((a, b) => a - b);
    return {
      endpoint: name,
      samples,
      failures,
      p50Ms: Number(pct(times, 50).toFixed(2)),
      p95Ms: Number(pct(times, 95).toFixed(2)),
      maxMs: Number(times[times.length - 1].toFixed(2)),
    };
  };

  const results = [
    await measure('GET /health', `${base}/health`, null),
    await measure('GET /catalog/slots', `${base}/catalog/slots`, null),
    await measure('GET /catalog/weight-ranges', `${base}/catalog/weight-ranges`, null),
    await measure('GET /customer/addresses', `${base}/customer/addresses`, custToken),
    await measure('GET /customer/pickups', `${base}/customer/pickups`, custToken),
    await measure('GET /employee/pickups', `${base}/employee/pickups`, empToken),
  ];

  console.log(JSON.stringify({ environment: 'local-isolated-MongoMemoryReplSet', results }, null, 2));

  api.kill('SIGTERM');
  await client.close();
  await replSet.stop();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
