const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'), { crawl } = require('./deadui.js');
(async () => {
  const env = { ...process.env, PORT: '4707', TAQUUM_DB: '/tmp/qa/hrd.db' }; execSync('rm -f /tmp/qa/hrd.db*');
  execSync('node --no-warnings scripts/seed.js', { cwd: '/tmp/taq-run', env, stdio: 'ignore' });
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/taq-run', env: { ...env, LOGIN_IP_LIMIT: '500' }, stdio: 'ignore' }); await sleep(3500);
  const b = await launch(9334); await b.view(1100, 900);
  await b.go('http://127.0.0.1:4707/');
  await b.ev(`(()=>{const f=document.querySelector('#loginForm');f.username.value='demo-owner';f.password.value='demo-1234';f.requestSubmit()})()`); await sleep(2500);
  await b.ev(`(()=>{const x=[...document.querySelectorAll('button')].find(e=>/تخط/.test(e.textContent));x&&x.click()})()`); await sleep(500);
  await b.ev(`fetch('/api/devices',{method:'POST',headers:{'content-type':'application/json','X-Requested-With':'taqum'},body:JSON.stringify({serial:'ZK-UI-1',name:'جهاز المدخل',active:true})})`); await sleep(500);
  await b.go('http://127.0.0.1:4707/#/employees/3'); await sleep(2500);
  await b.ev(`document.querySelector('#enrollPanel')&&document.querySelector('#enrollPanel').scrollIntoView()`); await sleep(500);
  console.log(await b.ev(`(document.querySelector('#enrollPanel')||{}).innerText`));
  await b.shot('/tmp/qa/resp/hr-enroll.png');
  b.close(); srv.kill(); process.exit(0);
})();
