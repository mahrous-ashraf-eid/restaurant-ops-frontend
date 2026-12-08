'use strict';
const { spawn } = require('child_process');
const { launch, sleep } = require('./tests/ui-qa/lib.js');
const TAG = process.argv[2] || 'x';
const PORT = 4675, DB = '/tmp/qa/hr-r.db';
const base = 'http://127.0.0.1:' + PORT;
const env = { ...process.env, TAQUUM_DB: DB, PORT: String(PORT), QR_SECRET: 'qa-secret-1234567890', FH_KEY: 'qa-fh-key-1234567890' };
async function login(br, user) {
  await br.go(base + '/');
  await br.ev(`(()=>{const f=document.getElementById('loginForm');f.username.value=${JSON.stringify(user)};f.password.value='demo-1234';f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));return 1})()`);
  await sleep(3800);
  await br.ev(`(()=>{const b=document.querySelector('[data-x="skip"]'); if(b) b.click(); return 1})()`);
  await sleep(400);
}
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server.js'], { env, stdio: 'ignore' });
  await sleep(3500);
  const b1 = await launch(9351);
  await b1.view(1440, 1000);
  await login(b1, 'demo-owner');
  await b1.go(base + '/#/roster'); await sleep(2500);
  await b1.shot('/tmp/qa/' + TAG + '-roster-desktop.png');
  await b1.view(390, 844, true); await sleep(1500);
  await b1.shot('/tmp/qa/' + TAG + '-roster-mobile.png');
  console.log('desktop issues', JSON.stringify(b1.take()));
  b1.close();

  const b2 = await launch(9352);
  await b2.view(1440, 1000);
  await login(b2, 'demo-emp-sara');
  await b2.ev(`(()=>{const h=[...document.querySelectorAll('.panel-head h2')].find(x=>x.innerText.includes('جدولي المنشور')); if(h) h.scrollIntoView({block:'center'}); return 1})()`);
  await sleep(900);
  await b2.shot('/tmp/qa/' + TAG + '-my-desktop.png');
  await b2.view(390, 844, true); await sleep(1200);
  await b2.shot('/tmp/qa/' + TAG + '-my-mobile.png');
  console.log('my issues', JSON.stringify(b2.take()));
  b2.close();

  process.env.DARK = '1';
  const b3 = await launch(9353);
  await b3.view(1440, 1000);
  await login(b3, 'demo-owner');
  await b3.go(base + '/#/roster'); await sleep(2500);
  await b3.shot('/tmp/qa/' + TAG + '-roster-dark.png');
  console.log('dark issues', JSON.stringify(b3.take()));
  b3.close();
  srv.kill();
  console.log('done', TAG);
  process.exit(0);
})();
