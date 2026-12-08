import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await sleep(1500);
for (const [nav, file] of [['الفواتير', 'walk-bills.png'], ['الورديات', 'walk-shifts.png'], ['الطاولات', 'walk-tables.png']]) {
  await page.evaluate((nav) => { [...document.querySelectorAll('.nav-btn')].find(n => (n.textContent || '').includes(nav))?.click(); }, nav);
  await sleep(2200);
  await page.screenshot({ path: '/downloads/' + file });
}
await browser.close();
console.log('done');
