import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
page.setDefaultTimeout(8000);
let taps = 0;
const tapText = async (sel, frag, nth = 0) => {
  const els = await page.$$(sel);
  let n = 0;
  for (const e of els) {
    const t = await e.evaluate(el => el.textContent || '');
    if (t.includes(frag)) { if (n++ === nth) { await e.click(); taps++; return true; } }
  }
  return false;
};
// login: PIN path
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.setItem('fh-theme', 'light'));
await new Promise(r => setTimeout(r, 1000));
console.log('pick cashier:', await tapText('.pay-method', 'كاشير'));
for (const d of ['1', '1', '1', '1']) { const btns = await page.$$('button'); for (const b of btns) { const t = await b.evaluate(el => el.textContent || ''); if (t.trim() === d) { await b.click(); taps++; break; } } await new Promise(r => setTimeout(r, 250)); }
await new Promise(r => setTimeout(r, 1800));
console.log('after login url ok, taps so far:', taps);
await page.screenshot({ path: '/downloads/eou-1-home.png' });
// task 1: new order from home
console.log('new order btn:', await tapText('button', 'طلب جديد'));
await new Promise(r => setTimeout(r, 1200));
// add 2 items
console.log('item1:', await tapText('.pay-method, .prod-card, button', 'شوربة جمبري سادة'));
console.log('item2:', await tapText('.pay-method, .prod-card, button', 'أرز أبيض سادة'));
await new Promise(r => setTimeout(r, 800));
await page.screenshot({ path: '/downloads/eou-2-cart.png' });
console.log('pay btn:', await tapText('button', 'دفع'));
await new Promise(r => setTimeout(r, 900));
await page.screenshot({ path: '/downloads/eou-3-pay.png' });
console.log('confirm:', await tapText('button', 'تأكيد'));
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/eou-4-done.png' });
console.log('TOTAL TAPS (login excluded):', taps - 5);
await browser.close();
console.log('done');
