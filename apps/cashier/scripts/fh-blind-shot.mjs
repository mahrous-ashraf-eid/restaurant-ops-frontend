import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'cashier', password: 'demo-cashier-123', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
const navs = await page.$$('.nav-btn');
for (const n of navs) { const txt = await n.evaluate(el => el.textContent || ''); if (txt.includes('الورديات')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1200));
const btns = await page.$$('button');
for (const b of btns) { const txt = await b.evaluate(el => el.textContent || ''); if (txt.includes('تقرير X')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 1000));
await page.screenshot({ path: 'shots/p33-blind-x.png' });
await browser.close();
console.log('done');
