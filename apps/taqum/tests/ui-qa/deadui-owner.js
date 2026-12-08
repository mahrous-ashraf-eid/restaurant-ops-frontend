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
  const from = +process.env.FROM || 0, to = +process.env.TO || 99;
  const r = await crawl(b, { name: 'owner', tabUrls: tabs.slice(from, to).map(t => ({ name: t, url: 'http://127.0.0.1:8096/', js: `document.querySelector('[data-tab="${t}"]').click()` })), settle: 450, limit: 45, skip: /خروج|logout|data-tab|nav-item/i });
  require('fs').writeFileSync('/tmp/qa/deadui-own-' + from + '.json', JSON.stringify(r, null, 1)); console.log('seen', r.seen.join(', ')); console.log('total', r.total, 'dead', r.dead.length); r.dead.forEach(d => console.log(d.screen, '|', d.el, '|', d.html.slice(0, 110)));
  console.log('issues', JSON.stringify(r.issues.slice(0, 8)));
  b.close(); srv.kill(); process.exit(0);
})();
