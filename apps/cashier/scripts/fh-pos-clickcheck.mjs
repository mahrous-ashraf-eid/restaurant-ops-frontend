#!/usr/bin/env node
// Targeted POS-screen click check (the generic clicker misses .pos-wrap).
import puppeteer from 'puppeteer-core';
const BASE = `http://127.0.0.1:${process.env.RIG_PORT || 4601}`;
const login = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const problems = [];
page.on('pageerror', e => problems.push(['pageerror', e.message.slice(0, 160)]));
page.on('console', m => { if (m.type() === 'error') problems.push(['console', m.text().slice(0, 160)]); });
page.on('requestfailed', r => { if (!/favicon/.test(r.url())) problems.push(['reqfail', r.url().slice(0, 100)]); });
page.on('dialog', async d => { problems.push(['dialog', d.message().slice(0, 80)]); await d.dismiss(); });
await page.evaluateOnNewDocument(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.goto(BASE, { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 800));
// go to POS (الكاشير)
await page.evaluate(() => { const b = [...document.querySelectorAll('.nav-btn')].find(e => /الكاشير/.test(e.textContent)); if (b) b.click(); });
await new Promise(r => setTimeout(r, 1500));
const count = await page.evaluate(() => [...document.querySelectorAll('.pos-wrap button')].filter(e => e.offsetParent && !e.disabled).length);
console.log('POS visible buttons:', count);
let clicked = 0, failed = 0;
for (let i = 0; i < Math.min(count, 80); i++) {
  try {
    const ok = await page.evaluate((idx) => {
      const els = [...document.querySelectorAll('.pos-wrap button')].filter(e => e.offsetParent && !e.disabled);
      const el = els[idx];
      if (!el) return null;
      const t = el.textContent.trim().slice(0, 30);
      el.click();
      return t;
    }, i);
    if (ok === null) break;
    clicked++;
    await new Promise(r => setTimeout(r, 250));
    // dismiss any modal that opened (do not confirm destructive actions)
    const dismissed = await page.evaluate(() => {
      const mb = document.querySelector('.modal-backdrop');
      if (!mb) return false;
      const c = [...mb.querySelectorAll('button')].find(b => /إلغاء|اغلاق|إغلاق|×|✕/.test(b.textContent));
      if (c) c.click(); else mb.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return true;
    });
    if (dismissed) await new Promise(r => setTimeout(r, 250));
  } catch (e) { failed++; problems.push(['click-fail', i, e.message.slice(0, 80)]); }
}
await page.screenshot({ path: '/tmp/fh-proofs/pos-after-clicks.png' });
console.log(`clicked ${clicked}, failed ${failed}`);
console.log('problems:', problems.length ? JSON.stringify(problems.slice(0, 8)) : 'none');
await browser.close();
