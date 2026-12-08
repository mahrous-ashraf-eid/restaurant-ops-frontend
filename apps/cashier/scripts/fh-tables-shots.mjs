import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const errs = [];
p.on('pageerror', e => errs.push(e.message));
const login = async (user_id, pin) => fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id, pin, branch: 'b1' }) }).then(r => r.json());
const u = await login(2, '1111');
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));

// tables screen with floor tabs
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الطاولات') || x.textContent.includes('ترابيز') || x.textContent.includes('Tables'))?.click(); });
await new Promise(r => setTimeout(r, 1200));
await p.screenshot({ path: 'shots/t01-tables-floor1.png' });
// floor 3 tab
await p.evaluate(() => { [...document.querySelectorAll('.floor-tabs .cat-chip')].find(x => x.textContent.includes('3'))?.click(); });
await new Promise(r => setTimeout(r, 400));
await p.screenshot({ path: 'shots/t02-tables-floor3.png' });
// back to floor 1, tap a free table -> POS with dineIn + table set
await p.evaluate(() => { [...document.querySelectorAll('.floor-tabs .cat-chip')].find(x => x.textContent.includes('1'))?.click(); });
await new Promise(r => setTimeout(r, 300));
await p.evaluate(() => { document.querySelector('.table-card')?.click(); });
await new Promise(r => setTimeout(r, 1400));
await p.screenshot({ path: 'shots/t03-pos-table-open.png' });
// add two items and hold to the table
await p.evaluate(() => { document.querySelectorAll('.products-grid .product-tile')[0]?.click(); });
await new Promise(r => setTimeout(r, 250));
await p.evaluate(() => { document.querySelectorAll('.products-grid .product-tile')[1]?.click(); });
await new Promise(r => setTimeout(r, 250));
await p.evaluate(() => { [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'تعليق')?.click(); });
await new Promise(r => setTimeout(r, 500));
await p.evaluate(() => { [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'تأكيد')?.click(); });
await new Promise(r => setTimeout(r, 1200));
// back to tables: occupied
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الطاولات'))?.click(); });
await new Promise(r => setTimeout(r, 1200));
await p.screenshot({ path: 'shots/t04-table-occupied.png' });
// tap occupied table -> order modal with settle
await p.evaluate(() => { document.querySelector('.table-card.occupied, .table-card.bill')?.click(); });
await new Promise(r => setTimeout(r, 900));
await p.screenshot({ path: 'shots/t05-table-order-modal.png' });
// settle -> POS cart loaded
await p.evaluate(() => { [...document.querySelectorAll('.modal button')].find(x => x.textContent.includes('تحصيل') || x.textContent.includes('Settle'))?.click(); });
await new Promise(r => setTimeout(r, 1400));
await p.screenshot({ path: 'shots/t06-pos-settle-cart.png' });
// pay: open pay modal, choose cash full
await p.evaluate(() => { [...document.querySelectorAll('button')].find(x => x.textContent.trim().startsWith('دفع') || x.textContent.trim().startsWith('Pay'))?.click(); });
await new Promise(r => setTimeout(r, 800));
await p.screenshot({ path: 'shots/t07-pay-modal.png' });
await p.evaluate(() => { [...document.querySelectorAll('.modal button')].find(x => x.textContent.includes('بالظبط') || x.textContent.toLowerCase().includes('exact'))?.click(); });
await new Promise(r => setTimeout(r, 400));
await p.evaluate(() => { [...document.querySelectorAll('.modal button')].find(x => x.textContent.includes('تأكيد الدفع'))?.click(); });
await new Promise(r => setTimeout(r, 600));
await p.screenshot({ path: 'shots/t08-pay-success.png' });
await new Promise(r => setTimeout(r, 1200));
// tables: free again
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الطاولات'))?.click(); });
await new Promise(r => setTimeout(r, 1200));
await p.screenshot({ path: 'shots/t09-table-free-again.png' });
console.log('ERRORS:', JSON.stringify(errs));
await b.close();
