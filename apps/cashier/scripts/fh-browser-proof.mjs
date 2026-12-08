#!/usr/bin/env node
// Browser proofs for checklist items 10 (XSS renders as text) and 12 (vault button, console errors).
// Runs against the disposable rig. Screenshots to /tmp/fh-proofs/.
import puppeteer from 'puppeteer-core';
import fs from 'fs';

const BASE = `http://127.0.0.1:${process.env.RIG_PORT || 4601}`;
const OUT = '/tmp/fh-proofs';
fs.mkdirSync(OUT, { recursive: true });

const consoleErrors = [];
const pageErrors = [];
let alertFired = null;

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-device-scale-factor=1'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 950 });
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)); });
page.on('pageerror', e => pageErrors.push(e.message.slice(0, 160)));
page.on('dialog', async d => { alertFired = d.message(); await d.dismiss(); });



// --- use API to create the XSS order, then view it in the UI ---
const loginRes = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) }).then(r => r.json());
const ownRes = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) }).then(r => r.json());
const PAYLOAD = '<script>alert("xss-pwned")</script>';
const prodRes = await fetch(`${BASE}/api/products`, { headers: { authorization: `Bearer ${loginRes.token}` } }).then(r => r.json());
const prod = (Array.isArray(prodRes) ? prodRes : prodRes.products).find(p => p.is_active && !p.sold_out_date);
const xorder = await fetch(`${BASE}/api/orders`, {
  method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${loginRes.token}` },
  body: JSON.stringify({ order_type: 'delivery', delivery_phone: '01055512345', delivery_name: PAYLOAD, notes: PAYLOAD, items: [{ product_id: prod.id, qty: 1 }] }),
}).then(r => r.json());
console.log('xss order:', xorder.receipt_no);

// --- item 10: open bills screen, confirm payload is inert text ---
await page.evaluateOnNewDocument(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); }, loginRes);
await page.goto(BASE, { waitUntil: 'networkidle0' });
// navigate to bills (الفواتير)
const navOk = await page.evaluate(() => {
  const b = [...document.querySelectorAll('.nav-btn')].find(e => /الفواتير/.test(e.textContent));
  if (b) { b.click(); return true; } return false;
});
await new Promise(r => setTimeout(r, 1500));
// find the XSS order row and open it
const found = await page.evaluate((rcpt) => {
  const els = [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && e.textContent.includes(rcpt));
  if (els.length) { els[0].click(); return true; } return false;
}, xorder.receipt_no);
await new Promise(r => setTimeout(r, 1200));
const domHasRaw = await page.evaluate(() => document.body.innerHTML.includes('&lt;script&gt;') || document.body.innerHTML.includes('<script>alert("xss-pwned")</script>'));
const textVisible = await page.evaluate(() => document.body.innerText.includes('xss-pwned'));
const scriptExecuted = alertFired !== null;
await page.screenshot({ path: `${OUT}/item10-xss-bill.png` });
console.log(`item10: nav=${navOk} foundOrder=${found} textVisible=${textVisible} scriptExecuted=${scriptExecuted} alert=${alertFired}`);

// --- item 12: vault button opens correctly ---
consoleErrors.length = 0; pageErrors.length = 0;
const page2 = await browser.newPage();
await page2.setViewport({ width: 1600, height: 950 });
page2.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)); });
page2.on('pageerror', e => pageErrors.push(e.message.slice(0, 160)));
await page2.evaluateOnNewDocument(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); }, ownRes);
await page2.goto(BASE, { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
const vaultClicked = await page2.evaluate(() => {
  const b = [...document.querySelectorAll('.nav-btn')].find(e => /التحصيلات/.test(e.textContent));
  if (b) { b.click(); return true; } return false;
});
await new Promise(r => setTimeout(r, 1800));
const vaultContent = await page2.evaluate(() => {
  const p = document.querySelector('.page');
  return p ? p.innerText.slice(0, 120) : '(no .page)';
});
await page2.screenshot({ path: `${OUT}/item12-vault.png` });
console.log(`item12: vaultNav=${vaultClicked} content="${vaultContent.split('\n')[0]}" consoleErr=${consoleErrors.length} pageErr=${pageErrors.length}`);
if (consoleErrors.length) console.log('console errors:', consoleErrors.slice(0, 5));
if (pageErrors.length) console.log('page errors:', pageErrors.slice(0, 5));

await browser.close();
console.log(`proofs in ${OUT}`);
