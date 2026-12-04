const { spawnSync, spawn } = require('node:child_process');
const { loadE2eEnv } = require('./e2e-safety.cjs');

loadE2eEnv();
const buildCommand = process.platform === 'win32' ? 'cmd.exe' : 'npm';
const buildArgs = process.platform === 'win32' ? ['/d', '/s', '/c', 'npm.cmd run build'] : ['run', 'build'];
if (process.env.E2E_SKIP_BUILD !== 'true') {
  const build = spawnSync(buildCommand, buildArgs, {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (build.status !== 0) process.exit(build.status || 1);
}
const server = spawn(process.execPath, ['dist/main.js'], { cwd: process.cwd(), env: process.env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code || 0));
