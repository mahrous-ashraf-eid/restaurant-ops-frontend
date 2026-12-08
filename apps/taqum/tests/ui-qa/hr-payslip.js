const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'); const fs = require('fs');
(async () => {
  const env = { ...process.env, PORT: '4701', TAQUUM_DB: '/tmp/qa/hrp.db' }; execSync('rm -f /tmp/qa/hrp.db*');
  execSync('node --no-warnings scripts/seed.js', { cwd: '/tmp/taq-run', env, stdio: 'ignore' });
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/taq-run', env, stdio: 'ignore' }); await sleep(3500);
  execSync('rm -rf /tmp/qa/prof9333'); const b = await launch(); await b.view(1000, 1300);
  await b.go('http://127.0.0.1:4701/');
  await b.ev(`(()=>{const f=document.querySelector('#loginForm');f.username.value='demo-owner';f.password.value='demo-1234';f.requestSubmit()})()`); await sleep(2500);
  const id = await b.ev(`fetch('/api/payroll/runs').then(r=>r.json()).then(j=>{const r=(j.runs||j)[0];return r?String(r.id):''})`);
  console.log('run', id);
  const items = await b.ev(`fetch('/api/payroll/runs/${id}').then(r=>r.json()).then(j=>String((j.items||[])[0]?.id))`);
  console.log('item', items);
  await b.go('http://127.0.0.1:4701/payslip/' + items + '/print'); await sleep(1500);
  await b.shot('/tmp/qa/hr/payslip.png'); console.log(await b.ev(`document.body.innerText.slice(0,300)`), JSON.stringify(b.take()));
  b.close(); srv.kill(); process.exit(0);
})();
