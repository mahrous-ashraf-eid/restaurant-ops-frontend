import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.setItem('fh-theme', 'light'));
await page.reload({ waitUntil: 'networkidle0' });
await page.screenshot({ path: 'shots/p13-d-login-hint.png' });
// login as cashier to test cashier view
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
await page.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
// search for a daily-price fish
const search = await page.$('input[placeholder*="ابحث"]');
if (search) { await search.type('بوري'); await new Promise(r => setTimeout(r, 900)); }
// tap the product tile
const tiles = await page.$$('.product-tile');
for (const tile of tiles) { const txt = await tile.evaluate(el => el.textContent || ''); if (txt.includes('بوري')) { await tile.click(); break; } }
await new Promise(r => setTimeout(r, 800));
await page.screenshot({ path: 'shots/p13-d-dailyprice-helper.png' });
await browser.close();
console.log('done');
