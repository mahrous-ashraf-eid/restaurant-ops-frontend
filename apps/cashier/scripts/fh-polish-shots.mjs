import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const errs = [];
p.on('pageerror', e => errs.push(e.message));
const u = await fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) }).then(r => r.json());
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1600));
await p.screenshot({ path: 'shots/p01-pos.png' });

// add two items to the cart: click first two product tiles
await p.evaluate(() => { document.querySelectorAll('.products-grid .product-tile')[0]?.click(); });
await new Promise(r => setTimeout(r, 200));
await p.evaluate(() => { document.querySelectorAll('.products-grid .product-tile')[1]?.click(); });
await new Promise(r => setTimeout(r, 500));
await p.screenshot({ path: 'shots/p02-cart.png' });

// cashier discount -> manager PIN gate should appear
await p.evaluate(() => { [...document.querySelectorAll('.cart-discount button')].find(x => x.textContent.trim() === '10%')?.click(); });
await new Promise(r => setTimeout(r, 500));
await p.screenshot({ path: 'shots/p03-manager-pin.png' });

// enter manager PIN 2222 via the pad
for (const d of ['2','2','2','2']) {
  await p.evaluate(d => { [...document.querySelectorAll('.modal button')].find(x => x.textContent.trim() === d)?.click(); }, d);
  await new Promise(r => setTimeout(r, 120));
}
await new Promise(r => setTimeout(r, 600));
await p.screenshot({ path: 'shots/p04-discount-applied.png' });

// pay
await p.evaluate(() => { [...document.querySelectorAll('.cart-actions button')].find(x => x.textContent.includes('دفع'))?.click(); });
await new Promise(r => setTimeout(r, 700));
await p.screenshot({ path: 'shots/p05-payment.png' });
// exact cash then confirm
await p.evaluate(() => { [...document.querySelectorAll('.quick-cash button')][0]?.click(); });
await new Promise(r => setTimeout(r, 200));
await p.evaluate(() => { [...document.querySelectorAll('.modal button')].find(x => x.textContent.includes('تأكيد الدفع'))?.click(); });
await new Promise(r => setTimeout(r, 600));
await p.screenshot({ path: 'shots/p06-pay-success.png' });
await new Promise(r => setTimeout(r, 1000));
await p.screenshot({ path: 'shots/p07-receipt.png' });
await p.evaluate(() => { [...document.querySelectorAll('.modal button')].find(x => x.textContent.includes('بيع تاني'))?.click(); });
await new Promise(r => setTimeout(r, 800));
// recent strip after sale
await p.screenshot({ path: 'shots/p08-recent.png' });

// shifts screen: drawer buttons
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الورديات'))?.click(); });
await new Promise(r => setTimeout(r, 1000));
await p.screenshot({ path: 'shots/p09-shifts.png' });
// pay-in modal
await p.evaluate(() => { [...document.querySelectorAll('.drawer-btn')].find(x => x.textContent.includes('إيداع'))?.click(); });
await new Promise(r => setTimeout(r, 500));
await p.screenshot({ path: 'shots/p10-payin.png' });
await p.keyboard.press('Escape');
// X report with print options
await p.evaluate(() => { [...document.querySelectorAll('.toolbar button')].find(x => x.textContent.includes('تقرير X'))?.click(); });
await new Promise(r => setTimeout(r, 800));
await p.screenshot({ path: 'shots/p11-xreport.png' });

console.log('errors:', errs.length ? errs : 'none');
await b.close();
