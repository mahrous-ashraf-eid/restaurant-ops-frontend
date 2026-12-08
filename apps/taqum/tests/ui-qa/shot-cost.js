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
  for (const w of [1100, 768, 390]) { await b.view(w, w===390?800:900); await sleep(900); await b.shot('/tmp/qa/resp/cost-'+w+'.png'); console.log(w, JSON.stringify(await b.ev(`JSON.stringify({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`))); }
  b.close(); srv.kill(); process.exit(0);
})();
