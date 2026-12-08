import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 950, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', password: 'demo-manager-123', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
// click the shift banner / open shift button
const btns = await page.$$('button');
for (const b of btns) { const t = await b.evaluate(el => el.textContent || ''); if (t.includes('فتح وردية')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 2000));
await page.screenshot({ path: '/downloads/carry-1-open-modal.png' });
await browser.close();
console.log('done');
