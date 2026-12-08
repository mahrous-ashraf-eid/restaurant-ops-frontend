import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
page.on('response', r => { if (r.url().includes('checklist')) console.log('RESP:', r.status(), r.url()); });
page.on('console', m => { if (m.type() === 'error') console.log('ERR:', m.text().slice(0, 150)); });
await page.setViewport({ width: 1440, height: 900 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'cashier', password: 'demo-cashier-123', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1000));
const navs = await page.$$('.nav-btn');
for (const n of navs) { const txt = await n.evaluate(el => el.textContent || ''); if (txt.includes('الورديات')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 2000));
const has = await page.evaluate(() => document.body.innerText.includes('قائمة اليوم'));
console.log('card visible:', has);
await browser.close();
