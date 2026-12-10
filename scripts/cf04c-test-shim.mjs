import assert from 'node:assert/strict';

const cases = [];
let setup;
let teardown;
export const describe = { skipIf: (skip) => (_name, register) => { if (!skip) register(); } };
export const beforeAll = (fn) => { setup = fn; };
export const afterAll = (fn) => { teardown = fn; };
export const it = (name, fn) => { cases.push({ name, fn }); };
export const vi = { fn: (fn) => fn };
export const expect = (actual, context) => ({
  toBe: (expected) => assert.strictEqual(actual, expected, context ?? ''),
  toEqual: (expected) => assert.deepStrictEqual(actual, expected, context ?? ''),
});
export async function run() {
  let failures = 0;
  try {
    await setup();
    for (const { name, fn } of cases) {
      try { await fn(); console.log(`PASS ${name}`); }
      catch (error) { failures++; console.error(`FAIL ${name}:`, error); }
    }
  } finally { await teardown?.(); }
  console.log(`CF04C_CONNECTED_RESULT passed=${cases.length - failures} failed=${failures}`);
  if (failures) process.exitCode = 1;
}
