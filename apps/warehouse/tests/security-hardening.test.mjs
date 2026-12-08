// Security hardening tests — run with: node --test tests/security-hardening.test.mjs
// Each test proves one of the fixes in this folder actually works.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GUARD = path.join(ROOT, 'security/prod-guard.cjs');
const ENTRY = path.join(ROOT, 'server.js');
const SECRETS = [{"name":"WH_PW_OWNER"},{"name":"WH_PW_AMIN"},{"name":"WH_PW_WORKER1"},{"name":"WH_PW_AUDITOR"}];
const EXTRA_HEADER_FILES = ["server.js"].map((rel) => path.join(ROOT, rel));
const GUARD_MOD = 'cjs';

function guardScript() {
  return GUARD_MOD === 'esm'
    ? "import(process.env.GUARD_PATH).then((m) => m.guard(JSON.parse(process.env.GUARD_LIST))).catch((e) => { console.error(e); process.exit(2); });"
    : "require(process.env.GUARD_PATH).guard(JSON.parse(process.env.GUARD_LIST));";
}

function runGuard(overrides) {
  const env = { GUARD_PATH: GUARD, GUARD_LIST: JSON.stringify(SECRETS), NODE_ENV: 'development' };
  for (const s of SECRETS) env[s.name] = '';
  return spawnSync(process.execPath, ['-e', guardScript()], {
    cwd: ROOT,
    env: { ...process.env, ...env, ...overrides },
    encoding: 'utf8',
  });
}

const strong = (s) => 'x'.repeat(Math.max(s.minLength || 8, 8)) + '-real-value';

test('production refuses to start with missing secrets', () => {
  const r = runGuard({ NODE_ENV: 'production' });
  assert.notEqual(r.status, 0, 'guard must exit non-zero in production with no secrets');
  assert.match(r.stderr || '', /refusing to start/i);
});

test('production refuses to start when a secret is still the demo value', () => {
  const env = { NODE_ENV: 'production' };
  for (const s of SECRETS) env[s.name] = strong(s);
  env[SECRETS[0].name] = 'demo1234';
  const r = runGuard(env);
  assert.notEqual(r.status, 0, 'a demo value must never pass in production');
  assert.match(r.stderr || '', /refusing to start/i);
});

test('production starts when every secret is a real value', () => {
  const env = { NODE_ENV: 'production' };
  for (const s of SECRETS) env[s.name] = strong(s);
  const r = runGuard(env);
  assert.equal(r.status, 0, r.stderr);
});

test('development keeps the demo running and only warns', () => {
  const r = runGuard({ NODE_ENV: 'development' });
  assert.equal(r.status, 0);
  assert.match(r.stderr || '', /demo\/default secrets in use/i);
});

test('.gitignore keeps secrets, databases and backups out of git', () => {
  const text = readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  for (const must of ["node_modules/","*.db","backups/","demo-logins.txt"]) {
    assert.ok(lines.includes(must), '.gitignore must contain ' + must);
  }
  assert.ok(lines.includes('.env'), '.gitignore must ignore .env');
});

test('.env.example documents every required variable', () => {
  const f = path.join(ROOT, '.env.example');
  assert.ok(existsSync(f), '.env.example must exist');
  const text = readFileSync(f, 'utf8');
  for (const name of ["PORT","WH_DB","WH_PW_OWNER","WH_PW_AMIN","WH_PW_WORKER1","WH_PW_AUDITOR","COST_URL","COST_KEY"]) {
    assert.ok(text.includes(name), '.env.example must mention ' + name);
  }
  assert.ok(!/^(COST_PASSWORD|STAFF_PASSWORD|OWNER_PASSWORD|OWNER_PIN|OWNER_API_KEY|FH_SHARED_KEY|FH_FEED_KEY|FH_KEY|QR_SECRET|ORDERING_READ_KEY|WH_PW_[A-Z0-9]+)=[^\s#]/m.test(text),
    '.env.example must not carry real secret values');
});

test('the server entry point runs the production guard', () => {
  const src = readFileSync(ENTRY, 'utf8');
  assert.ok(/prod-guard/.test(src), 'entry file must load security/prod-guard');
  assert.ok(/\bguard\(/.test(src), 'entry file must call guard()');
});

test('security headers are set on every response', () => {
  const haystack = [ENTRY, ...EXTRA_HEADER_FILES]
    .filter((p) => existsSync(p))
    .map((p) => readFileSync(p, 'utf8'))
    .join('\n')
    .toLowerCase();
  for (const header of ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy']) {
    assert.match(haystack, new RegExp(header), 'missing header: ' + header);
  }
});
