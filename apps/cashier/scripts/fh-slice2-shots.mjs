import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.setItem('fh-theme', 'light'));
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 800));
// 1. login page - PIN tab (default)
await page.screenshot({ path: 'shots/p14-d-login-pin.png' });
// 2. username/password tab
const tabs = await page.$$('.pay-method');
for (const tab of tabs) { const txt = await tab.evaluate(el => el.textContent || ''); if (txt.includes('يوزر') || txt.includes('اسم المستخدم')) { await tab.click(); break; } }
await new Promise(r => setTimeout(r, 500));
await page.screenshot({ path: 'shots/p14-d-login-user.png' });
// 3. owner login -> settings -> users + roles matrix
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'demo-owner-123', branch: 'b1' }) })).json();
await page.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
const navs = await page.$$('.nav-btn');
for (const n of navs) { const txt = await n.evaluate(el => el.textContent || ''); if (txt.includes('الإعدادات')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1200));
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await new Promise(r => setTimeout(r, 900));
await page.screenshot({ path: 'shots/p14-d-roles-matrix.png' });
// 4. add-user form
const btns = await page.$$('button');
for (const b of btns) { const txt = await b.evaluate(el => el.textContent || ''); if (txt.includes('إضافة مستخدم') || txt.includes('مستخدم جديد')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 600));
await page.screenshot({ path: 'shots/p14-d-adduser.png' });
// 5. phone view: cashier nav gating
const page2 = await browser.newPage();
await page2.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await page2.goto(B, { waitUntil: 'networkidle0' });
const clogin = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
await page2.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, clogin);
await page2.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
await page2.screenshot({ path: 'shots/p14-p-cashier-nav.png' });
await browser.close();
console.log('done');
