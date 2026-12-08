import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const u = await fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) }).then(r => r.json());
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await sleep(1200);

// Kitchen screen → prep-by-item table
await p.evaluate(() => { [...document.querySelectorAll('button, a')].find(x => /^المطبخ|^Kitchen/.test(x.textContent.trim()))?.click(); });
await sleep(1200);
await p.evaluate(() => { [...document.querySelectorAll('button')].find(x => /زمن التجهيز حسب الصنف|Prep time by item/.test(x.textContent))?.click(); });
await sleep(800);
await p.screenshot({ path: 'shots/p7-kitchen-prep.png' });

// Reports → by_cashier with discounts column
await p.evaluate(() => { [...document.querySelectorAll('button, a')].find(x => /^التقارير|^Reports/.test(x.textContent.trim()))?.click(); });
await sleep(1500);
await p.evaluate(() => { [...document.querySelectorAll('h3')].find(x => /المبيعات بالكاشير|by cashier/i.test(x.textContent))?.scrollIntoView({ block: 'center' }); });
await sleep(400);
await p.screenshot({ path: 'shots/p7-reports-cashier.png' });
await b.close();
console.log('done');
