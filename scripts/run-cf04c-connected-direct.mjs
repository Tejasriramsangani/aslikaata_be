import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

if (process.env.RUN_CF04C_CONNECTED !== 'explicit-isolated-run' ||
  !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/cf04c_connected\?replicaSet=/.test(process.env.CF04C_MONGO_URI ?? '')) {
  throw new Error('Explicit opt-in and isolated loopback replica-set URI required');
}
const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = path.join(base, 'test', 'pickup-serviceability-mongo-connected.spec.ts');
const output = path.join(base, 'test', '.cf04c-connected-runtime.mjs');
let source = fs.readFileSync(input, 'utf8')
  .replace("from 'vitest'", "from '../scripts/cf04c-test-shim.mjs'")
  .replaceAll("from '../src/", "from '../dist/");
source += "\nimport { run as runConnected } from '../scripts/cf04c-test-shim.mjs';\nawait runConnected();\n";
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023,
  experimentalDecorators: true, emitDecoratorMetadata: true,
} }).outputText;
fs.writeFileSync(output, compiled);
await import(pathToFileURL(output).href);
