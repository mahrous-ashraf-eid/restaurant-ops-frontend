// لقطة تاب مقارنة الفروع بعد إصلاح نسبة العمالة + قراءة الأرقام من الجدول
const { spawn } = require('child_process');
const fs = require('fs');
const { launch, sleep } = require('/tmp/ct-hr/tests/ui-qa/lib.js');
const PORT = 8095, base = 'http://127.0.0.1:' + PORT;
const DB = '/tmp/qa/owner-nav.db';
const env = { ...process.env, OWNER_DB: DB, PORT: String(PORT), OWNER_PASSWORD: 'owner123', OWNER_PIN: '1234' };
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server.js'], { env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 20; i++) { await sleep(1500); try { const r = await fetch(base + '/login.html'); if (r.ok) { up = true; break; } } catch {} }
  if (!up) { console.log('NO SERVER'); srv.kill(); process.exit(1); }
  const b = await launch(9873);
  await b.view(1440, 1000, false);
  await b.go(base + '/');
  await b.ev(`(()=>{document.getElementById('classic').click(); return 1})()`); await sleep(400);
  await b.ev(`(()=>{document.getElementById('un').value='owner';document.getElementById('pw').value='owner123';document.getElementById('f').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));return 1})()`);
  await sleep(6000);
  await b.ev(`(()=>{document.querySelectorAll('button').forEach(x=>{if(/تخطي|skip/i.test(x.textContent)) x.click()}); return 1})()`); await sleep(800);
  await b.go(base + '/#compare'); await sleep(3500);
  const rows = await b.ev(`(()=>{
    const t=[...document.querySelectorAll('#content table')][0];
    if(!t) return 'NO TABLE';
    const heads=[...t.querySelectorAll('th')].map(x=>x.textContent.trim());
    const body=[...t.querySelectorAll('tr')].slice(1).map(tr=>[...tr.children].map(td=>td.textContent.trim()));
    return {heads, body};
  })()`);
  console.log(JSON.stringify(rows, null, 1).slice(0, 1200));
  await b.shot('/tmp/qa/compare-fixed.png');
  console.log('issues', JSON.stringify(b.take().filter(x => !/401|502/.test(x))));
  b.close(); srv.kill(); process.exit(0);
})();
