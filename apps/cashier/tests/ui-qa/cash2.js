const { spawn } = require('child_process'), { launch, sleep } = require('./lib.js');
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server/index.js'], { cwd: '/tmp/cash-iso', env: { ...process.env, PORT: '4650', DB_PATH: '/tmp/cash-iso/qa.db' }, stdio: 'ignore' });
  await sleep(3500); const b = await launch(); await b.view(1280, 900);
  await b.go('http://127.0.0.1:4650/');
  const clickText = t => b.ev(`(()=>{const e=[...document.querySelectorAll('button')].find(x=>x.innerText.trim().startsWith(${JSON.stringify(t)}));if(e){e.click();return 1}return 0})()`);
  await clickText('فرع ١'); await sleep(400); await clickText('محروس (مالك'); await sleep(500);
  for (const d of '2222') { await clickText(d); await sleep(150); } await sleep(2500);
  console.log(await b.ev(`JSON.stringify({url:location.href,nav:[...document.querySelectorAll('nav button, aside button, [role=tab], .sidebar button, .nav button')].map(x=>x.innerText.trim().replace(/\\n/g,' ').slice(0,22))})`));
  console.log('issues', b.take()); await b.shot('/tmp/qa/cash-home.png'); b.close(); srv.kill(); process.exit(0);
})();
