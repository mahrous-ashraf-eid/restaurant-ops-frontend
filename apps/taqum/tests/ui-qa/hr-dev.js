const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js');
(async () => {
  const env = { ...process.env, PORT: '4703', TAQUUM_DB: '/tmp/qa/hrd.db' }; execSync('rm -f /tmp/qa/hrd.db*');
  execSync('node --no-warnings scripts/seed.js', { cwd: '/tmp/taq-run', env, stdio: 'ignore' });
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/taq-run', env, stdio: 'ignore' }); await sleep(3500);
  const b = await launch(); await b.view(1000, 1000);
  await b.go('http://127.0.0.1:4703/');
  await b.ev(`(()=>{const f=document.querySelector('#loginForm');f.username.value='demo-owner';f.password.value='demo-1234';f.requestSubmit()})()`); await sleep(2500);
  const P = (u, body, m = 'POST') => `fetch('${u}',{method:'${m}',headers:{'Content-Type':'application/json','X-Requested-With':'taqum'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.text())`;
  const devs = JSON.parse(await b.ev(`fetch('/api/devices').then(r=>r.text())`)).devices; const d = devs[0];
  const emps = JSON.parse(await b.ev(`fetch('/api/employees').then(r=>r.text())`)).employees.filter(e => e.branch_id === d.branch_id);
  await b.ev(P(`/api/devices/${d.id}/employees`, { employee_id: emps[0].id, enroll_id: 77 })); await b.ev(P(`/api/devices/${d.id}/employees`, { employee_id: emps[1].id, enroll_id: 12 }));
  await b.ev(`(()=>{const x=[...document.querySelectorAll('button')].find(e=>/تخط/.test(e.textContent));x&&x.click()})()`); await sleep(500);
  await b.ev(`(()=>{const x=[...document.querySelectorAll('a,button,li,div')].find(e=>e.children.length<4&&/^\\s*أجهزة البصمة\\s*$/.test(e.textContent));x&&x.click()})()`); await sleep(1500);
  await b.shot('/tmp/qa/hr/dev-list.png');
  await b.ev(`document.querySelector('[data-link="${d.id}"]').click()`); await sleep(1200);
  await b.shot('/tmp/qa/hr/dev-link.png'); console.log(JSON.stringify(b.take()));
  b.close(); srv.kill(); process.exit(0);
})();
