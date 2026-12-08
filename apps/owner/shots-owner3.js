const { spawn } = require('child_process');
const { launch, sleep } = require('/tmp/ct-hr/tests/ui-qa/lib.js');
const PORT = 8096, base = 'http://127.0.0.1:' + PORT;
const env = { ...process.env, OWNER_DB: '/tmp/qa/owner.db', PORT: String(PORT), OWNER_PASSWORD: 'owner123', OWNER_PIN: '1234' };
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server.js'], { env, stdio: 'ignore' });
  for (let i=0;i<15;i++){ await sleep(2000); try { const r = await fetch(base + '/login.html'); if (r.ok) break; } catch {} }
  const b = await launch(9862); await b.view(1440, 1000, false);
  await b.go(base + '/');
  await b.ev(`(()=>{document.getElementById('classic').click(); return 1})()`); await sleep(400);
  await b.ev(`(()=>{document.getElementById('un').value='owner';document.getElementById('pw').value='owner123';document.getElementById('f').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));return 1})()`);
  await sleep(5000);
  await b.ev(`(()=>{document.querySelectorAll('button').forEach(x=>{if(/تخطي|skip/i.test(x.textContent)) x.click()}); return 1})()`); await sleep(800);
  const tabs = ['overview','finance','costs','customers','alerts','compare','orders','hr','quality','production','inventory','menu','targets','users','roles','auditlog','profile'];
  for (const t of tabs) {
    await b.go(base + '/#' + t); await sleep(2200);
    await b.shot(`/tmp/qa/q-${t}.png`);
    const iss = b.take().filter(x=>!/401|502/.test(x));
    const txt = await b.ev(`(()=>{const m=document.querySelector('main')||document.body; return (m.innerText||'').replace(/\\s+/g,' ').slice(0,90)})()`);
    console.log(t.padEnd(11), iss.length? JSON.stringify(iss.slice(0,2)) : 'ok', '|', txt);
  }
  b.close(); srv.kill(); process.exit(0);
})();
