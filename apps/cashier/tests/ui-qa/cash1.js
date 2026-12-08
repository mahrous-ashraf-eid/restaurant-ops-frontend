const { spawn } = require('child_process'), { launch, sleep } = require('./lib.js');
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server/index.js'], { cwd: '/tmp/cash-iso', env: { ...process.env, PORT: '4650', DB_PATH: '/tmp/cash-iso/qa.db' }, stdio: 'ignore' });
  await sleep(3500); const b = await launch(); await b.view(1280, 900);
  await b.go('http://127.0.0.1:4650/'); await sleep(1500);
  console.log(await b.ev(`JSON.stringify({inputs:[...document.querySelectorAll('input')].map(i=>[i.type,i.name,i.placeholder]),buttons:[...document.querySelectorAll('button')].slice(0,15).map(x=>x.innerText.trim().slice(0,25))})`));
  console.log('issues', b.take()); await b.shot('/tmp/qa/cash-login.png'); b.close(); srv.kill(); process.exit(0);
})();
