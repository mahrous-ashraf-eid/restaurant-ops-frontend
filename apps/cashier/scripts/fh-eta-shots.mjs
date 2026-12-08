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
// receipt modal from Bills screen: open first bill
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الفواتير'))?.click(); });
await sleep(1500);
await p.evaluate(() => { document.querySelector('.data-table tbody tr')?.click(); });
await sleep(1200);
await p.evaluate(() => { const el = document.querySelector('.receipt-paper'); el?.scrollIntoView({ block: 'center' }); });
await sleep(400);
const rc = await p.$('.receipt-paper');
if (rc) await rc.screenshot({ path: 'shots/p3-receipt-eta.png' }); else await p.screenshot({ path: 'shots/p3-receipt-eta.png' });
// Z report from Shifts screen
await p.keyboard.press('Escape');
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الورديات'))?.click(); });
await sleep(1500);
await p.evaluate(() => { [...document.querySelectorAll('button')].find(x => /تقرير الوردية|تقرير X|\(Z\)|\(X\)/.test(x.textContent))?.click(); });
await sleep(1200);
await p.screenshot({ path: 'shots/p3-zreport.png' });
await b.close();
console.log('done');
