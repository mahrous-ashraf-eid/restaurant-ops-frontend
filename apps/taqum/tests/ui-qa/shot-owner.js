const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'), { crawl } = require('./deadui.js');
(async () => {
  const D = '/tmp/own-ui'; if (!require('fs').existsSync(D)) execSync(`cp -r /tmp/proj/demo-owner ${D}`); execSync(`cd ${D} && rm -f data/owner.db* && node seed.js >/dev/null 2>&1`);
  const env = { ...process.env, PORT: '8096', OWNER_PASSWORD: 'Owner-pass-12345' };
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: D, env, stdio: 'ignore' }); await sleep(3500);
  const b = await launch(9336); await b.view(1100, 900);
  await b.go('http://127.0.0.1:8096/');
  await b.ev(`(()=>{document.getElementById('un').value='owner';document.getElementById('pw').value='Owner-pass-12345';document.getElementById('f').requestSubmit()})()`); await sleep(2500);
  const tabs = JSON.parse(await b.ev(`JSON.stringify([...new Set([...document.querySelectorAll('[data-tab]')].filter(t=>t.getBoundingClientRect().width).map(t=>t.dataset.tab))])`) || '[]');
  console.log('tabs', tabs.length, tabs.join(' '));
  for (const w of [1100, 768, 390]) { await b.view(w, w===390?800:900); await sleep(900); await b.shot('/tmp/qa/resp/owner-'+w+'.png'); console.log(w, JSON.stringify(await b.ev(`JSON.stringify({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`))); }
  b.close(); srv.kill(); process.exit(0);
})();
