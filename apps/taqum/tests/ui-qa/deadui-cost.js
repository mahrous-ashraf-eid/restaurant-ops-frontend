const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'), { crawl } = require('./deadui.js');
(async () => {
  const D = '/tmp/cost-ui'; execSync(`rm -rf ${D}; cp -r /tmp/proj/demo-cost ${D}; rm -f /tmp/qa/cost.db*`);
  const env = { ...process.env, PORT: '8098', COST_DB: '/tmp/qa/cost.db' };
  const srv = spawn('node', ['--no-warnings', 'backend/server.js'], { cwd: D, env, stdio: 'ignore' }); await sleep(3000);
  const b = await launch(9338); await b.view(1100, 900);
  await b.go('http://127.0.0.1:8098/');
  await b.ev(`(()=>{const f=document.querySelector('form');f.querySelector('[name=password]').value='demo1234';f.requestSubmit()})()`); await sleep(2500);
  const tabs = JSON.parse(await b.ev(`JSON.stringify([...document.querySelectorAll('#nav button')].map(t=>t.textContent.trim()))`) || '[]');
  console.log('tabs', tabs.length, tabs.join(' | '));
  const from = +process.env.FROM || 0, to = +process.env.TO || 99;
  const r = await crawl(b, { name: 'wh', tabUrls: tabs.slice(from, to).map(t => ({ name: t, url: 'http://127.0.0.1:8098/', js: `[...document.querySelectorAll('#nav button')].find(x=>x.textContent.trim()==${JSON.stringify(t)}).click()` })), settle: 450, limit: 45, skip: /خروج|logout/i });
  console.log('seen', r.seen.join(', ')); console.log('total', r.total, 'dead', r.dead.length); r.dead.forEach(d => console.log(d.screen, '|', d.el, '|', d.html.slice(0, 110)));
  console.log('issues', JSON.stringify(r.issues.slice(0, 6)));
  b.close(); srv.kill(); process.exit(0);
})();
