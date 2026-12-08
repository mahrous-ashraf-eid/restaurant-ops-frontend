import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'demo-owner-123', branch: 'b1' }) })).json();
if (!login || !login.token) { console.log('LOGIN FAILED', JSON.stringify(login).slice(0,200)); process.exit(1); }
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
const navs = await page.$$('.nav-btn');
let clicked = false;
for (const n of navs) { const txt = await n.evaluate(el => el.textContent || ''); if (txt.includes('مزامنة')) { await n.click(); clicked = true; break; } }
console.log('nav clicked:', clicked);
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/p35-outbox.png' });
await browser.close();
console.log('done');
