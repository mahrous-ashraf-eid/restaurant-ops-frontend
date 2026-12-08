const { spawn } = require('child_process');
const { launch, sleep } = require('/tmp/ct-hr/tests/ui-qa/lib.js');
const PORT = 8291, base = 'http://127.0.0.1:' + PORT;
const env = { ...process.env, OWNER_DB: '/tmp/qa/v29.db', PORT: String(PORT), OWNER_PASSWORD: 'owner123', OWNER_PIN: '1234' };
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: __dirname, env, stdio: 'ignore' });
  for (let i=0;i<20;i++){ await sleep(1500); try { const r = await fetch(base + '/login.html'); if (r.ok) break; } catch {} }
  const b = await launch(9891); await b.view(1440, 1000, false);
  await b.go(base + '/');
  await b.ev(`(()=>{document.getElementById('un').value='owner';document.getElementById('pw').value='owner123';const f=document.getElementById('f');if(f)f.dispatchEvent(new Event('submit'));return 1})()`);
  await sleep(4000);
  await b.ev(`(()=>{const s=[...document.querySelectorAll('button,a,span')].find(x=>/تخطى/.test(x.textContent));if(s)s.click();return 1})()`);
  await sleep(800);
  await b.ev(`(()=>{const t=[...document.querySelectorAll('[data-tab],a,button')].find(x=>/المستخدمون/.test(x.textContent));if(t)t.click();return 1})()`);
  await sleep(2500);
  await b.shot('/downloads/v29-users.png');
  await b.ev(`(()=>{const d=document.querySelector('details');if(d)d.open=true;return 1})()`);
  await sleep(800);
  await b.shot('/downloads/v29-users-branches.png');
  await b.ev(`(()=>{const t=[...document.querySelectorAll('[data-tab],a,button')].find(x=>/الصلاحيات/.test(x.textContent));if(t)t.click();return 1})()`);
  await sleep(2500);
  await b.shot('/downloads/v29-roles.png');
  console.log('issues:', JSON.stringify(b.issues ? b.issues.slice(0,8) : []));
  srv.kill(); process.exit(0);
})();
