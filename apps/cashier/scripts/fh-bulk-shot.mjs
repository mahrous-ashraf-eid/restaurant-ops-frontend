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
for (const n of navs) { const txt = await n.evaluate(el => el.textContent || ''); if (txt.includes('أسعار اليوم')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1200));
// type a price in the first two rows so the save-all counter shows
const inputs = await page.$$('input[type="number"]');
if (inputs[0]) { await inputs[0].click({ clickCount: 3 }); await inputs[0].type('321.5'); }
if (inputs[1]) { await inputs[1].click({ clickCount: 3 }); await inputs[1].type('299'); }
await new Promise(r => setTimeout(r, 500));
await page.screenshot({ path: 'shots/p20-d-bulk-prices.png' });
await browser.close();
console.log('done');
