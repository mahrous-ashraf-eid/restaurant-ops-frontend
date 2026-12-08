import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1.5 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const u = await fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) }).then(r => r.json());
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await sleep(1500);
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الفواتير'))?.click(); });
await sleep(1500);
await p.evaluate(() => { [...document.querySelectorAll('.data-table tbody tr:first-child button')].find(x => x.textContent.trim() === 'عرض')?.click(); });
await sleep(1500);
const rc = await p.$('.receipt-paper');
if (rc) await rc.screenshot({ path: 'shots/p3-receipt-eta.png' });
else { await p.screenshot({ path: 'shots/p3-receipt-eta.png' }); console.log('no receipt-paper found'); }
await b.close();
console.log('done');
