import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', password: 'demo-manager-123', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
const navs = await page.$$('.nav-btn');
for (const n of navs) { const txt = await n.evaluate(el => el.textContent || ''); if (txt.includes('التقارير')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 2000));
await page.evaluate(() => { for (const el of document.querySelectorAll("div")) { if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = el.scrollHeight; } window.scrollTo(0, document.body.scrollHeight); });
await new Promise(r => setTimeout(r, 600));
await page.screenshot({ path: 'shots/p22-analysis.png', fullPage: true });
await browser.close();
console.log('done');
