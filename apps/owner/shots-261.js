const { spawn } = require('child_process');
const { launch, sleep } = require('/tmp/ct-hr/tests/ui-qa/lib.js');
const PORT = 8197, base = 'http://127.0.0.1:' + PORT;
const env = { ...process.env, OWNER_DB: '/tmp/qa/owner.db', PORT: String(PORT), OWNER_PASSWORD: 'owner123', OWNER_PIN: '1234' };
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server.js'], { env, stdio: 'ignore' });
  for (let i=0;i<15;i++){ await sleep(2000); try { const r = await fetch(base + '/login.html'); if (r.ok) break; } catch {} }
  const b = await launch(9871); await b.view(1440, 1000, false);
  await b.go(base + '/');
  await b.ev(`(()=>{const c=document.getElementById('classic'); if(c) c.click(); return 1})()`); await sleep(400);
  await b.ev(`(()=>{document.getElementById('un').value='owner';document.getElementById('pw').value='owner123';document.getElementById('f').dispatchEvent(new Event('submit')); return 1})()`);
  await sleep(5000);
  await b.ev(`(()=>{document.querySelectorAll('button').forEach(x=>{if(/تخطي|skip/i.test(x.textContent)) x.click()}); return 1})()`); await sleep(800);
  const out = {};
  // 1) compare tab: labour header text
  await b.go(base + '/#compare'); await sleep(2500);
  out.compareHeader = await b.ev(`(()=>{const ths=[...document.querySelectorAll('th')].map(t=>t.textContent.trim()); return ths.filter(t=>t.includes('عمالة')).join(' | ')})()`);
  await b.shot('/tmp/qa/q261-compare.png');
  // 2) customers tab: kpi-row geometry
  await b.go(base + '/#customers'); await sleep(2500);
  out.kpiRow = await b.ev(`(()=>{const r=document.querySelector('.kpi-row'); if(!r) return 'NO .kpi-row'; const cards=[...r.children].map(c=>Math.round(c.getBoundingClientRect().width)); return {display:getComputedStyle(r).display, cards, rowW:Math.round(r.getBoundingClientRect().width)}})()`);
  await b.shot('/tmp/qa/q261-customers.png');
  // 3) production tab shot with real data
  await b.go(base + '/#production'); await sleep(2500);
  await b.shot('/tmp/qa/q261-production.png');
  // 4) synthetic single-point chart: polygon must be degenerate (no triangle)
  out.singlePoint = await b.ev(`(()=>{const d=document.createElement('div'); d.innerHTML=lineChart([{label:'2026-11-01',value:5}]); document.body.appendChild(d); const p=d.querySelector('polygon.area'); const bb=p.getBBox(); const pts=p.getAttribute('points'); d.remove(); return {polyW:Math.round(bb.width), pts}})()`);
  // 5) uninspected screens
  for (const t of ['menu','targets','users','roles','auditlog','profile']) {
    await b.go(base + '/#' + t); await sleep(2200);
    await b.shot('/tmp/qa/q261-' + t + '.png');
    const iss = b.take().filter(x=>!/401|502/.test(x));
    out[t] = iss.length ? JSON.stringify(iss.slice(0,2)).slice(0,200) : 'ok';
  }
  console.log(JSON.stringify(out, null, 1));
  b.close(); srv.kill(); process.exit(0);
})();
