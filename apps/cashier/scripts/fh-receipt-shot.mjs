import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
for (const n of await page.$$('.nav-btn')) { const t = await n.evaluate(el => el.textContent || ''); if (t.includes('الفواتير')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 2000));
// open the first paid bill's receipt
for (const b of await page.$$('button')) { const t = await b.evaluate(el => el.textContent || ''); if (t.includes('إيصال') || t.includes('عرض')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/logo-4-receipt.png' });
// 80mm print emulation
await page.emulateMediaType('print');
await new Promise(r => setTimeout(r, 800));
await page.setViewport({ width: 480, height: 1200, deviceScaleFactor: 1 });
await new Promise(r => setTimeout(r, 500));
await page.screenshot({ path: '/downloads/logo-5-receipt-print.png' });
await browser.close();
console.log('done');
