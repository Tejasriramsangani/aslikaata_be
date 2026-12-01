const { spawnSync, spawn } = require('node:child_process');
const { loadE2eEnv } = require('./e2e-safety.cjs');

loadE2eEnv();
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const build = spawnSync(npm, ['run', 'build'], { cwd: process.cwd(), env: process.env, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status || 1);
const server = spawn(process.execPath, ['dist/main.js'], { cwd: process.cwd(), env: process.env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code || 0));
