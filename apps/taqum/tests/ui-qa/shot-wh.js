const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'), { crawl } = require('./deadui.js');
(async () => {
  const D = '/tmp/wh-ui'; execSync(`rm -rf ${D}; cp -r /tmp/proj/demo-warehouse ${D}; rm -f /tmp/qa/wh.db*`);
  const env = { ...process.env, PORT: '8097', WH_DB: '/tmp/qa/wh.db', WH_NO_CRED_FILE: '1', WH_PW_OWNER: 'Owner-pass-12345' };
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: D, env, stdio: 'ignore' }); await sleep(3000);
  const b = await launch(9337); await b.view(1100, 900);
  await b.go('http://127.0.0.1:8097/');
  await b.ev(`(()=>{const i=document.querySelectorAll('input');i[0].value='owner';i[1].value='Owner-pass-12345';i[1].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))})()`); await sleep(2500);
  const tabs = JSON.parse(await b.ev(`JSON.stringify([...document.querySelectorAll('nav button')].map(t=>t.title))`) || '[]');
  console.log('tabs', tabs.length, tabs.join(' | '));
  for (const w of [1100, 768, 390]) { await b.view(w, w===390?800:900); await sleep(900); await b.shot('/tmp/qa/resp/wh-'+w+'.png'); console.log(w, JSON.stringify(await b.ev(`JSON.stringify({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`))); }
  b.close(); srv.kill(); process.exit(0);
})();
