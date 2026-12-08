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
// task 4: assign rider
for (const n of await page.$$('.nav-btn')) { const t = await n.evaluate(el => el.textContent || ''); if (t.includes('الدليفري')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
const sel = await page.$('select');
if (sel) {
  const opts = await sel.$$eval('option', os => os.map(o => o.textContent));
  console.log('rider dropdown options:', JSON.stringify(opts));
  await sel.select((await sel.$$eval('option', os => os.filter(o => o.textContent.includes('كريم')).map(o => o.value)))[0]);
  await new Promise(r => setTimeout(r, 1000));
}
await page.screenshot({ path: '/downloads/eou-8-rider.png' });
// task 5: reprint
for (const n of await page.$$('.nav-btn')) { const t = await n.evaluate(el => el.textContent || ''); if (t.includes('الفواتير')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
for (const b of await page.$$('button')) { const t = await b.evaluate(el => el.textContent || ''); if (t.trim() === 'عرض') { await b.click(); break; } }
await new Promise(r => setTimeout(r, 1200));
for (const b of await page.$$('button')) { const t = await b.evaluate(el => el.textContent || ''); if (t.trim() === 'طباعة') { await b.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/eou-9-reprint.png' });
await browser.close();
console.log('done');
