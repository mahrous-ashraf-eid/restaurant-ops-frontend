// Cross-platform replacement for the old .sh test runners (works in cmd, PowerShell, Mac, Linux).
// Usage: node tests/run-with-server.mjs --port 4698 --env KEY=VALUE --env KEY2=V2 --server server.js --test tests/dayclose-test.mjs [--wait 3000]
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const a = process.argv.slice(2), get = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const envs = a.flatMap((x, i) => x === '--env' ? [a[i + 1]] : []);
const env = { ...process.env, PORT: get('port') || process.env.PORT || '' };
for (const kv of envs) { const j = kv.indexOf('='); env[kv.slice(0, j)] = kv.slice(j + 1); }
const server = get('server') || 'server.js', test = get('test');
if (!test) { console.error('need --test file'); process.exit(2); }
const srv = spawn(process.execPath, ['--no-warnings', server], { cwd: root, env, stdio: 'inherit' });
setTimeout(() => {
  const t = spawn(process.execPath, [test, ...(get('port') ? [] : [])], { cwd: root, env, stdio: 'inherit' });
  t.on('exit', code => { srv.kill(); process.exit(code || 0); });
}, Number(get('wait') || 3000));
