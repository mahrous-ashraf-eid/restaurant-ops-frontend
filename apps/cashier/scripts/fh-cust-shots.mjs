import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const u = await fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) }).then(r => r.json());
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await sleep(1500);
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('العملاء'))?.click(); });
await sleep(1200);
await p.screenshot({ path: 'shots/d07-customers.png' });
// edit modal with merge UI
await p.evaluate(() => { [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'تعديل')?.click(); });
await sleep(500);
await p.screenshot({ path: 'shots/d09-edit-merge.png' });
await b.close();
