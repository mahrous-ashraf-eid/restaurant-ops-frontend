const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'); const fs = require('fs');
(async () => {
  const env = { ...process.env, PORT: '4700', TAQUUM_DB: '/tmp/qa/hr.db' }; try { fs.rmSync('/tmp/qa/hr.db*', { force: true }); execSync('rm -f /tmp/qa/hr.db*'); } catch {}
  execSync('node --no-warnings scripts/seed.js', { cwd: '/tmp/taq-run', env, stdio: 'ignore' });
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/taq-run', env, stdio: 'ignore' }); await sleep(3500);
  execSync('rm -rf /tmp/qa/prof9333'); const b = await launch(); await b.view(1300, 900); fs.mkdirSync('/tmp/qa/hr', { recursive: true });
  await b.go('http://127.0.0.1:4700/');
  await b.ev(`(()=>{const f=document.querySelector('#loginForm');f.username.value='demo-owner';f.password.value='demo-1234';f.requestSubmit()})()`); await sleep(2500);
  await b.ev(`(()=>{const s=document.querySelector('.tour-card [data-x=skip]');if(s)s.click()})()`); await sleep(500); b.take();
  console.log((await b.ev(`document.body.innerText`)).slice(0,160).replace(/\n/g,' '), await b.ev(`JSON.stringify([...document.querySelectorAll('nav,aside,.sidebar,.nav')].map(e=>e.tagName+'.'+e.className))`)); await b.shot('/tmp/qa/hr-login.png');
  const links = JSON.parse(await b.ev(`JSON.stringify([...document.querySelectorAll('.nav-item[data-nav]')].map(a=>['#/'+a.dataset.nav,a.innerText.trim().replace(/\\n/g,' ').slice(0,20)]))`) || '[]');
  console.log('nav links', links.length);
  let n = 0;
  for (const [h, t] of links) {
    n++; await b.ev(`location.hash=${JSON.stringify(h.startsWith('#') ? h : h)}`); await sleep(1700);
    const bad = await b.ev(`(()=>{const x=document.body.innerText;return ['undefined','NaN','[object','null'].filter(w=>x.includes(w)).join(',')})()`);
    const len = await b.ev(`document.body.innerText.length`); const ov = await b.overflow();
    await b.shot(`/tmp/qa/hr/d${String(n).padStart(2, '0')}.png`);
    console.log(String(n).padStart(2, '0'), h, t, 'text=' + len, bad ? 'BADTEXT:' + bad : '', ov ? 'H-OVERFLOW' : '', JSON.stringify(b.take()));
  }
  // phone width
  await b.view(390, 844, true); let m = 0;
  for (const [h, t] of links) { await b.ev(`location.hash=${JSON.stringify(h)}`); await sleep(1200); if (await b.overflow()) console.log('MOBILE H-OVERFLOW', h, t); }
  console.log('mobile issues', JSON.stringify(b.take())); b.close(); srv.kill(); process.exit(0);
})();
