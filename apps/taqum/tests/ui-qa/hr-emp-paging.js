const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js');
(async () => {
  const env = { ...process.env, PORT: '4706', TAQUUM_DB: '/tmp/qa/hrp.db' }; execSync('rm -f /tmp/qa/hrp.db*');
  execSync('node --no-warnings scripts/seed.js', { cwd: '/tmp/taq-run', env, stdio: 'ignore' });
  execSync(`node --no-warnings -e "process.env.TAQUUM_DB='/tmp/qa/hrp.db';const {db}=require('/tmp/taq-run/src/db');db.exec('BEGIN');const s=db.prepare(\\"INSERT INTO employees(code,name_ar,branch_id,base_salary,status) VALUES (?,?,1,5000,'active')\\");for(let i=1;i<=450;i++)s.run('BIG-'+i,'موظف '+i);db.exec('COMMIT')"`, { cwd: '/tmp/taq-run' });
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/taq-run', env, stdio: 'ignore' }); await sleep(3500);
  const b = await launch(); await b.view(1000, 900);
  await b.go('http://127.0.0.1:4706/');
  await b.ev(`(()=>{const f=document.querySelector('#loginForm');f.username.value='demo-owner';f.password.value='demo-1234';f.requestSubmit()})()`); await sleep(2500);
  await b.ev(`(()=>{const x=[...document.querySelectorAll('button')].find(e=>/تخط/.test(e.textContent));x&&x.click()})()`); await sleep(500);
  await b.go('http://127.0.0.1:4706/#/employees'); await sleep(2500);
  const n1 = await b.ev(`document.querySelectorAll('#empBody tr').length`);
  await b.ev(`document.querySelector('#empBody tr:last-child button').scrollIntoView()`); await sleep(300);
  await b.shot('/tmp/qa/hr/emp-paging.png');
  await b.ev(`document.querySelector('#empBody tr:last-child button').click()`); await sleep(500);
  const n2 = await b.ev(`document.querySelectorAll('#empBody tr').length`);
  console.log('rows', n1, n2, JSON.stringify(b.take())); b.close(); srv.kill(); process.exit(0);
})();
