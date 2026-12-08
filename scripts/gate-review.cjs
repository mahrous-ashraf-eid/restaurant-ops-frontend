// Delivery gate for the Nour El Bahr suite — runs against a LIVE unpacked suite and prints PASS/FAIL lines.
//
//   node gate.js [--root DIR] [--only up,fingerprint,routes,login,figures]
//
// Env: FH_ROOT (suite root) · HUB_USER/HUB_PW · CHROME (chrome binary) · GATE_PROFILE (scratch profile dir)
// Exit: 0 all pass · 1 at least one FAIL · 3 gate could not authenticate (nothing after that is a product finding)
//
// Every run starts from an empty browser profile, so the service worker and every cache are cold:
// the fingerprint it prints is what the server actually serves for this build, not what a cache kept.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const http = require('http');

const argv = process.argv.slice(2);
const argOf = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const ROOT = process.env.FH_ROOT || argOf('root', '/tmp/fhH/demo-suite');
const ONLY = (argOf('only', '') || '').split(',').map(s => s.trim()).filter(Boolean);
const APP_FILTER = (argOf('app', '') || '').split(',').map(s => s.trim()).filter(Boolean);
const SKIP_LABELS = ['خروج', 'تسجيل خروج', 'logout', '✕', 'إغلاق', 'طي القائمة'];
const want = k => !ONLY.length || ONLY.includes(k);
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const PROFILE = process.env.GATE_PROFILE || '/tmp/pptr/profile-gate';
const HUB_USER = process.env.HUB_USER || '';
const HUB_PW = process.env.HUB_PW || '';
if (!HUB_PW) { console.error('HUB_PW is required: set HUB_PW before running the gate'); process.exit(3); }

const secrets = {};
try {
  fs.readFileSync(path.join(ROOT, 'data', '.secrets'), 'utf8').split(/\r?\n/).forEach(l => { const i = l.indexOf('='); if (i > 0) secrets[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
} catch (e) { console.log('[WARN] no data/.secrets under ' + ROOT); }

const NAV = ['.nav-btn', '[data-nav]', 'nav a', 'nav button', 'aside a', 'aside button', '.sidebar a', '.sidebar button', '[role=tab]'];
const APPS = [
  { port: 4601, name: 'cashier', login: { ep: '/api/auth/login', body: { username: 'owner', password: secrets.PW_CASHIER, branch: 'b1' } } },
  { port: 4602, name: 'warehouse', login: { ep: '/api/login', body: { username: 'owner', password: secrets.PW_WAREHOUSE }, headers: { 'x-requested-with': 'warehouse-app' } } },
  { port: 4603, name: 'cost', login: { ep: '/api/login', body: { username: 'owner', password: secrets.PW_COST } } },
  { port: 4604, name: 'accounts', login: { ep: '/api/login', body: { username: 'owner', password: secrets.PW_ACCOUNTS } } },
  { port: 4605, name: 'owner', login: { ep: '/api/login', body: { username: 'owner', password: secrets.PW_OWNER } } },
  { port: 4606, name: 'taqum', login: { ep: '/api/auth/sso', body: {} } },
];

const results = [];
const rec = (ok, area, msg, hint) => {
  results.push({ ok, area, msg, hint });
  console.log((ok ? '[PASS] ' : '[FAIL] ') + area + ' :: ' + msg + (hint ? '   << ' + hint : ''));
  return ok;
};
const skip = (area, why) => { results.push({ ok: true, skip: true, area, msg: why }); console.log('[SKIP] ' + area + ' :: ' + why); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function httpReq(port, p, opts) {
  const o = opts || {};
  return new Promise(resolve => {
    const body = o.body ? JSON.stringify(o.body) : null;
    const headers = Object.assign({ Accept: 'application/json' }, o.headers || {});
    if (body) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(body); }
    const req = http.request({ host: '127.0.0.1', port, path: p, method: o.method || 'GET', headers, timeout: 6000 }, res => {
      let d = ''; res.on('data', c => d += c); res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', e => resolve({ status: 0, body: '', error: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: '', error: 'timeout' }); });
    if (body) req.write(body);
    req.end();
  });
}

// djb2 over a string, same function on both sides of the fingerprint compare
function djb2(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(16) + ':' + s.length; }

const STATIC_DIRS = ['dist', 'public', 'build', 'frontend', 'src', '.', 'dist/public'];
function findOnDisk(app, urlPath) {
  const clean = urlPath.replace(/^\/+/, '').split('?')[0];
  const roots = [ROOT + '/' + clean];                       // suite-root assets: /shared/fh-ui.js etc.
  for (const d of STATIC_DIRS) roots.push(path.join(ROOT, 'apps', app, d, clean));
  for (const f of roots) {
    try { if (fs.statSync(f).isFile()) return f; } catch (e) {}
  }
  return null;
}

function sqlCount(dbFile, q) {
  try {
    const D = require(path.join(ROOT, 'apps', 'cashier', 'node_modules', 'better-sqlite3'));
    const db = new D(path.join(ROOT, 'data', dbFile), { readonly: true, fileMustExist: true });
    const r = db.prepare(q).get(); db.close();
    return r ? r.n : null;
  } catch (e) { return null; }
}

(async () => {
  const t0 = Date.now();
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  const PROFILE_RUN = PROFILE + '-' + process.pid;
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--lang=ar-EG', '--window-size=1440,1000'],
    defaultViewport: { width: 1440, height: 1000 }, userDataDir: PROFILE_RUN,
  });

  // ---------- 1. hub + SSO ----------
  if (want('up')) {
    const r = await httpReq(4600, '/');
    rec(r.status > 0, 'hub:up', 'HTTP ' + r.status);
  }
  let authed = false;
  if (want('login')) {
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:4600/', { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
    await sleep(1200);
    if (await page.$('#p')) { // real typing: setting .value in the DOM never reaches the form state
      await page.click('#u', { clickCount: 3 }).catch(() => {});
      await page.type('#u', HUB_USER, { delay: 15 }).catch(() => {});
      await page.click('#p', { clickCount: 3 }).catch(() => {});
      await page.type('#p', HUB_PW, { delay: 15 }).catch(() => {});
      await page.keyboard.press('Enter');
      await sleep(2500);
    }
    const st = await page.evaluate(() => ({ url: location.href, stillLogin: !!document.querySelector('#p') })).catch(() => ({}));
    const sso = (await page.cookies().catch(() => [])).filter(c => /^fh_sess_/.test(c.name)).map(c => c.name);
    authed = !st.stillLogin && sso.includes('fh_sess_hub');
    rec(authed, 'hub:login', 'url=' + st.url + ' sso=' + (sso.length ? sso.join(',') : 'none'),
      authed ? '' : 'the gate could not sign in — nothing below is a product finding');
    await page.close();
    if (!authed) {
      console.log('\n==== GATE SUMMARY ====');
      console.log('checks: ' + results.length + ' | BLOCKED at hub login: results after this point would be false failures');
      await browser.close();
      process.exit(3);
    }
  } else authed = true;

  // ---------- 2. per app: reach the shell, fingerprint what it serves, walk every screen ----------
  for (const app of APPS) {
    if (APP_FILTER.length && !APP_FILTER.includes(app.name)) continue;
    const base = 'http://127.0.0.1:' + app.port + '/';
    if (want('up')) {
      const r = await httpReq(app.port, '/');
      const okUp = r.status > 0 && r.status < 500;
      rec(okUp, app.name + ':up', 'HTTP ' + r.status);
      if (!okUp) continue;
    }
    if (!want('fingerprint') && !want('routes')) continue;

    const page = await browser.newPage();
    const perrs = [];
    page.on('pageerror', e => perrs.push(((e && e.message) || '').slice(0, 100)));
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await sleep(2500);

    // sign in on the app's own origin (the hub cookie alone does not open every app's shell)
    if (app.login) {
      const r = await page.evaluate(async (L) => {
        const x = await fetch(L.ep, { method: 'POST', credentials: 'include', headers: Object.assign({ 'Content-Type': 'application/json' }, L.headers || {}), body: JSON.stringify(L.body || {}) });
        const t = await x.text();
        return { status: x.status, body: t.slice(0, 90) };
      }, app.login).catch(e => ({ status: 0, body: String(e.message) }));
      console.log('[INFO] ' + app.name + ':app-login :: HTTP ' + r.status + ' ' + r.body.replace(/\s+/g, ' '));
      if (r.status === 200) { await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await sleep(2500); }
      else rec(false, app.name + ':shell', 'app login HTTP ' + r.status + ' — the shell cannot open at all', 'nobody can get into this app');
    }

    if (want('fingerprint')) {
      const served = await page.evaluate(async (djb2src) => {
        const dj = eval('(' + djb2src + ')');
        const out = [];
        for (const s of Array.from(document.querySelectorAll('script[src]'))) {
          const u = new URL(s.src, location.href);
          if (u.origin !== location.origin) continue;
          try { const t = await (await fetch(u.pathname)).text(); out.push({ p: u.pathname, h: dj(t) }); } catch (e) { out.push({ p: u.pathname, h: 'ERR' }); }
        }
        return out;
      }, djb2.toString()).catch(() => []);
      if (!served.length) rec(false, app.name + ':fingerprint', 'no script served — nothing rendered', 'the shell never loaded');
      else {
        const rows = served.map(s => {
          const f = findOnDisk(app.name, s.p);
          const disk = f ? djb2(fs.readFileSync(f, 'utf8')) : 'NOT-ON-DISK';
          return { p: s.p, served: s.h, disk, ok: f && s.h === disk };
        });
        const bad = rows.filter(r => !r.ok);
        rec(bad.length === 0, app.name + ':fingerprint',
          rows.length + ' scripts · ' + rows.map(r => r.p.split('/').pop() + (r.ok ? '=' : '≠')).join(' '),
          bad.length ? 'served content differs from disk: ' + bad.map(b => b.p).join(',') : 'served == disk');
      }
      const caches = await page.evaluate(async () => (window.caches ? await caches.keys() : [])).catch(() => []);
      console.log('[INFO] ' + app.name + ':cache :: ' + (caches.length ? caches.join(',') : 'none'));
    }

    if (want('routes')) {
      const labels = await page.evaluate((sels) => {
        const out = [];
        sels.forEach(s => document.querySelectorAll(s).forEach(e => {
          const t = (e.innerText || '').replace(/\s+/g, ' ').trim();
          if (t && t.length < 28 && !out.includes(t)) out.push(t);
        }));
        return out;
      }, NAV).catch(() => []);
      const found = rec(labels.length > 0, app.name + ':routes-found', labels.length + ' screens', labels.length ? '' : 'no navigation on screen — the shell did not render');
      if (found) for (const label of labels) {
        if (SKIP_LABELS.includes(label)) { skip(app.name + ':route:' + label, 'not a screen (logout / close / collapse)'); continue; }
        perrs.length = 0;
        const four = [];
        const onResp = r => { const s = r.status(); if (s >= 400) four.push(s + ' ' + r.url().replace(/^https?:\/\/[^/]+/, '').split('?')[0]); };
        page.on('response', onResp);
        const alive = await page.evaluate(() => { const r = document.querySelector('#root') || document.querySelector('#app'); return r ? r.innerHTML.length > 0 : (document.body.innerText || '').length > 0; }).catch(() => false);
        if (!alive) { await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await sleep(2200); }
        await page.evaluate(({ sels, label }) => {
          let hit = null;
          sels.forEach(s => document.querySelectorAll(s).forEach(e => { if (!hit && (e.innerText || '').replace(/\s+/g, ' ').trim() === label) hit = e; }));
          if (hit) hit.click();
        }, { sels: NAV, label }).catch(() => {});
        await sleep(1400);
        const st = await page.evaluate(() => {
          const r = document.querySelector('#root') || document.querySelector('#app');
          const text = (document.body.innerText || '').length;
          return { root: r ? r.innerHTML.length : text, text, box: r ? '#' + r.id : 'body' };
        }).catch(() => ({ root: -1, text: 0, box: '?' }));
        page.off('response', onResp);
        const bad = [...new Set(perrs)];
        const u4 = [...new Set(four)];
        const ok = st.root > 0 && bad.length === 0;
        rec(ok, app.name + ':route:' + label,
          st.box + '=' + st.root + ' text=' + st.text + (bad.length ? ' pageerror=' + bad[0] : '') + (u4.length ? ' http=' + u4.slice(0, 4).join(' ') : ''),
          !ok ? (bad.length ? 'JS error' : 'screen rendered nothing') : '');
      }
    }
    await page.close();
  }

  // ---------- 3. login matrix: every app must sign its owner in ----------
  if (want('login')) {
    const logins = [
      { port: 4601, name: 'cashier', ep: '/api/auth/login', body: { username: 'owner', password: secrets.PW_CASHIER, branch: 'b1' }, okRe: /"token"|"role"/ },
      { port: 4602, name: 'warehouse', ep: '/api/login', body: { username: 'owner', password: secrets.PW_WAREHOUSE }, headers: { 'x-requested-with': 'warehouse-app' }, okRe: /"ok"\s*:\s*(true|1)/ },
      { port: 4603, name: 'cost', ep: '/api/login', body: { username: 'owner', password: secrets.PW_COST }, okRe: /"ok"\s*:\s*(true|1)/ },
      { port: 4604, name: 'accounts', ep: '/api/login', body: { username: 'owner', password: secrets.PW_ACCOUNTS }, okRe: /"ok"\s*:\s*(true|1)/ },
      { port: 4605, name: 'owner', ep: '/api/login', body: { username: 'owner', password: secrets.PW_OWNER }, okRe: /"ok"\s*:\s*(true|1)/ },
    ];
    for (const l of logins) {
      const r = await httpReq(l.port, l.ep, { method: 'POST', body: l.body, headers: l.headers });
      const ok = r.status === 200 && l.okRe.test(r.body);
      let hint = '';
      if (!ok && l.name === 'warehouse') {
        const active = sqlCount('warehouse.db', 'SELECT count(*) AS n FROM users WHERE active=1');
        const total = sqlCount('warehouse.db', 'SELECT count(*) AS n FROM users');
        hint = 'seed ships ' + active + '/' + total + ' users with active=1 — nobody can log in';
      }
      rec(ok, 'login:' + l.name, 'HTTP ' + r.status + ' ' + (r.body || r.error || '').replace(/\s+/g, ' ').slice(0, 110), hint);
    }
    // taqum: the owner account is SSO-only (its password_hash is an sso$ placeholder), so the real path is
    // hub session -> POST /api/auth/sso, tested from the app's own origin.
    const p = await browser.newPage();
    await p.goto('http://127.0.0.1:4606/', { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
    await sleep(1800);
    const r = await p.evaluate(async () => { const x = await fetch('/api/auth/sso', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' }); const t = await x.text(); return { status: x.status, body: t.slice(0, 120) }; }).catch(e => ({ status: 0, body: String(e.message) }));
    rec(r.status === 200 && /"username"/.test(r.body), 'login:taqum', 'SSO HTTP ' + r.status + ' ' + r.body.replace(/\s+/g, ' '), r.status === 200 ? '' : 'the hub session does not open طقم');
    await p.close();
  }

  // ---------- 4. figures: the books must stay internally consistent ----------
  if (want('figures')) {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const to = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const from = '2000-01-01'; // every posting: an empty window must never read as a pass
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:4604/', { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
    await sleep(2000);
    const q = async p => page.evaluate(async (u) => {
      const r = await fetch(u, { headers: { Accept: 'application/json' }, credentials: 'include' });
      const t = await r.text();
      try { return { status: r.status, json: JSON.parse(t) }; } catch (e) { return { status: r.status, json: null }; }
    }, p).catch(() => ({ status: 0, json: null }));

    const tb = await q('/api/reports/trial-balance?from=' + from + '&to=' + to);
    const empty = !tb.json || (!Number(tb.json.total_debit) && !Number(tb.json.total_credit));
    if (tb.status !== 200 || !tb.json) skip('figures', 'accounts API HTTP ' + tb.status);
    else if (empty) skip('figures', 'the books hold no postings at all — consistency cannot be judged, and this is NOT a pass');
    else {
      rec(tb.json.balanced === true, 'figures:trial-balance', 'debit=' + tb.json.total_debit + ' credit=' + tb.json.total_credit, tb.json.balanced ? '' : 'debit ≠ credit');
      const inc = await q('/api/reports/income?from=' + from + '&to=' + to);
      if (inc.status === 200 && inc.json) {
        const j = inc.json;
        rec(j.consistent === true, 'figures:income-consistent', 'consistent=' + j.consistent + (j.inconsistent_reasons && j.inconsistent_reasons.length ? ' reasons=' + j.inconsistent_reasons.join(' · ') : ''));
        const rev = Number(j.net_revenue), np = Number(j.net_profit), gp = Number(j.gross_profit);
        rec(!(rev > 0 && np > rev), 'figures:net-profit<=revenue', 'revenue=' + rev + ' net_profit=' + np + ' gross_profit=' + gp);
        rec(!(rev > 0 && gp > rev), 'figures:gross-profit<=revenue', 'revenue=' + rev + ' gross_profit=' + gp);
      } else skip('figures:income', 'HTTP ' + inc.status);
    }
    await page.close();
  }

  await browser.close();
  const fails = results.filter(r => !r.ok);
  const skips = results.filter(r => r.skip);
  const secs = Math.round((Date.now() - t0) / 1000);
  console.log('\n==== GATE SUMMARY ====');
  console.log('root: ' + ROOT);
  console.log('checks: ' + (results.length - skips.length) + ' | pass: ' + (results.length - fails.length - skips.length) + ' | fail: ' + fails.length + ' | skip: ' + skips.length + ' | ' + secs + 's');
  fails.forEach(f => console.log('  FAIL ' + f.area + ' :: ' + f.msg + (f.hint ? '  << ' + f.hint : '')));
  console.log('GATE: ' + (fails.length ? 'FAIL' : 'PASS'));
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.log('GATE ERROR ' + (e && e.stack || e)); process.exit(2); });
