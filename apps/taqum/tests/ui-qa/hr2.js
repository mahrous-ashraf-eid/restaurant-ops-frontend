const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js');
(async () => {
  const env = { ...process.env, PORT: '4700', TAQUUM_DB: '/tmp/qa/hr.db' }; execSync('rm -f /tmp/qa/hr.db*; rm -rf /tmp/qa/prof9333');
  execSync('node --no-warnings scripts/seed.js', { cwd: '/tmp/taq-run', env, stdio: 'ignore' });
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/taq-run', env, stdio: 'ignore' }); await sleep(3500);
  const b = await launch(); await b.view(1400, 1000); await b.go('http://127.0.0.1:4700/');
  await b.ev(`(()=>{const f=document.querySelector('#loginForm');f.username.value='demo-owner';f.password.value='demo-1234';f.requestSubmit()})()`); await sleep(2500);
  await b.ev(`(()=>{const s=document.querySelector('.tour-card [data-x=skip]');if(s)s.click()})()`); await sleep(500);
  await b.ev(`location.hash='#/employees'`); await sleep(2000); await b.shot('/tmp/qa/hr-employees.png');
  await b.ev(`location.hash='#/payroll'`); await sleep(1800); await b.shot('/tmp/qa/hr-payroll-list.png');
  await b.ev(`document.querySelector('[data-run]').click()`); await sleep(2500); await b.shot('/tmp/qa/hr-payroll-run.png');
  console.log(b.take()); b.close(); srv.kill(); process.exit(0);
})();
