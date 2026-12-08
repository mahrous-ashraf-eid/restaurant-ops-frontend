#!/usr/bin/env node
// Warehouse card proofs: linked state + "غير مرتبط" state on the Home screen (rig).
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const BASE = `http://127.0.0.1:${process.env.RIG_PORT || 4601}`;
const OUT = '/tmp/fh-proofs';
fs.mkdirSync(OUT, { recursive: true });

const login = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', e => errs.push(e.message.slice(0, 120)));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 120)); });
await page.evaluateOnNewDocument(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);

// linked state (mock is up)
await page.goto(BASE, { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 2500));
const linkedText = await page.evaluate(() => document.body.innerText.includes('المخزن المركزي') ? document.body.innerText.split('المخزن المركزي')[1].slice(0, 200) : null);
await page.screenshot({ path: OUT + '/wh-linked.png' });
console.log('linked card present:', !!linkedText);
if (linkedText) console.log('card excerpt:', linkedText.replace(/\n/g, ' | ').slice(0, 160));

// unlinked state (toggle mock down)
await fetch('http://127.0.0.1:3007/__toggle');
await new Promise(r => setTimeout(r, 8000)); // rig polls every 5s in test mode
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 2500));
const unlinked = await page.evaluate(() => document.body.innerText.includes('غير مرتبط بالمخزن المركزي'));
await page.screenshot({ path: OUT + '/wh-unlinked.png' });
console.log('unlinked state visible:', unlinked);
await fetch('http://127.0.0.1:3007/__toggle'); // mock back up
console.log('console/page errors:', errs.length ? errs : 'none');
await browser.close();
