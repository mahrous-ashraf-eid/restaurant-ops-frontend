const { spawn } = require('child_process'), { launch, sleep } = require('./lib.js'); const fs = require('fs');
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server/index.js'], { cwd: '/tmp/cash-iso', env: { ...process.env, PORT: '4650', DB_PATH: '/tmp/cash-iso/qa.db' }, stdio: 'ignore' });
  await sleep(3500); const b = await launch(); await b.view(1280, 900); fs.mkdirSync('/tmp/qa/cash', { recursive: true });
  await b.go('http://127.0.0.1:4650/');
  const clickText = t => b.ev(`(()=>{const e=[...document.querySelectorAll('button')].find(x=>x.innerText.trim().startsWith(${JSON.stringify(t)}));if(e){e.click();return 1}return 0})()`);
  await clickText('فرع ١'); await sleep(400); await clickText('محروس (مالك'); await sleep(500);
  for (const d of '2222') { await clickText(d); await sleep(150); } await sleep(2500); b.take();
  const tabs = ['الرئيسية', 'الكاشير', 'الفواتير', 'الطاولات', 'مطبخ', 'الدليفري', 'التحصيلات والمدفوعات', 'أسعار اليوم', 'العملاء', 'التقارير', 'الورديات', 'مزامنة الأحداث', 'سجل التدقيق', 'الإعدادات', 'الدليل السريع'];
  let n = 0;
  for (const t of tabs) {
    n++; const ok = await clickText(t); await sleep(1800);
    const bad = await b.ev(`(()=>{const x=document.body.innerText;return ['undefined','NaN','[object','null'].filter(w=>x.includes(w)).join(',')})()`);
    const len = await b.ev(`document.body.innerText.length`); const ov = await b.overflow();
    await b.shot(`/tmp/qa/cash/d${String(n).padStart(2, '0')}.png`);
    console.log(String(n).padStart(2, '0'), t, 'clicked=' + ok, 'text=' + len, bad ? 'BADTEXT:' + bad : '', ov ? 'H-OVERFLOW' : '', JSON.stringify(b.take()));
  }
  b.close(); srv.kill(); process.exit(0);
})();
