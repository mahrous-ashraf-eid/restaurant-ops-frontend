#!/usr/bin/env node
// v3.81: عقد HTTP لكل تطبيق من السبعة — مش الكاشير لوحده.
// (١) مسار فيه امتداد ومش موجود → 404، وممنوع 200 HTML (ده اللي كان بيخلي الشِل القديم يبان شغال وهو مكسور).
// (٢) ملف شِل حقيقي موجود → 200 ونوع محتواه JS/CSS فعلي، مش HTML بـ200.
// (٣) /build.json → JSON (404 JSON مقبول لو الشجرة مش مغلّفة، 200 HTML مرفوض).
// (٤) / → 200 HTML.
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const APPS = [[4600, 'hub'], [4601, 'cashier'], [4602, 'warehouse'], [4603, 'cost'], [4604, 'accounts'], [4605, 'owner'], [4606, 'taqum']];
function secrets() {
  const o = {};
  for (const l of fs.readFileSync(path.join(ROOT, 'data', '.secrets'), 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0) o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  return o;
}
function tok() {
  const sso = require(path.join(ROOT, 'shared', 'sso.cjs'));
  const st = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'auth-state.json'), 'utf8'));
  const u = st.users.owner;
  return sso.sign({ sub: u.id, u: 'owner', r: u.role, n: u.name, apps: u.apps, br: ['b1'], tv: u.tv || 0, exp: Date.now() + 3600e3, iat: Date.now() }, secrets().FH_SESSION_KEY);
}
const get = async (url, cookie) => {
  const r = await fetch(url, { headers: cookie ? { cookie } : {}, redirect: 'manual', signal: AbortSignal.timeout(6000) });
  const ct = String(r.headers.get('content-type') || '');
  const body = await r.text();
  return { status: r.status, ct, body };
};
(async () => {
  const T = tok();
  const rows = [];
  for (const [port, app] of APPS) {
    const base = `http://127.0.0.1:${port}`;
    const cookie = `fh_sess_${app}=${T}`;
    const fails = [];
    const homeR = await fetch(base + '/', { headers: { cookie }, signal: AbortSignal.timeout(6000) });
    const home = { status: homeR.status, ct: String(homeR.headers.get('content-type') || ''), body: await homeR.text() };
    if (home.status !== 200 || !home.ct.includes('text/html')) fails.push(`home ${home.status} ${home.ct}`);
    const miss = await get(base + '/__nope__/missing.js', cookie);
    if (miss.status !== 404 || miss.ct.includes('text/html')) fails.push(`404: ${miss.status} ${miss.ct}`);
    const bj = await get(base + '/build.json', cookie);
    if (bj.ct.includes('text/html')) fails.push(`build.json 200-html (${bj.status})`);
    const asset = (home.body.match(/(?:src|href)="(\/?(?:assets|static)\/[^"]+\.(?:js|css))"/) || [])[1] || null;
    if (asset) { const a = await get(base + (asset.startsWith('/') ? '' : '/') + asset, cookie); const want = /\.css$/.test(asset) ? 'css' : 'javascript'; if (a.status !== 200 || !a.ct.includes(want)) fails.push(`asset ${asset}: ${a.status} ${a.ct}`); }
    rows.push({ app, ok: fails.length === 0, asset: asset || '(none)', build_json: bj.status + ' ' + bj.ct.split(';')[0], fails });
  }
  const bad = rows.filter((r) => !r.ok);
  console.log(JSON.stringify({ ok: bad.length === 0, apps: rows.length, bad: bad.map((b) => ({ app: b.app, fails: b.fails })) }, null, 1));
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log(JSON.stringify({ ok: false, reason: 'crash', error: String(e && e.message).slice(0, 200) })); process.exit(2); });
