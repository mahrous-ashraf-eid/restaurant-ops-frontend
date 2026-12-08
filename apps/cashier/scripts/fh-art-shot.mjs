import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', password: 'demo-manager-123', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1300));
for (const n of await page.$$('.nav-btn')) { const t = await n.evaluate(el => el.textContent || ''); if (t.includes('الكاشير')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1300));
await page.screenshot({ path: '/downloads/art-pos-light.png' });
// dark theme
await page.evaluate(() => { localStorage.setItem('fh-theme', 'dark'); });
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1300));
await page.screenshot({ path: '/downloads/art-pos-dark.png' });
// kitchen empty: use b3 (no active kitchen orders)... stay b1 has 2; switch branch via login
const login2 = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'demo-owner-123', branch: 'b4' }) })).json();
await page.evaluate(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login2);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1300));
for (const n of await page.$$('.nav-btn')) { const t = await n.evaluate(el => el.textContent || ''); if (t.includes('مطبخ')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1300));
await page.screenshot({ path: '/downloads/art-kitchen-dark.png' });
await browser.close();
console.log('done');
