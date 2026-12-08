const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'), { crawl } = require('./deadui.js');
(async () => {
  const D = '/tmp/ord-ui2'; execSync(`rm -rf ${D}; mkdir -p ${D}; cp -r /tmp/proj2/demo-ordering/. ${D}/; rm -rf ${D}/data`);
  const env = { ...process.env, PORT: '4923', TRUST_PROXY: '1' };
  let srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: D, env, stdio: 'ignore' }); await sleep(3000);
  execSync('node create-owner.js topowner >/dev/null; NEW_PASSWORD=Owner-pass-12345 node set-password.js topowner', { cwd: D, env: { ...env, OWNER_PASSWORD: 'Owner-pass-12345' }, stdio: 'ignore' }); srv.kill(); await sleep(800);
  srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: D, env, stdio: 'ignore' }); await sleep(3000);
  const b = await launch(9340); await b.view(1100, 900);
  await b.go('http://127.0.0.1:4923/admin.html'); await sleep(1500);
  const lr = await (await fetch('http://127.0.0.1:4923/api/login', { method: 'POST', body: JSON.stringify({ username: 'topowner', password: 'Owner-pass-12345' }) })).json(); console.log('login', Object.keys(lr).join(','));
  const pr = await fetch('http://127.0.0.1:4923/api/admin/password', { method: 'POST', headers: { authorization: 'Bearer ' + lr.token }, body: JSON.stringify({ password: 'Owner-final-pass-123', new: 'Owner-final-pass-123' }) }); console.log('pw', pr.status, await pr.text());
  const lr2 = await (await fetch('http://127.0.0.1:4923/api/login', { method: 'POST', body: JSON.stringify({ username: 'topowner', password: 'Owner-final-pass-123' }) })).json();
  await b.ev(`localStorage.sw_dk='1'`); await b.ev(`localStorage.sw_t=${JSON.stringify(lr2.token)}`); await b.go('http://127.0.0.1:4923/admin.html'); await sleep(2500);
  const names = JSON.parse(await b.ev(`JSON.stringify([...document.querySelectorAll('.tabs button')].map(x=>x.innerText.trim()))`) || '[]'); console.log('tabs', names.length, names.join(' | '));
  for (const w of [1100, 768, 390]) { await b.view(w, w===390?800:900); await sleep(900); await b.shot('/tmp/qa/dark/ordadmin-'+w+'.png'); console.log(w, JSON.stringify(await b.ev(`JSON.stringify({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`))); }
  await b.view(390,800); await b.go('http://127.0.0.1:4923/'); await sleep(1500); await b.shot('/tmp/qa/dark/ordcust-pick.png'); await b.ev(`(()=>{const e=[...document.querySelectorAll('.hero button,.hero .opt,[onclick]')].find(x=>/pick|br|ctry|branch|فرع|مصر/i.test((x.getAttribute('onclick')||'')+x.innerText));e&&e.click()})()`); await sleep(1200); await b.shot('/tmp/qa/dark/ordcust-2.png');
  b.close(); srv.kill(); process.exit(0);
})();
