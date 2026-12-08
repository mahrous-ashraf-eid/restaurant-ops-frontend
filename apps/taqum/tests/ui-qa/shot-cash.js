const { spawn, execSync } = require('child_process'), { launch, sleep } = require('./lib.js'), { crawl } = require('./deadui.js');
(async () => {
  execSync('rm -f /tmp/qa/cashd.db*');
  const srv = spawn('node', ['--no-warnings', 'server/index.js'], { cwd: '/tmp/cash-iso', env: { ...process.env, PORT: '4651', DB_PATH: '/tmp/qa/cashd.db' }, stdio: 'ignore' }); await sleep(4000);
  const b = await launch(9339); await b.view(1280, 900);
  await b.go('http://127.0.0.1:4651/');
  const ct = t => b.ev(`(()=>{const e=[...document.querySelectorAll('button')].find(x=>x.innerText.trim().startsWith(${JSON.stringify(t)}));if(e){e.click();return 1}return 0})()`);
  await ct('فرع ٤'); await sleep(500); await b.ev(`(()=>{const i=document.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'manager');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await sleep(300); console.log('btns', await b.ev(`[...document.querySelectorAll('button')].map(x=>x.innerText.trim().slice(0,18)).join('|')`)); for (const d of '2222') { await ct(d); await sleep(150); } await sleep(3500);
  console.log('after', (await b.ev(`document.body.innerText.slice(0,200)`)||'').replace(/\n/g,' '));
  const nav = JSON.parse(await b.ev(`JSON.stringify([...document.querySelectorAll('nav button, aside button, [role=tab], header button')].filter(x=>x.getBoundingClientRect().width).map(x=>x.innerText.trim().slice(0,20)).filter(Boolean))`) || '[]');
  const tabs = nav.filter(t=>!/خروج|English|بلّغ|الدليل/.test(t)); console.log('tabs', tabs.length);
  for (const w of [1100, 768, 390]) { await b.view(w, w===390?800:900); await sleep(900); await b.shot('/tmp/qa/resp/cash-'+w+'.png'); console.log(w, JSON.stringify(await b.ev(`JSON.stringify({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`))); }
  b.close(); srv.kill(); process.exit(0);
})();
