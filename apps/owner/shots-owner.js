const { spawn } = require('child_process');
const { launch, sleep } = require('/tmp/ct-hr/tests/ui-qa/lib.js');
const PORT = 8091, base = 'http://127.0.0.1:' + PORT;
const env = { ...process.env, OWNER_DB: '/tmp/qa/owner.db', PORT: String(PORT), OWNER_PASSWORD: 'owner123', OWNER_PIN: '1234' };
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server.js'], { env, stdio: 'ignore' }); await sleep(4000);
  const b = await launch(9860); await b.view(1440, 1000, false);
  await b.go(base + '/');
  await sleep(1200);
  await b.shot('/tmp/qa/o-login-desktop.png');
  console.log('loginIssues', JSON.stringify(b.take().slice(0,3)));
  await b.ev(`(()=>{document.getElementById('classic').click(); return 1})()`); await sleep(400);
  await b.ev(`(()=>{document.getElementById('un').value='owner';document.getElementById('pw').value='owner123';document.getElementById('f').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));return 1})()`);
  await sleep(4500);
  console.log('after login url', await b.ev('location.href'));
  for (const t of ['overview','finance','customers','alerts']) {
    await b.go(base + '/#' + t); await sleep(2500);
    await b.shot(`/tmp/qa/o-${t}-desktop.png`);
    console.log(t, JSON.stringify(b.take().slice(0,3)));
  }
  b.close(); srv.kill(); process.exit(0);
})();
