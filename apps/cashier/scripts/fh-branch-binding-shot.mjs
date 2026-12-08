import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 });
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.setItem('fh-theme', 'light'));
await new Promise(r => setTimeout(r, 1200));
// pick the cashier PIN user -> branch picker should narrow to Branch 1 only
const btns = await page.$$('.pay-method');
for (const b of btns) { const t = await b.evaluate(el => el.textContent || ''); if (t.includes('كاشير')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 900));
await page.screenshot({ path: '/downloads/p37-binding-login.png' });
const branchLabels = await page.$$eval('.pay-method', els => els.map(e => (e.textContent || '').trim()));
console.log('login buttons visible:', JSON.stringify(branchLabels));

// owner login -> settings -> users table bindings column
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'demo-owner-123', branch: 'b1' }) })).json();
await page.evaluate(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
for (const n of await page.$$('.nav-btn')) { const t = await n.evaluate(el => el.textContent || ''); if (t.includes('إعدادات') || t.includes('Settings')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
// open bindings modal for the cashier row
let opened = false;
for (const tr of await page.$$('tr')) {
  const t = await tr.evaluate(el => el.textContent || '');
  if (t.includes('كاشير')) {
    const b = await tr.$('button');
    if (b) { await b.click(); opened = true; break; }
  }
}
await new Promise(r => setTimeout(r, 900));
await page.screenshot({ path: '/downloads/p38-binding-settings.png' });
console.log('modal opened:', opened);
await browser.close();
console.log('done');
