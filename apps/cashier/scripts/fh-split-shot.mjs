import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
// go to POS
const navs = await page.$$('.nav-btn');
for (const n of navs) { const txt = await n.evaluate(el => el.textContent || ''); if (txt.includes('الكاشير')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1000));
// search and add a product
const search = await page.$('input[placeholder*="ابحث"]');
if (search) { await search.type('جمبري'); await new Promise(r => setTimeout(r, 900)); }
const tiles = await page.$$('.product-tile');
for (const tile of tiles) { const txt = await tile.evaluate(el => el.textContent || ''); if (txt.includes('جمبري')) { await tile.click(); break; } }
await new Promise(r => setTimeout(r, 500));
// if a weight modal opened (priced per kg), enter weight and confirm
const modalInput = await page.$('.modal input[type="number"], .modal input[inputmode]');
if (modalInput) {
  await modalInput.type('1.5');
  const mbtns = await page.$$('.modal button');
  for (const b of mbtns) { const txt = await b.evaluate(el => el.textContent || ''); if (txt.includes('إضافة') || txt.includes('تأكيد') || txt.includes('حفظ')) { await b.click(); break; } }
  await new Promise(r => setTimeout(r, 500));
}
// open pay modal: find checkout button in the cart
const btns = await page.$$('button');
for (const b of btns) { const txt = await b.evaluate(el => el.textContent || ''); if (txt.includes('دفع') || txt.includes('تحصيل')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 900));
// set split count 3
const inputs = await page.$$('.modal input');
for (const inp of inputs) { const ph = await inp.evaluate(el => el.placeholder || ''); if (ph === '2') { await inp.type('3'); break; } }
await new Promise(r => setTimeout(r, 600));
await page.screenshot({ path: 'shots/p16-d-splitbill.png' });
await browser.close();
console.log('done');
