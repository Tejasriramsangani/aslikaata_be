import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';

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

function findSchemaFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...findSchemaFiles(full));
    else if (entry.name.endsWith('.schema.js')) results.push(full);
  }
  return results;
}

function normalizeKey(key) {
  return JSON.stringify(Object.entries(key));
}

function getRegisteredModelNames(distDir) {
  const names = new Set();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.module.js')) {
        const txt = fs.readFileSync(p, 'utf8');
        for (const m of txt.matchAll(/name:\s*([A-Za-z0-9_]+)\.name/g)) {
          names.add(m[1]);
        }
      }
    }
  };
  walk(distDir);
  return names;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const uriArg = process.argv.find((a) => a.startsWith('--uri='));
  loadMigrationEnv();
  const targetUri = uriArg ? uriArg.slice('--uri='.length) : process.env.MIGRATION_TARGET_URI;
  if (!targetUri) throw new Error('MIGRATION_TARGET_URI is required.');

  const distDir = path.resolve(process.cwd(), 'dist');
  const registeredNames = getRegisteredModelNames(distDir);
  const schemaFiles = findSchemaFiles(distDir);
  for (const file of schemaFiles) {
    const mod = await import(pathToFileURL(file).href);
    for (const [exportName, val] of Object.entries(mod)) {
      if (val && typeof val === 'object' && typeof val.indexes === 'function' && val.obj) {
        const modelName = exportName.replace(/Schema$/, '');
        if (registeredNames.has(modelName) && !mongoose.models[modelName]) {
          mongoose.model(modelName, val);
        }
      }
    }
  }

  await mongoose.connect(targetUri, { autoIndex: false, autoCreate: false });
  try {
    const db = mongoose.connection.db;
    if (db.databaseName !== 'aslikaata_production') {
      throw new Error(`Refusing to run against unexpected database: ${db.databaseName}`);
    }

    const existingCols = new Set((await db.listCollections().toArray()).map((c) => c.name));
    const report = {
      mode: apply ? 'APPLY' : 'DRY_RUN',
      database: db.databaseName,
      modelsInspected: Object.keys(mongoose.models).length,
      missingCount: 0,
      createdCount: 0,
      conflictCount: 0,
      conflicts: [],
      missingByCollection: {},
    };

    const seenRequired = new Set();
    for (const model of Object.values(mongoose.models)) {
      const colName = model.collection.name;
      const required = model.schema.indexes();
      if (required.length === 0) continue;

      const existing = existingCols.has(colName)
        ? await db.collection(colName).indexes()
        : [];
      const existingByKey = new Map(existing.map((i) => [normalizeKey(i.key), i]));

      for (const [spec, opts] of required) {
        const keyStr = normalizeKey(spec);
        const dedupeKey = `${colName}:${keyStr}`;
        if (seenRequired.has(dedupeKey)) continue;
        seenRequired.add(dedupeKey);
        const match = existingByKey.get(keyStr);
        if (!match) {
          report.missingCount++;
          report.missingByCollection[colName] = (report.missingByCollection[colName] || 0) + 1;
          if (apply) {
            const createOpts = { ...opts };
            delete createOpts.background;
            await db.collection(colName).createIndex(spec, createOpts);
            report.createdCount++;
          }
        } else {
          const reqUnique = Boolean(opts?.unique);
          const extUnique = Boolean(match.unique);
          const reqTtl = opts?.expireAfterSeconds;
          const extTtl = match.expireAfterSeconds;
          const reqPartial = opts?.partialFilterExpression ? JSON.stringify(opts.partialFilterExpression) : null;
          const extPartial = match.partialFilterExpression ? JSON.stringify(match.partialFilterExpression) : null;
          if (reqUnique !== extUnique || reqTtl !== extTtl || reqPartial !== extPartial) {
            report.conflictCount++;
            report.conflicts.push({ collection: colName, key: spec, existing: match.name });
          }
        }
      }
    }

    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('INDEX_INIT_ERROR:', err.message);
  process.exit(1);
});
