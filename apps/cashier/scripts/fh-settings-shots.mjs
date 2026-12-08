import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const errs = [];
p.on('pageerror', e => errs.push(e.message));
const u = await fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) }).then(r => r.json());
await p.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
await p.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), u);
await p.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الإعدادات'))?.click(); });
await new Promise(r => setTimeout(r, 1200));
// users + perms section
await p.evaluate(() => { [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'الصلاحيات')?.scrollIntoView({ block: 'center' }); });
await new Promise(r => setTimeout(r, 400));
await p.screenshot({ path: 'shots/s01-users-roles.png' });
// open perms modal for a manager user: add one first via API
const tok = u.token;
const nm = await fetch('http://localhost:4600/api/users', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok }, body: JSON.stringify({ name: 'مدير كاشير تجريبي', role: 'manager', pin: '3333', perms: { menu_edit: 1, prices_edit: 1, tables_manage: 1, settings_edit: 0, users_manage: 0, reports_view: 1, discounts_apply: 1, voids_refunds: 0 } }) }).then(r => r.json());
console.log('created mgr', nm.id);
await p.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
await p.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(x => x.textContent.includes('الإعدادات'))?.click(); });
await new Promise(r => setTimeout(r, 1000));
await p.evaluate(() => { [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'الصلاحيات')?.click(); });
await new Promise(r => setTimeout(r, 600));
await p.screenshot({ path: 'shots/s02-perms-modal.png' });
await p.evaluate(() => { document.querySelector('.modal .modal-close, .modal button')?.click(); });
await new Promise(r => setTimeout(r, 300));
// printers section
await p.evaluate(() => { [...document.querySelectorAll('h3')].find(x => x.textContent.includes('الطابعات'))?.scrollIntoView({ block: 'start' }); });
await new Promise(r => setTimeout(r, 400));
await p.evaluate(() => { const i = document.querySelectorAll('input[dir="ltr"]')[0]; if (i) { const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(i, '127.0.0.1:9100'); i.dispatchEvent(new Event('input', { bubbles: true })); } });
await new Promise(r => setTimeout(r, 300));
await p.screenshot({ path: 'shots/s03-printers.png' });
console.log('ERRORS:', JSON.stringify(errs));
await b.close();
