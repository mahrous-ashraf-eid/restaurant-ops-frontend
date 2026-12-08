// fh-clickall.mjs — click every visible button on every screen (real-user pass).
// Runs against a DISPOSABLE rig, never the live demo DB.
// Usage: RIG_PORT=4601 node scripts/fh-clickall.mjs [outdir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const PORT = process.env.RIG_PORT || 4601;
const B = `http://localhost:${PORT}`;
const OUT = process.argv[2] || '/tmp/fh-clickall';
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [];
const links = new Set();

const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) })).json();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', e => problems.push(['pageerror', e.message.slice(0, 200)]));
page.on('console', m => { if (m.type() === 'error') problems.push(['console', m.text().slice(0, 200)]); });
page.on('requestfailed', r => { if (!/favicon/.test(r.url())) problems.push(['reqfail', r.url().slice(0, 100)]); });
page.on('dialog', async d => { problems.push(['dialog', d.type(), d.message().slice(0, 80)]); await d.dismiss(); });
await page.evaluateOnNewDocument(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.goto(B, { waitUntil: 'networkidle0', timeout: 30000 });
await sleep(1000);

// collect links on every screen
async function collectLinks(tag) {
  const ls = await page.$$eval('a[href]', els => els.map(e => e.getAttribute('href')));
  ls.forEach(l => links.add(`${tag} -> ${l}`));
}

const navCount = await page.$$eval('.nav-btn', els => els.length);
for (let n = 0; n < navCount; n++) {
  try {
  const navs = await page.$$('.nav-btn');
  const label = (await navs[n].$eval('.nav-label', e => e.textContent.trim()).catch(() => `nav${n}`));
  await navs[n].click(); await sleep(900);
  await collectLinks(label);
  // click each visible enabled button inside the page content (not nav, not logout)
  let clicked = 0;
  for (let i = 0; i < 60; i++) {
    const btn = await page.evaluateHandle((idx) => {
      const els = [...document.querySelectorAll('.page button, .page [role=button], .modal button')]
        .filter(e => e.offsetParent !== null && !e.disabled && !e.closest('.nav') && !/logout|تسجيل الخروج/.test(e.textContent));
      return els[idx] || null;
    }, i);
    const el = btn.asElement();
    if (!el) break;
    const text = await page.evaluate(e => e.textContent.trim().slice(0, 40), el);
    const before = await page.evaluate(() => location.hash + document.querySelectorAll('.modal-backdrop').length);
    try {
      await el.click({ timeout: 1500 });
      clicked++;
      await sleep(450);
      const after = await page.evaluate(() => document.querySelectorAll('.modal-backdrop').length);
      if (String(after) !== String(before) && after > 0) {
        await page.screenshot({ path: `${OUT}/modal-${n}-${i}.png` }).catch(() => {});
        // close the modal: prefer a close/cancel button, else Escape
        const closed = await page.evaluate(() => {
          const c = [...document.querySelectorAll('.modal button')].find(b => /إلغاء|اغلاق|إغلاق|×|✕|لاحق/.test(b.textContent));
          if (c) { c.click(); return true; } return false;
        });
        if (!closed) await page.keyboard.press('Escape');
        await sleep(350);
      }
    } catch (e) { problems.push(['click-fail', label, text, e.message.slice(0, 80)]); }
  }
  console.log(`[${label}] clicked ${clicked} buttons`);
  } catch (e) { problems.push(['screen-fail', label, '', e.message.slice(0, 80)]); console.log(`[${label}] SCREEN-FAIL ${e.message.slice(0, 80)}`); }
}
console.log('\n=== links ==='); [...links].forEach(l => console.log(l));
console.log('\n=== problems ===');
const uniq = [...new Set(problems.map(p => p.join(' · ')))];
uniq.forEach(p => console.log(p));
console.log(`done: ${uniq.length} unique problems, shots in ${OUT}`);
await browser.close();
