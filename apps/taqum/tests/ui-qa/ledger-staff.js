const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js');
(async () => {
  const KEY = 'demo-ui-key-0123456789abcdef', env = { ...process.env, PORT: '4705', ACC_DB: '/tmp/qa/led/a.db', ACC_FEED_KEY: KEY }; execSync('rm -f /tmp/qa/led/a.db*');
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/demo-accounts', env, stdio: 'ignore' }); await sleep(3500);
  for (let i = 1; i <= 120; i++) await fetch('http://127.0.0.1:4705/api/events/staff-advance', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': KEY }, body: JSON.stringify({ event_id: 'ui-adv-' + i, branch: ['b1', 'b3'][i % 2], employee_code: 'DEM-' + String(i).padStart(4, '0'), employee_name: 'موظف ' + i, kind: 'issue', amount: 100 * i, date: '2026-11-10' }) });
  const b = await launch(); await b.view(1000, 900);
  await b.go('http://127.0.0.1:4705/');
  await b.ev(`(()=>{const i=document.querySelector('input[type=password]');i.value='demo1234';i.form.requestSubmit()})()`); await sleep(2000);
  await b.ev(`document.querySelector('.tab[data-tab="staff"]').click()`); await sleep(1500);
  await b.shot('/tmp/qa/led/staff-page1.png');
  await b.ev(`document.getElementById('snext').click()`); await sleep(1000);
  await b.ev(`(()=>{const s=document.getElementById('sq');s.value='موظف 77';s.dispatchEvent(new Event('input'))})()`); await sleep(1500);
  await b.shot('/tmp/qa/led/staff-search.png'); console.log(JSON.stringify(b.take()));
  b.close(); srv.kill(); process.exit(0);
})();
