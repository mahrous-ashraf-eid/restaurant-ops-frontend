import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const u = await fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) }).then(r => r.json());

// 1. light desktop POS
let p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); localStorage.setItem('fh-theme', 'light'); }, u);
await p.reload({ waitUntil: 'networkidle0' });
await sleep(1500);
await p.screenshot({ path: 'shots/p9-light-pos.png' });

// 2. light desktop reports (charts/tables)
await p.evaluate(() => { [...document.querySelectorAll('button, a')].find(x => /^التقارير|^Reports/.test(x.textContent.trim()))?.click(); });
await sleep(1500);
await p.screenshot({ path: 'shots/p9-light-reports.png' });

// 3. dark desktop POS (toggle via localStorage + reload)
await p.evaluate(() => localStorage.setItem('fh-theme', 'dark'));
await p.reload({ waitUntil: 'networkidle0' });
await sleep(1200);
await p.screenshot({ path: 'shots/p9-dark-pos.png' });
await p.close();

// 4. light phone 390px POS
p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); localStorage.setItem('fh-theme', 'light'); }, u);
await p.reload({ waitUntil: 'networkidle0' });
await sleep(1500);
await p.screenshot({ path: 'shots/p9-light-phone.png' });

// 5. dark phone 390px
await p.evaluate(() => localStorage.setItem('fh-theme', 'dark'));
await p.reload({ waitUntil: 'networkidle0' });
await sleep(1200);
await p.screenshot({ path: 'shots/p9-dark-phone.png' });
await b.close();
console.log('done');
