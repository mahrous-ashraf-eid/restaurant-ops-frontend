import puppeteer from 'puppeteer-core';
const base = 'http://localhost:4600';
const u = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) }).then(r => r.json());
const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + u.token };
const all = await fetch(base + '/api/products', { headers: H }).then(r => r.json());
const p1 = all.find(x => /جمبري/.test(x.name_ar));
await fetch(base + `/api/products/${p1.id}/sold-out`, { method: 'POST', headers: H, body: JSON.stringify({ sold_out: true }) });

const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1.5 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await p.goto(base, { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await sleep(1500);
// POS: switch to the category containing the sold-out item (الشوربات)
await p.evaluate(() => { [...document.querySelectorAll('.cat-chip')].find(x => x.textContent.includes('الشوربات'))?.click(); });
await sleep(800);
await p.screenshot({ path: 'shots/p4-soldout-pos.png' });
// DailyPrices screen
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('أسعار اليوم'))?.click(); });
await sleep(1200);
await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
await sleep(300);
await p.screenshot({ path: 'shots/p4-soldout-daily.png' });
await b.close();
await fetch(base + `/api/products/${p1.id}/sold-out`, { method: 'POST', headers: H, body: JSON.stringify({ sold_out: false }) });
console.log('done + reverted');
