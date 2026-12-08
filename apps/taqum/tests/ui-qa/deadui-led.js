const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'), { crawl } = require('./deadui.js');
(async () => {
  const KEY = 'demo-ui-key-0123456789abcdef', env = { ...process.env, PORT: '4708', ACC_DB: '/tmp/qa/led/d.db', ACC_FEED_KEY: KEY }; execSync('rm -f /tmp/qa/led/d.db*');
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: '/tmp/demo-accounts', env, stdio: 'ignore' }); await sleep(3500);
  for (let i = 1; i <= 8; i++) await fetch('http://127.0.0.1:4708/api/events/staff-advance', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': KEY }, body: JSON.stringify({ event_id: 'ui-adv-' + i, branch: 'b1', employee_code: 'DEM-000' + i, employee_name: 'موظف ' + i, kind: 'issue', amount: 100 * i, date: '2026-11-10' }) });
  const b = await launch(9335); await b.view(1100, 900);
  await b.go('http://127.0.0.1:4708/');
  await b.ev(`(()=>{const i=document.querySelector('input[type=password]');i.value='demo1234';i.form.requestSubmit()})()`); await sleep(2000);
  const tabs = JSON.parse(await b.ev(`JSON.stringify([...document.querySelectorAll('.tab[data-tab]')].filter(t=>!t.hidden).map(t=>t.dataset.tab))`));
  console.log('tabs', tabs.join(' '));
  const from = +process.env.FROM || 0, to = +process.env.TO || 99;
  const r = await crawl(b, { name: 'ledger', tabUrls: tabs.slice(from, to).map(t => ({ name: t, url: 'http://127.0.0.1:4708/', js: `document.querySelector('.tab[data-tab="${t}"]').click()` })), settle: 450, limit: 45, skip: /خروج|logout|nav-item|class.*tab\b|BUTTON\|\|\|[^|]*\|tab/i });
  require('fs').writeFileSync('/tmp/qa/deadui-led-' + from + '.json', JSON.stringify(r, null, 1)); console.log('seen', r.seen.join(', ')); console.log('total', r.total, 'dead', r.dead.length); r.dead.forEach(d => console.log(d.screen, '|', d.el, '|', d.html.slice(0, 100)));
  console.log('issues', JSON.stringify(r.issues.slice(0, 8)));
  b.close(); srv.kill(); process.exit(0);
})();
