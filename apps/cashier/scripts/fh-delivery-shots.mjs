import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const errs = [];
p.on('pageerror', e => errs.push(e.message));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const login = async (user_id, pin) => fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id, pin, branch: 'b1' }) }).then(r => r.json());
const u = await login(1, '2222');
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await sleep(1500);

// 1. POS delivery form: pick delivery type, type a known phone → customer card
await p.evaluate(() => { [...document.querySelectorAll('.type-btn')].find(x => x.textContent.includes('دليفري'))?.click(); });
await sleep(600);
await p.screenshot({ path: 'shots/d01-type-picker.png' });
await p.evaluate(() => { const inp = document.querySelector('.dlv-phone-wrap input'); inp.focus(); });
await p.type('.dlv-phone-wrap input', '01001234567', { delay: 25 });
await sleep(900);
await p.screenshot({ path: 'shots/d02-lookup-card.png' });

// 2. pick a saved address chip → structured fields + zone fee fill
await p.evaluate(() => { document.querySelector('.cc-addrs .cat-chip')?.click(); });
await sleep(500);
await p.screenshot({ path: 'shots/d03-address-picked.png' });

// 3. delivery board
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الدليفري'))?.click(); });
await sleep(1400);
await p.screenshot({ path: 'shots/d04-board.png' });

// 4. rider report
await p.evaluate(() => { [...document.querySelectorAll('.toolbar .cat-chip')].find(x => x.textContent.includes('تقرير الطيارين'))?.click(); });
await sleep(800);
await p.screenshot({ path: 'shots/d05-rider-report.png' });

// 5. settle tab + modal
await p.evaluate(() => { [...document.querySelectorAll('.toolbar .cat-chip')].find(x => x.textContent.includes('تسوية الطيار'))?.click(); });
await sleep(800);
await p.evaluate(() => { [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'تسوية' && !x.disabled)?.click(); });
await sleep(600);
await p.screenshot({ path: 'shots/d06-settle.png' });
await p.keyboard.press('Escape');
await p.evaluate(() => { document.querySelector('.modal-close, [aria-label=close]')?.click(); });
await sleep(300);

// 6. customers list with tags
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('العملاء'))?.click(); });
await sleep(1200);
await p.screenshot({ path: 'shots/d07-customers.png' });

// 7. new-customer state in POS (unknown phone)
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الكاشير'))?.click(); });
await sleep(1000);
await p.evaluate(() => { [...document.querySelectorAll('.type-btn')].find(x => x.textContent.includes('دليفري'))?.click(); });
await sleep(500);
await p.evaluate(() => { const i = document.querySelector('.dlv-phone-wrap input'); i.focus(); });
await p.type('.dlv-phone-wrap input', '01099998888', { delay: 25 });
await sleep(800);
await p.screenshot({ path: 'shots/d08-new-customer.png' });

console.log('errors:', errs.length ? errs : 'none');
await b.close();
