const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'), { crawl } = require('./deadui.js');
(async () => {
  const env = { ...process.env, PORT: '4707', TAQUUM_DB: '/tmp/qa/hrd.db' }; execSync('rm -f /tmp/qa/hrd.db*');
  execSync('node --no-warnings scripts/seed.js', { cwd: '/tmp/taq-run', env, stdio: 'ignore' });
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/taq-run', env: { ...env, LOGIN_IP_LIMIT: '500' }, stdio: 'ignore' }); await sleep(3500);
  const b = await launch(9334); await b.view(1100, 900);
  await b.go('http://127.0.0.1:4707/');
  await b.ev(`(()=>{const f=document.querySelector('#loginForm');f.username.value='demo-owner';f.password.value='demo-1234';f.requestSubmit()})()`); await sleep(2500);
  await b.ev(`(()=>{const x=[...document.querySelectorAll('button')].find(e=>/تخط/.test(e.textContent));x&&x.click()})()`); await sleep(500);
  const hrefs = JSON.parse(await b.ev(`JSON.stringify([...new Set([...document.querySelectorAll('.nav-item[data-nav]')].map(a=>'#/'+a.dataset.nav))])`));
  console.log('screens', hrefs.length, hrefs.join(' '));
  const r = await crawl(b, { name: 'hr', tabUrls: hrefs.slice(+process.env.FROM || 0, +process.env.TO || 99).map(h => 'http://127.0.0.1:4707/' + h), settle: 450, limit: 45 });
  require('fs').writeFileSync('/tmp/qa/deadui-hr-' + (process.env.FROM || 0) + '.json', JSON.stringify(r, null, 1)); console.log('total', r.total, 'dead', r.dead.length); r.dead.forEach(d => console.log(d.screen, '|', d.el));
  console.log('issues', JSON.stringify(r.issues.slice(0, 8)));
  b.close(); srv.kill(); process.exit(0);
})();
