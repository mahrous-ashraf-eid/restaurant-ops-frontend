import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const errs = [];
p.on('pageerror', e => errs.push(e.message));
const u = await fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) }).then(r => r.json());
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
// X report as cashier (should work now)
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الورديات'))?.click(); });
await new Promise(r => setTimeout(r, 900));
await p.evaluate(() => { [...document.querySelectorAll('.toolbar button')].find(x => x.textContent.includes('تقرير X'))?.click(); });
await new Promise(r => setTimeout(r, 900));
await p.screenshot({ path: 'shots/p11-xreport.png' });
await p.keyboard.press('Escape');
// receipt check on the fixed discount math
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الفواتير'))?.click(); });
await new Promise(r => setTimeout(r, 900));
await p.evaluate(() => { [...document.querySelectorAll('table.data-table tbody tr button')].find(x => x.textContent.trim() === 'عرض')?.click(); });
await new Promise(r => setTimeout(r, 800));
await p.screenshot({ path: 'shots/p12-receipt-fixed.png' });
console.log('errors:', errs.length ? errs : 'none');
await b.close();
