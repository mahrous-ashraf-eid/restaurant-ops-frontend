import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const errs = [];
p.on('pageerror', e => errs.push(e.message));
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });

// 1. login screen (branch picker)
await p.goto('http://localhost:4601', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 800));
await p.screenshot({ path: 'shots/f01-login.png' });

// login as cashier on b1
const u = await fetch('http://localhost:4601/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) }).then(r => r.json());
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
await p.screenshot({ path: 'shots/f02-pos.png' });

// 3. daily price modal: tap بلطي (daily price fish)
await p.evaluate(() => {
  [...document.querySelectorAll('.cat-chip')].find(x => x.textContent.includes('أسماك'))?.click();
});
await new Promise(r => setTimeout(r, 800));
await p.evaluate(() => {
  const tile = [...document.querySelectorAll('.product-tile')].find(x => x.querySelector('.p-name')?.textContent.trim() === 'سمك بلطي مشوي');
  tile?.click();
});
await new Promise(r => setTimeout(r, 700));
await p.screenshot({ path: 'shots/f03-dailyprice.png' });
await p.keyboard.press('Escape');
await p.evaluate(() => document.querySelector('.modal-x')?.click());
await new Promise(r => setTimeout(r, 400));

// 4. add a tray to cart and open payment modal
await p.evaluate(() => { [...document.querySelectorAll('.cat-chip')].find(x => x.textContent.trim() === 'الكل')?.click(); });
await new Promise(r => setTimeout(r, 800));
await p.evaluate(() => {
  const tile = [...document.querySelectorAll('.product-tile')].find(x => x.textContent.includes('سمك بلطي مشوي'));
  tile?.click();
});
await new Promise(r => setTimeout(r, 500));
await p.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find(x => x.className.includes('btn-primary') && x.closest('.cart-panel'));
  btn?.click();
});
await new Promise(r => setTimeout(r, 700));
await p.screenshot({ path: 'shots/f04-payment.png' });
await p.evaluate(() => document.querySelector('.modal-x')?.click());
await new Promise(r => setTimeout(r, 400));

// 5. vault screen
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('التحصيلات'))?.click(); });
await new Promise(r => setTimeout(r, 900));
await p.screenshot({ path: 'shots/f05-vault.png' });

console.log('console errors:', errs.length ? errs : 'none');
await b.close();
