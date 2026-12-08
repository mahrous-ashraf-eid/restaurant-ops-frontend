const { spawn } = require('child_process'), { launch, sleep } = require('./lib.js');
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server/index.js'], { cwd: '/tmp/cash-iso', env: { ...process.env, PORT: '4650', DB_PATH: '/tmp/cash-iso/qa.db' }, stdio: 'ignore' });
  await sleep(3500); const b = await launch(); await b.view(1280, 900);
  await b.go('http://127.0.0.1:4650/');
  const clickText = t => b.ev(`(()=>{const e=[...document.querySelectorAll('button')].find(x=>x.innerText.trim().startsWith(${JSON.stringify(t)}));if(e){e.click();return 1}return 0})()`);
  await clickText('فرع ١'); await sleep(400); await clickText('محروس (مالك'); await sleep(500);
  for (const d of '2222') { await clickText(d); await sleep(150); } await sleep(2500); b.take();
  await clickText('الكاشير'); await sleep(1000); console.log('open shift', await clickText('فتح وردية')); await sleep(800);
  console.log(await b.ev(`JSON.stringify({inputs:[...document.querySelectorAll('input')].map(i=>[i.type,i.placeholder]).slice(0,8),btns:[...document.querySelectorAll('button')].map(x=>x.innerText.trim().replace(/\\n/g,' ').slice(0,18)).filter(Boolean).slice(-14)})`));
  await b.shot('/tmp/qa/cash-shift.png'); console.log(b.take()); b.close(); srv.kill(); process.exit(0);
})();
