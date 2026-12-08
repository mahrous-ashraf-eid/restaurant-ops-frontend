import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const errs = [];
p.on('pageerror', e => errs.push(e.message));

// payment modal reshoot (cashier, b1)
const u = await fetch('http://localhost:4601/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) }).then(r => r.json());
await p.goto('http://localhost:4601', { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
await p.evaluate(() => { [...document.querySelectorAll('.product-tile')].find(x => x.textContent.includes('سمك بلطي مشوي'))?.click(); });
await new Promise(r => setTimeout(r, 500));
await p.evaluate(() => { const btn = [...document.querySelectorAll('button')].find(x => x.className.includes('btn-primary') && x.closest('.cart-panel')); btn?.click(); });
await new Promise(r => setTimeout(r, 700));
await p.screenshot({ path: 'shots/f04-payment.png' });

// manager: sync screen
const m = await fetch('http://localhost:4601/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) }).then(r => r.json());
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), m);
await p.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('مزامنة'))?.click(); });
await new Promise(r => setTimeout(r, 900));
await p.screenshot({ path: 'shots/f06-sync.png' });
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('أسعار اليوم'))?.click(); });
await new Promise(r => setTimeout(r, 900));
await p.screenshot({ path: 'shots/f07-dailyprices.png' });
console.log('errors:', errs.length ? errs : 'none');
await b.close();
