import fs from 'node:fs';
import { execSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { launch, sleep, hover, click, clickText, byText, nav, scrollPage, B } from './lib.mjs';

const OUT = '/downloads/cashier-video/clips-shorts/', SHOTS = '/downloads/cashier-video/shots/';
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true });
const only = process.argv[2] ? process.argv[2].split(',') : null;

async function cap(page, name, seconds, fn) {
  const dir = `/tmp/frames-${name}`; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const client = await page.createCDPSession();
  let n = 0;
  client.on('Page.screencastFrame', ev => {
    const idx = n++;
    fs.writeFile(`${dir}/${String(idx).padStart(5, '0')}.jpg`, Buffer.from(ev.data, 'base64'), () => {});
    client.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
  });
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 72, everyNthFrame: 1 });
  await page.evaluate(() => { // force steady repaints -> steady frames
    const c = document.getElementById('__cur');
    if (c && !window.__drive) window.__drive = setInterval(() => { c.style.filter = c.style.filter ? '' : 'brightness(0.999)'; }, 100);
  });
  const t0 = Date.now();
  try { await fn(); } catch (e) { console.log('ACT-ERR', name, e.message); }
  const remain = seconds * 1000 - (Date.now() - t0);
  if (remain > 0) await sleep(remain);
  await page.evaluate(() => { if (window.__drive) { clearInterval(window.__drive); window.__drive = null; } });
  await sleep(300);
  await client.send('Page.stopScreencast').catch(() => {});
  await sleep(700); // let pending writes land
  const count = fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).length;
  if (count < 8) { console.log('FEW-FRAMES', name, count); return false; }
  const fps = Math.max(6, Math.round(count / seconds));
  execSync(`ffmpeg -y -v error -framerate ${fps} -i ${dir}/%05d.jpg -vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=white,format=yuv420p" -t ${seconds} -c:v libx264 -preset veryfast -crf 20 ${OUT}${name}.mp4`);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('CLIP', name, count + 'f@' + fps, seconds + 's');
  return true;
}
async function shot(page, name) { await page.screenshot({ path: SHOTS + name + '.png' }); console.log('shot', name); }
async function esc(page) { await page.keyboard.press('Escape'); await sleep(450); const x = await page.$('.modal-x'); if (x) await x.click().catch(() => {}); await sleep(450); }

const { browser, page } = await launch();
const S = {};
S.c01 = () => cap(page, 'c01', 9, async () => { await shot(page, '01-الرئيسية'); await hover(page, await page.$('.page-title') || page, 1500).catch(() => {}); await scrollPage(page, 300, 1200); });
S.c02 = () => cap(page, 'c02', 11, async () => { await scrollPage(page, -999, 700); const cards = await page.$$('.stat-card, .card'); for (const c of cards.slice(0, 3)) await hover(page, c, 1100); await scrollPage(page, 650, 1100); await shot(page, '01b-الرئيسية-الرسم'); });
S.c03 = () => cap(page, 'c03', 8, async () => { await nav(page, 'الكاشير'); const chips = await page.$$('.cat-chip'); if (chips[1]) await click(page, chips[1], 1200); await shot(page, '15-الكاشير'); const t = await page.$$('.product-tile'); if (t[0]) await hover(page, t[0], 900); });
S.c04 = () => cap(page, 'c04', 8, async () => {
  const picks = await page.evaluate(async () => { const r = await fetch('/api/products').then(r => r.json()).catch(() => []); return (Array.isArray(r) ? r : r.products || []).filter(p => p.is_active && p.price < 900 && p.price > 30).slice(0, 2).map(p => p.name_ar); });
  for (const nm of picks) { const t = await byText(page, '.product-tile', nm, false); if (t) await click(page, t, 700); }
  await shot(page, '15b-الكاشير-سلة'); const cart = await page.$('.cart-panel'); if (cart) await hover(page, cart, 1600); });
S.c05 = () => cap(page, 'c05', 7.5, async () => {
  const payBtn = await page.evaluateHandle(() => [...document.querySelectorAll('button.btn-primary')].find(b => /ادفع|دفع/.test(b.textContent || ''))).then(h => h.asElement());
  if (payBtn) { await click(page, payBtn, 1500); await shot(page, '15c-الكاشير-دفع');
    const conf = await page.$('.pay-confirm'); if (conf) await click(page, conf, 2400);
    await shot(page, '15d-الكاشير-إيصال'); await sleep(1000); await esc(page); } });
S.c06 = () => cap(page, 'c06', 7.5, async () => { await nav(page, 'الفواتير'); await shot(page, '02-الفواتير'); const rows = await page.$$('.cardify tbody tr, .card'); if (rows[0]) await hover(page, rows[0], 1200); if (rows[1]) await hover(page, rows[1], 1100); });
S.c07 = () => cap(page, 'c07', 9, async () => { await clickText(page, 'button', 'عرض', true, 1500); await shot(page, '02b-الفاتورة-عرض');
  const reBtn = await byText(page, 'button', 'إعادة طباعة', true); if (reBtn) { await click(page, reBtn, 1300);
    const inp = await page.$('.modal input'); if (inp) { await click(page, inp, 350); await page.keyboard.type('العميل طلب نسخة تانية', { delay: 60 }); await sleep(700); await shot(page, '02d-إعادة-الطباعة-سبب'); }
    await esc(page); } await esc(page); });
S.c08 = () => cap(page, 'c08', 8.5, async () => { await nav(page, 'الطاولات'); await shot(page, '03-الطاولات'); const cards = await page.$$('.table-card, .card'); for (const c of cards.slice(0, 3)) await hover(page, c, 700);
  const occ = await byText(page, '.table-card, .card', 'مشغول', false); if (occ) { await click(page, occ, 1600); await shot(page, '03b-طاولة-مشغولة'); } });
S.c08b = () => cap(page, 'c08b', 10.5, async () => { const mv = await byText(page, 'button', 'نقل الطاولة', false);
  if (mv) { await click(page, mv, 1500); await shot(page, '03c-نقل-طاولة'); const tgt = (await page.$$('.modal .table-card, .modal button')).slice(1)[0]; if (tgt) await hover(page, tgt, 1500); await esc(page); } await esc(page); });
S.c09 = () => cap(page, 'c09', 10, async () => { await nav(page, 'مطبخ'); await sleep(800); await shot(page, '04-المطبخ-اللوحة'); const cards = await page.$$('.k-card, .card'); for (const c of cards.slice(0, 3)) await hover(page, c, 800); await scrollPage(page, 420, 900); });
S.c10 = () => cap(page, 'c10', 7.5, async () => { await clickText(page, 'button', 'زمن التجهيز حسب الصنف', true, 1500); await shot(page, '04c-المطبخ-زمن-الصنف'); await scrollPage(page, 380, 800); await scrollPage(page, -500, 700); });
S.c11 = () => cap(page, 'c11', 7, async () => { await nav(page, 'الدليفري'); await sleep(700); await shot(page, '05-الدليفري-اللوحة'); const cards = await page.$$('.card'); for (const c of cards.slice(0, 2)) await hover(page, c, 800); });
S.c12 = () => cap(page, 'c12', 9, async () => { await clickText(page, '.cat-chip', 'تقرير الطيارين', true, 1500); await shot(page, '05d-الدليفري-تقرير'); await clickText(page, '.cat-chip', 'الأسبوع', true, 1400); await shot(page, '05e-الدليفري-تقرير-أسبوع'); });
S.c13 = () => cap(page, 'c13', 7.5, async () => { await clickText(page, '.cat-chip', 'تسوية الطيار', true, 1400); await shot(page, '05f-الدليفري-تسوية');
  const btn = await page.evaluateHandle(() => [...document.querySelectorAll('td.cell-actions button')].find(b => !b.disabled)).then(h => h.asElement());
  if (btn) { await click(page, btn, 1500); await shot(page, '05g-الدليفري-تسوية-مودال'); await esc(page); } });
S.c14 = () => cap(page, 'c14', 10.5, async () => { await nav(page, 'الخزينة'); await sleep(700); await shot(page, '06-الخزينة'); const rows = await page.$$('.t-row, tr'); if (rows[1]) await hover(page, rows[1], 1100); if (rows[2]) await hover(page, rows[2], 1000); await scrollPage(page, 420, 900); await shot(page, '06b-الخزينة-حركات'); });
S.c15 = () => cap(page, 'c15', 7, async () => { await nav(page, 'أسعار'); await sleep(800); await shot(page, '07-أسعار-اليوم'); const rows = await page.$$('.t-row, tr, .card'); for (const r of rows.slice(0, 3)) await hover(page, r, 700); });
S.c16 = () => cap(page, 'c16', 9, async () => { await nav(page, 'العملاء'); await sleep(700); await shot(page, '08-العملاء');
  const inp = await page.$('input[type="search"], input[placeholder], .big-input'); if (inp) { await click(page, inp, 400); await page.keyboard.type('محمد', { delay: 95 }); await sleep(1100); await shot(page, '08b-العملاء-بحث'); }
  const rows = await page.$$('.t-row, tr'); if (rows[1]) { await click(page, rows[1], 1500); await shot(page, '08c-عميل-تفاصيل'); } await esc(page); });
S.c17 = () => cap(page, 'c17', 8, async () => { await nav(page, 'التقارير'); await sleep(1000); await shot(page, '09-التقارير'); await clickText(page, '.cat-chip', 'الأسبوع', true, 1400); await scrollPage(page, 520, 950); await shot(page, '09c-التقارير-رسوم'); });
S.c18 = () => cap(page, 'c18', 7.5, async () => { await nav(page, 'الورديات'); await sleep(800); await shot(page, '10-الورديات'); const rows = await page.$$('.t-row, tr, .card'); if (rows[1]) { await click(page, rows[1], 1500); await shot(page, '10b-وردية-تفاصيل'); } await esc(page); });
S.c19 = () => cap(page, 'c19', 8, async () => { await nav(page, 'التزامن'); await sleep(800); await shot(page, '11-التزامن'); const rows = await page.$$('.t-row, tr'); for (const r of rows.slice(0, 3)) await hover(page, r, 750); await scrollPage(page, 380, 800); });
S.c20 = () => cap(page, 'c20', 8, async () => { await nav(page, 'التدقيق'); await sleep(800); await shot(page, '12-سجل-التدقيق'); const rows = await page.$$('.t-row, tr'); for (const r of rows.slice(1, 4)) await hover(page, r, 700); await scrollPage(page, 420, 800); });
S.c21 = () => cap(page, 'c21', 8, async () => { await nav(page, 'الإعدادات'); await sleep(800); await shot(page, '13-الإعدادات'); await scrollPage(page, 550, 950); await shot(page, '13b-الإعدادات-مستخدمين'); await scrollPage(page, 600, 950); await shot(page, '13d-الإعدادات-صلاحيات'); });
S.c22 = () => cap(page, 'c22', 6.5, async () => { await nav(page, 'الدليل'); await sleep(800); await shot(page, '14-الدليل'); await scrollPage(page, 550, 1100); });
S.c23 = () => cap(page, 'c23', 9, async () => { await nav(page, 'الرئيسية'); await sleep(700); await scrollPage(page, 350, 1200); await scrollPage(page, 350, 1200); await shot(page, '17-ختام'); });

const order = only || Object.keys(S);
for (const id of order) { if (S[id]) { console.log('GO', id); await S[id](); await esc(page); } }
// tablet clip: separate viewport
if (!only || only.includes('c22b')) {
  const owner = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: 1, pin: '2222', branch: 'b1' }) })).json();
  const b2 = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const p2 = await b2.newPage();
  await p2.setViewport({ width: 1024, height: 1366, deviceScaleFactor: 1 });
  await p2.goto(B, { waitUntil: 'networkidle0' });
  await p2.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, owner);
  await p2.reload({ waitUntil: 'networkidle0' }); await sleep(2600);
  await cap(p2, 'c22b', 8, async () => { await shot(p2, '16-تابلت-الرئيسية'); await scrollPage(p2, 350, 900); await clickText(p2, '.nav-btn', 'الكاشير', false, 2400); await shot(p2, '16b-تابلت-الكاشير'); const t = await p2.$$('.product-tile'); if (t[2]) await t[2].click(); await sleep(800); await shot(p2, '16c-تابلت-سلة'); });
  await b2.close();
}
await browser.close();
console.log('SHORTS-DONE');
