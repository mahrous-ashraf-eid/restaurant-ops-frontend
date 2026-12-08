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

// 1. takeaway order label input on POS
await p.evaluate(() => { [...document.querySelectorAll('.type-btn')].find(x => /تيك أواي|Takeaway/.test(x.textContent))?.click(); });
await sleep(600);
await p.screenshot({ path: 'shots/p2-takeaway-label.png' });

// 2. delivery form: reorder button on customer card — type a known phone
await p.evaluate(() => { [...document.querySelectorAll('.type-btn')].find(x => /دليفري|Delivery/.test(x.textContent))?.click(); });
await sleep(400);
await p.evaluate(() => { const i = document.querySelector('.dlv-phone-wrap input') || document.querySelector('.dlv-form input'); const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(i, '01001234567'); i.dispatchEvent(new Event('input', { bubbles: true })); });
await sleep(1500);
await p.screenshot({ path: 'shots/p2-reorder.png' });

// 3. customers tag filter chips (filter to VIP)
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('العملاء'))?.click(); });
await sleep(1200);
await p.evaluate(() => { [...document.querySelectorAll('.cat-chip')].find(x => x.textContent.trim() === 'VIP')?.click(); });
await sleep(600);
await p.screenshot({ path: 'shots/p2-tag-filters.png' });

// 4. delivery report with by-zone table
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => /الدليفري|التوصيل/.test(x.textContent))?.click(); });
await sleep(1200);
await p.evaluate(() => { [...document.querySelectorAll('.cat-chip')].find(x => /التقرير|الطيارين|المناطق/.test(x.textContent))?.click(); });
await sleep(1500);
await p.screenshot({ path: 'shots/p2-zone-stats.png' });
await b.close();
console.log('done');
