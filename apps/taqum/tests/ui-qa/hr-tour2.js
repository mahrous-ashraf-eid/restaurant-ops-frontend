// Tour every page the HR user sees: node hr-tour.js <outdir> [width]
const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js');
(async () => {
  const out = process.argv[2] || '/tmp/qa/hrtour', W = +(process.argv[3] || 1100), THEME = process.argv[4] || 'light'; execSync(`mkdir -p ${out}`);
  const D = '/tmp/taq-tour'; execSync(`rm -rf ${D}; mkdir -p ${D}; cd /tmp/taq-gm && tar cf - --exclude=data --exclude='*.db' --exclude=tests . | (cd ${D} && tar xf -); ln -s /tmp/taq-gm/node_modules ${D}/node_modules 2>/dev/null; rm -f /tmp/qa/hrt.db*`);
  const env = { ...process.env, PORT: '4709', TAQUUM_DB: '/tmp/qa/hrt.db' };
  execSync('node --no-warnings scripts/seed.js', { cwd: D, env, stdio: 'ignore' });
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: D, env: { ...env, LOGIN_IP_LIMIT: '500' }, stdio: 'ignore' }); await sleep(3500);
  execSync('rm -rf /tmp/qa/prof9341'); const b = await launch(9341); await b.view(W, 900, W < 500);
  await b.go('http://127.0.0.1:4709/');
  await b.ev(`(()=>{const f=document.querySelector('#loginForm');f.username.value='demo-owner';f.password.value='demo-1234';f.requestSubmit()})()`); await sleep(2500);
  await b.ev(`(()=>{const x=[...document.querySelectorAll('button')].find(e=>/تخط/.test(e.textContent));x&&x.click()})()`); await sleep(500);
  await b.ev(`localStorage.setItem('taqum_theme','${THEME}'); location.reload()`); await sleep(2500);
  await b.ev(`(()=>{const x=[...document.querySelectorAll('button')].find(e=>/تخط/.test(e.textContent));x&&x.click()})()`); await sleep(400);
  const ids = JSON.parse(await b.ev(`(()=>{const a=[...document.querySelectorAll('[data-nav],[data-route],nav a[href^="#/"]')].map(e=>e.dataset.nav||e.dataset.route||e.getAttribute('href').slice(2));return JSON.stringify([...new Set(a)])})()`));
  const list = ['dashboard','employees','attendance','kiosk','shifts','leaves','swaps','loans','requirements','advances','payroll','devices','reports','analytics','users','roles','audit','integrations','settings','help'];
  console.log('pages', list.length, THEME, W);
  for (const [i, id] of list.entries()) {
    await b.ev(`location.hash='#/${id}'`); await sleep(1100);
    await b.shot(`${out}/${String(i).padStart(2, '0')}-${id}.png`); const iss = b.take(); if (iss.length) console.log(id, iss.slice(0, 3).join(' ; '));
  }
  b.close(); srv.kill(); process.exit(0);
})();
