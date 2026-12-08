import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', password: 'demo-manager-123', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1400));
for (const n of await page.$$('.nav-btn')) { const t = await n.evaluate(el => el.textContent || ''); if (t.includes('أسعار اليوم')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/eou-5-prices.png' });
const inputs = await page.$$('input[type="number"]');
console.log('price inputs:', inputs.length);
if (inputs.length) {
  await inputs[0].click({ clickCount: 3 });
  await inputs[0].type('245');
  await page.keyboard.press('Enter'); // should chain to next
  await page.keyboard.type('310');
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/eou-6-prices-dirty.png' });
  let saved = false;
  for (const b of await page.$$('button')) { const t = await b.evaluate(el => el.textContent || ''); if (t.includes('حفظ الكل')) { await b.click(); saved = true; break; } }
  await new Promise(r => setTimeout(r, 1800));
  console.log('save clicked:', saved);
  await page.screenshot({ path: '/downloads/eou-7-prices-saved.png' });
}
await browser.close();
console.log('done');
