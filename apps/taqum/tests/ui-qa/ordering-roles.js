const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js');
(async () => {
  const D = '/tmp/ord-ui'; execSync(`rm -rf ${D}; mkdir -p ${D}; cp -r /tmp/proj2/demo-ordering/. ${D}/; rm -rf ${D}/data`);
  const env = { ...process.env, PORT: '4922', TRUST_PROXY: '1' };
  let srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: D, env, stdio: 'ignore' }); await sleep(3000);
  execSync('node create-owner.js topowner >/dev/null; NEW_PASSWORD=Owner-pass-12345 node set-password.js topowner', { cwd: D, env: { ...env, OWNER_PASSWORD: 'Owner-pass-12345' }, stdio: 'ignore' }); srv.kill(); await sleep(800);
  srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: D, env, stdio: 'ignore' }); await sleep(3000);
  const b = await launch(); await b.view(1000, 1000);
  await b.go('http://127.0.0.1:4922/admin.html'); await sleep(1500);
  const lr = await (await fetch('http://127.0.0.1:4922/api/login', { method: 'POST', body: JSON.stringify({ username: 'topowner', password: 'Owner-pass-12345' }) })).json(); console.log('login', Object.keys(lr).join(','));
  const pr = await fetch('http://127.0.0.1:4922/api/admin/password', { method: 'POST', headers: { authorization: 'Bearer ' + lr.token }, body: JSON.stringify({ password: 'Owner-final-pass-123', new: 'Owner-final-pass-123' }) }); console.log('pw', pr.status, await pr.text());
  const lr2 = await (await fetch('http://127.0.0.1:4922/api/login', { method: 'POST', body: JSON.stringify({ username: 'topowner', password: 'Owner-final-pass-123' }) })).json();
  await b.ev(`localStorage.sw_t=${JSON.stringify(lr2.token)}`); await b.go('http://127.0.0.1:4922/admin.html'); await sleep(2500);
  console.log(await b.ev(`draw().then(()=>'ok').catch(e=>e.stack.split('\\n').slice(0,3).join(' | '))`));
  await b.ev(`(()=>{tab='prod';draw()})()`); await sleep(1500);
  await b.shot('/tmp/qa/hr/ordering-picker.png'); console.log(JSON.stringify(b.take()));
  b.close(); srv.kill(); process.exit(0);
})();
