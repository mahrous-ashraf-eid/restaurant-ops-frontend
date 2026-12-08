const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'), { crawl } = require('./deadui.js');
(async () => {
  const env = { ...process.env, PORT: '4707', TAQUUM_DB: '/tmp/qa/hrd.db' }; execSync('rm -f /tmp/qa/hrd.db*');
  execSync('node --no-warnings scripts/seed.js', { cwd: '/tmp/taq-run', env, stdio: 'ignore' });
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/taq-run', env: { ...env, LOGIN_IP_LIMIT: '500' }, stdio: 'ignore' }); await sleep(3500);
  const b = await launch(9334); await b.view(1100, 900);
  await b.go('http://127.0.0.1:4707/');
  await b.ev(`(()=>{const f=document.querySelector('#loginForm');f.username.value='demo-owner';f.password.value='demo-1234';f.requestSubmit()})()`); await sleep(2500);
  await b.ev(`(()=>{const x=[...document.querySelectorAll('button')].find(e=>/تخط/.test(e.textContent));x&&x.click()})()`); await sleep(500);
  for (const w of [1100, 768, 390]) { await b.view(w, w===390?800:900); await sleep(900); await b.shot('/tmp/qa/resp/hr-'+w+'.png'); console.log(w, await b.ev(`JSON.stringify({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`)); }
  b.close(); srv.kill(); process.exit(0);
})();
