#!/usr/bin/env node
/**
 * e2e-golden — بوابة التسليم.
 * نسخة واحدة لازم تمشي يوم شغل كامل، والأرقام تتفق بين التطبيقات.
 * قراءة بس. الخروج بكود غير صفر لو أي خطوة فشلت.
 *
 *   node scripts/e2e-golden.cjs [--day YYYY-MM-DD] [--branch b1] [--json]
 *   node scripts/e2e-golden.cjs --break=2      # اختبار سلبي: اكسر شرط الخطوة ٢ واتأكد إنها بتفشل
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const { execFileSync } = require('node:child_process');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const BREAK = Number((argv.find((a) => a.startsWith('--break=')) || '').split('=')[1] || 0);
const DAY = arg('day', new Date().toLocaleDateString('sv'));
const BRANCH = arg('branch', 'b1');
const JSON_OUT = argv.includes('--json');
const APPS = [['hub', 4600], ['cashier', 4601], ['warehouse', 4602], ['cost', 4603], ['accounts', 4604], ['owner', 4605], ['taqum', 4606]];
const results = [];
let failed = 0;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
function step(name, ok, detail) { results.push({ step: name, ok: !!ok, detail }); if (!ok) failed++; }
const secrets = fs.readFileSync(path.join(ROOT, 'data/.secrets'), 'utf8');
const secret = (k) => (secrets.split('\n').find((l) => l.startsWith(k + '=')) || '').split('=').slice(1).join('=').trim();
const openDb = (rel) => new DatabaseSync(path.join(ROOT, rel), { readOnly: true });
const nextDay = (d) => new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);

async function main() {
  // 1) كل التطبيقات حيّة
  const health = [];
  for (const [name, port] of APPS) {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(4000) }); health.push({ name, status: r.status }); }
    catch (e) { health.push({ name, status: 0, error: String(e.message || e).slice(0, 80) }); }
  }
  step('1. كل التطبيقات بترد', BREAK === 1 ? false : health.every((h) => h.status === 200), health);

  // 2) نفس رقم اليوم في التلات تطبيقات
  const cashier = openDb('data/cashier.db');
  // v3.77: الديمو بيتستثنى **صريح** في كل رقم. قبل كده البوابة كانت بتجمع طلبات العرض مع الحقيقي
  // (21,360 داتا عرض) وتقارنها بالحسابات — بوابة بتخلط عرض بحقيقي = بوابة كدّابة.
  const paid = cashier.prepare(`SELECT COALESCE(SUM(total),0) s, COUNT(*) n FROM orders
    WHERE branch=? AND status IN ('paid','partially_returned','returned') AND paid_at>=? AND paid_at<?
      AND coalesce(demo,0)=0 AND coalesce(seeded,0)=0`).get(BRANCH, DAY + ' 00:00:00', nextDay(DAY) + ' 00:00:00');
  const demoPaid = cashier.prepare(`SELECT COALESCE(SUM(total),0) s, COUNT(*) n FROM orders
    WHERE branch=? AND status IN ('paid','partially_returned','returned') AND paid_at>=? AND paid_at<?
      AND (coalesce(demo,0)=1 OR coalesce(seeded,0)=1)`).get(BRANCH, DAY + ' 00:00:00', nextDay(DAY) + ' 00:00:00');
  const ret = cashier.prepare(`SELECT COALESCE(SUM(r.amount),0) s FROM returns r JOIN orders o ON o.id=r.order_id
    WHERE o.branch=? AND r.created_at>=? AND r.created_at<? AND coalesce(o.demo,0)=0`).get(BRANCH, DAY + ' 00:00:00', nextDay(DAY) + ' 00:00:00');
  let cashierNet = round2(paid.s - ret.s);

  const accounts = openDb('data/accounts.db');
  const accRev = accounts.prepare(`SELECT COALESCE(SUM(l.credit),0)-COALESCE(SUM(l.debit),0) s
    FROM lines l JOIN journals j ON j.id=l.journal_id WHERE j.day=? AND l.account LIKE '4%'
      AND coalesce(j.event_id,'') NOT LIKE 'seed-%'`).get(DAY);
  const accountsNet = round2(accRev.s);
  const accOrphans = accounts.prepare(`SELECT COUNT(*) c FROM journals WHERE day=? AND source='cashier'`).get(DAY).c;

  let costToday = null, coverage = null, costErr = null;
  try {
    const r = await fetch(`http://127.0.0.1:4603/api/summary?days=7&day=${encodeURIComponent(DAY)}&branch=${encodeURIComponent(BRANCH)}`, { headers: { 'x-fh-key': secret('FH_SHARED_KEY') }, signal: AbortSignal.timeout(6000) });
    const j = await r.json();
    // v3.77: البوابة لازم تتأكد إن اللي رجع هو اليوم اللي بتختبره. قبل كده كانت بتاخد رقم «النهاردة»
    // عند التكاليف وتسجّله على إنه رقم اليوم المطلوب — بوابة بتفشل بسبب غلط أسوأ من مفيش بوابة.
    const gotDay = j && j.today && j.today.date;
    if (!r.ok) costErr = j && j.error;
    else if (gotDay !== DAY) costErr = `cost /api/summary رجّع يوم ${gotDay || '—'} بدل ${DAY}`;
    else { costToday = round2(j.today && j.today.revenue); coverage = j.cogs_coverage || null; }
  } catch (e) { costErr = String(e.message || e).slice(0, 120); }

  if (BREAK === 2) cashierNet = round2(cashierNet + 100);
  const sameNumbers = costToday !== null && Math.abs(cashierNet - costToday) <= 0.5 && Math.abs(cashierNet - accountsNet) <= 0.5;
  step('2. التطبيقات التلاتة بتقول نفس رقم اليوم', sameNumbers,
    { day: DAY, branch: BRANCH, cashier_net: cashierNet, cashier_orders: paid.n, demo_excluded: { orders: demoPaid.n, total: round2(demoPaid.s) }, cost_today: costToday, accounts_net: accountsNet, accounts_cashier_journals: accOrphans, cost_error: costErr });

  // 3) تغطية التكلفة: لازم تكون معروفة، ولو ناقصة لازم تكون معلنة
  let covKnown = coverage && (coverage.pct != null || coverage.pct_known != null);
  let covComplete = coverage && coverage.pct != null && coverage.pct >= 1;
  if (BREAK === 3) { covKnown = false; covComplete = false; }
  const covPct = coverage ? (coverage.pct != null ? coverage.pct : coverage.pct_known) : null;
  const declared = coverage ? (covComplete ? true : coverage.complete === false) : false;
  step('3. تغطية التكلفة معروفة ومعلنة', !!covKnown && declared,
    { coverage_pct: covPct, complete: covComplete, declared_incomplete: coverage ? coverage.complete === false : null, unmapped_item_count: coverage && coverage.unmapped_item_count });

  // 4) التقفيلة: يوم فيه مبيعات لازم يكون له تقفيلة، والفرق = مجموع فروق الورديات المعدودة
  const dc = cashier.prepare(`SELECT id, seq, z FROM day_closes WHERE branch=? AND date=? ORDER BY seq DESC LIMIT 1`).get(BRANCH, DAY);
  const z = dc ? JSON.parse(dc.z) : null;
  let step4ok, step4detail;
  if (!z) {
    step4ok = paid.n === 0;
    step4detail = { close: 'none', cashier_orders: paid.n, note: paid.n ? 'فيه مبيعات ومفيش تقفيلة' : 'يوم من غير مبيعات ومن غير تقفيلة' };
  } else {
    const counted = (z.shifts || []).filter((s) => s.closing_cash != null && s.status === 'closed');
    const uncounted = (z.shifts || []).filter((s) => s.status === 'closed' && s.closing_cash == null);
    const expectedVar = round2(counted.reduce((a, s) => a + (Number(s.difference) || 0), 0));
    step4ok = Math.abs(round2(z.cash_variance) - expectedVar) <= 0.01;
    if (BREAK === 4) step4ok = false;
    step4detail = { seq: dc.seq, cash_variance: z.cash_variance, expected_from_counted_shifts: expectedVar, counted_shifts: counted.length, uncounted_shifts: uncounted.length };
  }
  step('4. فرق الخزنة = مجموع فروق الورديات المعدودة', step4ok, step4detail);

  // 5) الـoutbox: مفيش حدث فلوس عالق
  const pend = cashier.prepare('SELECT COUNT(*) c, COALESCE(SUM(CASE WHEN COALESCE(perm_failed,0)=1 THEN 1 ELSE 0 END),0) f FROM fh_events WHERE sent=0').get();
  const pendCount = BREAK === 5 ? pend.c + 1 : pend.c;
  step('5. مفيش حدث فلوس عالق في الـoutbox', pendCount === 0, { pending: pendCount, failed_permanent: pend.f });

  // 6) عدّاد الفشل شغال في كل تطبيق
  const fails = [];
  for (const [name, port] of APPS.slice(1)) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/failures?minutes=60`, { headers: { 'x-fh-service': secret('FH_SESSION_KEY') }, signal: AbortSignal.timeout(4000) });
      fails.push({ name, status: r.status, count: r.ok ? ((await r.json()).count || 0) : null });
    } catch (e) { fails.push({ name, status: 0 }); }
  }
  let step6ok = fails.every((f) => f.status === 200);
  if (BREAK === 6) step6ok = false;
  step('6. عدّاد الفشل شغال في كل تطبيق', step6ok, fails);

  // 7) «مبيعات التقويم النهاردة» على الشاشة = مجموع فواتير اليوم من القاعدة
  //    (الكارت ده كان بيحسب «من آخر قفل» فبيطلع صفر بعد قفل اليوم — الليبل والحساب كانوا حاجتين)
  let homeSales = null, homeErr = null, ssoCookie = null;
  try {
    const st = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/auth-state.json'), 'utf8'));
    const live = st.users && st.users.owner;
    const urow = cashier.prepare("SELECT id, username FROM users WHERE lower(username)='owner' LIMIT 1").get();
    const sso = require(path.join(ROOT, 'shared/sso.cjs'));
    const ssoTok = sso.sign({ sub: urow.id, u: 'owner', r: live.role, n: live.name, apps: live.apps,
      br: (live.branches && live.branches.length) ? live.branches : [BRANCH], tv: live.tv || 0, exp: Date.now() + 3600e3, iat: Date.now() }, secret('FH_SESSION_KEY'));
    ssoCookie = `fh_sess_cashier=${ssoTok}`;
    const lr = await fetch('http://127.0.0.1:4601/api/auth/sso', { method: 'POST', headers: { cookie: `fh_sess_cashier=${ssoTok}`, 'content-type': 'application/json' }, body: JSON.stringify({ app: 'cashier' }), signal: AbortSignal.timeout(6000) });
    const lj = await lr.json();
    if (!lr.ok || !lj.token) homeErr = 'sso: ' + (lj && lj.error || lr.status);
    else {
      const hr = await fetch('http://127.0.0.1:4601/api/home/summary', { headers: { authorization: 'Bearer ' + lj.token, cookie: `fh_sess_cashier=${ssoTok}` }, signal: AbortSignal.timeout(6000) });
      const hj = await hr.json();
      if (!hr.ok) homeErr = 'home/summary: ' + (hj && hj.error || hr.status);
      else homeSales = round2(hj.today_sales);
    }
  } catch (e) { homeErr = String(e.message || e).slice(0, 120); }
  const calDb = round2(paid.s);
  let step7ok = homeSales !== null && Math.abs(homeSales - calDb) <= 0.5;
  if (BREAK === 7) step7ok = false;
  step('7. مبيعات التقويم النهاردة = مجموع فواتير اليوم', step7ok,
    { day: DAY, home_today_sales: homeSales, db_paid_total: calDb, error: homeErr });

  // 8) تقرير الحسابات متسق: الربح ≤ الإيراد والنسبة بين 0 و100
  let accRep = null, accRepErr = null;
  try {
    const st8 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/auth-state.json'), 'utf8'));
    const live8 = st8.users && st8.users.owner;
    const sso8 = require(path.join(ROOT, 'shared/sso.cjs'));
    const tok8 = sso8.sign({ sub: live8.id, u: 'owner', r: live8.role, n: live8.name, apps: live8.apps, br: [BRANCH], tv: live8.tv || 0, exp: Date.now() + 3600e3, iat: Date.now() }, secret('FH_SESSION_KEY'));
    // الحسابات بتفتح جلسة محلية من كوكي الـSSO عند /__fh_login — بنعمل نفس الخطوة بدل ما نفترض.
    let accCookie = `fh_sess_accounts=${tok8}`;
    try {
      const lr8 = await fetch('http://127.0.0.1:4604/__fh_login', { headers: { cookie: accCookie }, redirect: 'manual', signal: AbortSignal.timeout(6000) });
      const sc = (lr8.headers.getSetCookie ? lr8.headers.getSetCookie() : [lr8.headers.get('set-cookie') || '']).filter(Boolean);
      if (sc.length) accCookie = sc.map((c) => String(c).split(';')[0]).join('; ');
    } catch (e) { /* fall back to the SSO cookie */ }
    const r8 = await fetch(`http://127.0.0.1:4604/api/report-check?day=${encodeURIComponent(DAY)}&real=1`, { headers: { 'x-fh-key': secret('ACC_FEED_KEY') || secret('FH_SHARED_KEY') }, signal: AbortSignal.timeout(6000) });
    const j8 = await r8.json();
    if (!r8.ok) accRepErr = j8 && (j8.error || r8.status);
    else accRep = j8 || null;
  } catch (e) { accRepErr = String(e.message || e).slice(0, 120); }
  let step8ok = !!accRep && accRep.consistent !== false
    && (Number(accRep.net_revenue) <= 0 || Number(accRep.net_profit) <= Number(accRep.net_revenue))
    && (accRep.ratios == null || accRep.ratios.net_margin_pct == null || (accRep.ratios.net_margin_pct >= 0 && accRep.ratios.net_margin_pct < 100));
  if (BREAK === 8) step8ok = false;
  step('8. تقرير الحسابات متسق (الربح ≤ الإيراد، النسبة 0..100)', step8ok,
    { net_revenue: accRep && accRep.net_revenue, net_profit: accRep && accRep.net_profit, cash_difference: accRep && accRep.cash_difference, consistent: accRep && accRep.consistent, reasons: accRep && accRep.inconsistent_reasons, error: accRepErr });

  // 9) التحقق على الأرتيفاكت مش على الشجرة (v3.81): بنفتح الـzip اللي اتولّد فعلًا
  //    ونقرا build.json وsw.js من جواه ونقارنهم بالبصمة اللي طلعت من التغليف.
  //    مفيش zip = الخطوة بتفشل برسالة صريحة (شغّلني بعد التغليف)، مش تعدّي بالسكوت.
  let shell = null, shellErr = null;
  try {
    const zipPath = process.env.FH_ZIP || (() => {
      const dirs = ['/downloads', path.resolve(ROOT, '..')];
      let best = null, bestT = 0;
      for (const d of dirs) {
        if (!fs.existsSync(d)) continue;
        for (const f of fs.readdirSync(d)) {
          if (!f.endsWith('.zip')) continue;
          const full = path.join(d, f), t = fs.statSync(full).mtimeMs;
          if (t > bestT) { bestT = t; best = full; }
        }
      }
      return best;
    })();
    if (!zipPath) { shellErr = 'مفيش zip — خطوة ٩ بتفحص الأرتيفاكت، شغّل scripts/package.cjs الأول'; }
    else {
      const raw = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'verify-artifact.cjs'), zipPath], { encoding: 'utf8', timeout: 120000 });
      shell = JSON.parse(raw);
      shell.zip = path.basename(zipPath);
      if (!shell.ok) shellErr = 'الأرتيفاكت مش متسق: ' + (shell.problems || []).join(' · ');
    }
  } catch (e) {
    try { shell = JSON.parse(String(e.stdout || '')); } catch (_) { shell = null; }
    shellErr = String((e && e.message) || e).slice(0, 160);
  }
  let step9ok = !!(shell && shell.ok === true) && !shellErr;
  if (BREAK === 9) step9ok = false;
  step('9. الأرتيفاكت متسق مع بصمته (من جوه الـzip)', step9ok, { ...(shell || {}), error: shellErr });

  // v3.81: خطوة ١٠ — كل شاشة في السبعة بتفتح فعليًا (متصفح حقيقي، مش فحص كود).
  // الشاشة اللي بتوقع (#310) أو بتطلب endpoint بترجع 401/404 بتظهر هنا.
  let sweep = null, sweepErr = null;
  try {
    const raw = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'route-sweep.cjs')], { encoding: 'utf8', timeout: 360000, maxBuffer: 8 * 1024 * 1024 });
    sweep = JSON.parse(raw);
  } catch (e) {
    try { sweep = JSON.parse(String(e.stdout || '')); } catch (_) { sweep = null; }
    sweepErr = String((e && e.message) || e).slice(0, 160);
  }
  // v3.81: خطوة ١٠ بقت اتنين مع بعض — الشاشات بتفتح (sweep) وعقد HTTP لكل تطبيق (contract).
  // الاتنين لازم يعدّوا؛ واحد بس مش كفاية.
  let contract = null, contractErr = null;
  try {
    const raw = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'http-contract.cjs')], { encoding: 'utf8', timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
    contract = JSON.parse(raw);
  } catch (e) {
    try { contract = JSON.parse(String(e.stdout || '')); } catch (_) { contract = null; }
    contractErr = String((e && e.message) || e).slice(0, 160);
  }
  let step10ok = !!(sweep && sweep.ok === true) && !!(contract && contract.ok === true);
  if (BREAK === 10) step10ok = false;
  step('10. الشاشات بتفتح + عقد HTTP لكل تطبيق (7/7)', step10ok, {
    screens: sweep && sweep.screens,
    sweep_problems: (sweep && sweep.problems || []).slice(0, 8),
    sweep_error: sweepErr,
    contract_bad: (contract && contract.bad) || null,
    contract_apps: contract && contract.apps,
    contract_error: contractErr,
  });

  if (JSON_OUT) console.log(JSON.stringify({ day: DAY, branch: BRANCH, break: BREAK || null, failed, results }, null, 2));
  else {
    console.log(`e2e-golden — ${DAY} · ${BRANCH}${BREAK ? ` · اختبار سلبي (كسر الخطوة ${BREAK})` : ''}`);
    for (const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.step}${r.ok ? '' : ' → ' + JSON.stringify(r.detail)}`);
    if (coverage && !covComplete && covKnown) console.log(`\n⚠ تقرير تكلفة غير مكتمل: تغطية ${covPct != null ? (covPct * 100).toFixed(1) + '٪' : 'غير متاحة'} — ${coverage.unmapped_item_count} صنف بلا تكلفة موثقة. النسخة تعدّي، لكن أي تقرير بيطلع لازم يكتب «تكلفة غير مكتملة».`);
    console.log(failed ? `\nفشل ${failed} خطوة من ${results.length}` : `\nكل ${results.length} خطوات عدّت`);
  }
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error('e2e-golden crashed:', e && e.message); process.exit(2); });
