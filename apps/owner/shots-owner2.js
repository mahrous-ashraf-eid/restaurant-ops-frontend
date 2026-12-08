const { spawn } = require('child_process');
const { launch, sleep } = require('/tmp/ct-hr/tests/ui-qa/lib.js');
const PORT = 8095, base = 'http://127.0.0.1:' + PORT;
const env = { ...process.env, OWNER_DB: '/tmp/qa/owner.db', PORT: String(PORT), OWNER_PASSWORD: 'owner123', OWNER_PIN: '1234' };
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server.js'], { env, stdio: ['ignore','pipe','pipe'] });
  let log=''; srv.stdout.on('data', d=>log+=d); srv.stderr.on('data', d=>log+=d);
  for (let i=0;i<20;i++){ await sleep(2000); if (/owner app on/.test(log)) break; }
  console.log('BOOT', log.split('\n').filter(l=>/first run|Seeded|owner app on|failed|Error/.test(l)).join(' | ').slice(0,300));
  const b = await launch(9861); await b.view(1440, 1000, false);
  await b.go(base + '/');
  await b.ev(`(()=>{document.getElementById('classic').click(); return 1})()`); await sleep(400);
  await b.ev(`(()=>{document.getElementById('un').value='owner';document.getElementById('pw').value='owner123';document.getElementById('f').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));return 1})()`);
  await sleep(5000);
  for (const t of ['overview','finance','costs']) {
    await b.go(base + '/#' + t); await sleep(3000);
    await b.shot(`/tmp/qa/p-${t}-desktop.png`);
    console.log(t, JSON.stringify(b.take().slice(0,3)));
  }
  b.close(); srv.kill(); process.exit(0);
})();
