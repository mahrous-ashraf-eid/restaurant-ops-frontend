import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { launch, sleep, hover, click, clickText, byText, nav, scrollPage, B } from './lib.mjs';
const OUT = '/downloads/cashier-video/clips-shorts/', SHOTS = '/downloads/cashier-video/shots/';
const only = process.argv[2] ? process.argv[2].split(',') : null;

async function cap(page, name, seconds, fn) {
  const dir = `/tmp/frames-${name}`; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const client = await page.createCDPSession();
  let n = 0;
  client.on('Page.screencastFrame', ev => { const i = n++; fs.writeFile(`${dir}/${String(i).padStart(5, '0')}.jpg`, Buffer.from(ev.data, 'base64'), () => {}); client.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {}); });
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 72, everyNthFrame: 1 });
  await page.evaluate(() => { const c = document.getElementById('__cur'); if (c && !window.__drive) window.__drive = setInterval(() => { c.style.filter = c.style.filter ? '' : 'brightness(0.999)'; }, 100); });
  const t0 = Date.now();
  try { await fn(); } catch (e) { console.log('ACT-ERR', name, e.message); }
  const remain = seconds * 1000 - (Date.now() - t0); if (remain > 0) await sleep(remain);
  await page.evaluate(() => { if (window.__drive) { clearInterval(window.__drive); window.__drive = null; } });
  await sleep(300); await client.send('Page.stopScreencast').catch(() => {}); await sleep(600); await client.detach().catch(() => {});
  const count = fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).length;
  if (count < 8) { console.log('FEW-FRAMES', name, count); return; }
  const fps = Math.max(6, Math.round(count / seconds));
  execSync(`ffmpeg -y -v error -framerate ${fps} -i ${dir}/%05d.jpg -vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=white,format=yuv420p" -t ${seconds} -c:v libx264 -preset veryfast -crf 20 ${OUT}${name}.mp4`);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('CLIP', name, count + 'f@' + fps);
}
async function shot(page, name) { await page.screenshot({ path: SHOTS + name + '.png' }); }
async function esc(page) { await page.keyboard.press('Escape'); await sleep(400); const x = await page.$('.modal-x'); if (x) await x.click().catch(() => {}); await sleep(400); }
const wideCss = `(()=>{if(!document.getElementById('__wide')){const s=document.createElement('style');s.id='__wide';s.textContent='.page{max-width:1150px !important;align-self:center !important;width:100% !important}';document.head.appendChild(s);}})()`;

const { browser, page } = await launch();
async function prep(label, wide) { await esc(page); await nav(page, label); await sleep(600); if (wide) await page.evaluate(wideCss); else await page.evaluate(() => { const s = document.getElementById('__wide'); if (s) s.remove(); }); await sleep(400); }

const S = {};
S.c01 = async () => { await prep('الرئيسية', true); await cap(page, 'c01', 9, async () => { await hover(page, await page.$('.page-title') || page, 1400).catch(() => {}); await shot(page, '01-الرئيسية'); const btn = await page.$('.btn-primary'); if (btn) await hover(page, btn, 1500); const cards = await page.$$('.stat-card, .card'); if (cards[0]) await hover(page, cards[0], 1300); }); };
S.c02 = async () => { await prep('الرئيسية', true); await cap(page, 'c02', 11, async () => { const cards = await page.$$('.stat-card, .card'); for (const c of cards.slice(0, 4)) await hover(page, c, 1000); await scrollPage(page, 620, 1100); await shot(page, '01b-الرئيسية-الرسم'); const rows = await page.$$('.t-row, tr'); if (rows[2]) await hover(page, rows[2], 1100); }); };
S.c03 = async () => { await prep('الكاشير'); await cap(page, 'c03', 8, async () => { const chips = await page.$$('.cat-chip'); if (chips[1]) await click(page, chips[1], 1300); await shot(page, '15-الكاشير'); const t = await page.$$('.product-tile'); for (const x of t.slice(0, 3)) await hover(page, x, 700); }); };
S.c04 = async () => { await prep('الكاشير'); await cap(page, 'c04', 8, async () => {
  const picks = await page.evaluate(async () => { const r = await fetch('/api/products').then(r => r.json()).catch(() => []); return (Array.isArray(r) ? r : r.products || []).filter(p => p.is_active && p.price < 900 && p.price > 30).slice(0, 2).map(p => p.name_ar); });
  for (const nm of picks) { const t = await byText(page, '.product-tile', nm, false); if (t) await click(page, t, 750); }
  await shot(page, '15b-الكاشير-سلة'); const cart = await page.$('.cart-panel'); if (cart) await hover(page, cart, 1700); }); };
S.c05 = async () => { await prep('الكاشير'); await cap(page, 'c05', 7.5, async () => {
  const t = await page.$$('.product-tile'); if (t[0]) await click(page, t[0], 700);
  const payBtn = await page.evaluateHandle(() => [...document.querySelectorAll('button.btn-primary')].find(b => /ادفع|دفع/.test(b.textContent || ''))).then(h => h.asElement());
  if (payBtn) { await click(page, payBtn, 1500); await shot(page, '15c-الكاشير-دفع');
    const exact = await page.evaluateHandle(() => [...document.querySelectorAll('.modal button')].find(b => !b.classList.contains('pay-confirm') && /ظبط|exact/i.test(b.textContent || ''))).then(h => h.asElement());
    if (exact) await click(page, exact, 900);
    const conf = await page.$('.pay-confirm'); if (conf) await click(page, conf, 2600);
    await shot(page, '15d-الكاشير-إيصال'); await sleep(1400); } }); await esc(page); };
S.c06 = async () => { await prep('الفواتير'); await cap(page, 'c06', 7.5, async () => { await shot(page, '02-الفواتير'); const rows = await page.$$('.cardify tbody tr, .card'); if (rows[0]) await hover(page, rows[0], 1200); if (rows[1]) await hover(page, rows[1], 1100); await scrollPage(page, 350, 800); }); };
S.c07 = async () => { await prep('الفواتير'); await cap(page, 'c07', 9, async () => { await clickText(page, 'button', 'عرض', true, 1500); await shot(page, '02b-الفاتورة-عرض');
  const reBtn = await byText(page, 'button', 'إعادة طباعة', true); if (reBtn) { await click(page, reBtn, 1300);
    const inp = await page.$('.modal input'); if (inp) { await click(page, inp, 350); await page.keyboard.type('العميل طلب نسخة تانية', { delay: 60 }); await sleep(700); await shot(page, '02d-إعادة-الطباعة-سبب'); } } }); await esc(page); await esc(page); };
S.c08 = async () => { await prep('الطاولات'); await cap(page, 'c08', 8.5, async () => { await shot(page, '03-الطاولات'); const cards = await page.$$('.table-card, .card'); for (const c of cards.slice(0, 3)) await hover(page, c, 700);
  const occ = await byText(page, '.table-card, .card', 'مشغول', false); if (occ) { await click(page, occ, 1600); await shot(page, '03b-طاولة-مشغولة'); } }); };
S.c08b = async () => { await prep('الطاولات'); await cap(page, 'c08b', 10.5, async () => { const occ = await byText(page, '.table-card, .card', 'مشغول', false); if (occ) await click(page, occ, 1500);
  const mv = await byText(page, 'button', 'نقل الطاولة', false);
  if (mv) { await click(page, mv, 1500); await shot(page, '03c-نقل-طاولة'); const tgt = (await page.$$('.modal .table-card, .modal button')).slice(1)[0]; if (tgt) await hover(page, tgt, 1600); } }); await esc(page); await esc(page); };
S.c09 = async () => { await prep('مطبخ'); await cap(page, 'c09', 10, async () => { await shot(page, '04-المطبخ-اللوحة'); const cards = await page.$$('.k-card, .card'); for (const c of cards.slice(0, 3)) await hover(page, c, 900); await scrollPage(page, 420, 900); }); };
S.c10 = async () => { await prep('مطبخ'); await cap(page, 'c10', 7.5, async () => { await clickText(page, 'button', 'زمن التجهيز حسب الصنف', true, 1600); await shot(page, '04c-المطبخ-زمن-الصنف'); await scrollPage(page, 350, 800); }); };
S.c11 = async () => { await prep('الدليفري'); await cap(page, 'c11', 7, async () => { await shot(page, '05-الدليفري-اللوحة'); const cards = await page.$$('.card'); for (const c of cards.slice(0, 2)) await hover(page, c, 850); }); };
S.c12 = async () => { await prep('الدليفري'); await cap(page, 'c12', 9, async () => { await clickText(page, '.cat-chip', 'تقرير الطيارين', true, 1500); await shot(page, '05d-الدليفري-تقرير'); await clickText(page, '.cat-chip', 'الأسبوع', true, 1400); await shot(page, '05e-الدليفري-تقرير-أسبوع'); }); };
S.c13 = async () => { await prep('الدليفري'); await cap(page, 'c13', 7.5, async () => { await clickText(page, '.cat-chip', 'تسوية الطيار', true, 1400); await shot(page, '05f-الدليفري-تسوية');
  const btn = await page.evaluateHandle(() => [...document.querySelectorAll('td.cell-actions button')].find(b => !b.disabled)).then(h => h.asElement());
  if (btn) { await click(page, btn, 1600); await shot(page, '05g-الدليفري-تسوية-مودال'); } }); await esc(page); };
S.c14 = async () => { await prep('الخزينة'); await cap(page, 'c14', 10.5, async () => { await shot(page, '06-الخزينة'); const rows = await page.$$('.t-row, tr'); if (rows[1]) await hover(page, rows[1], 1100); if (rows[2]) await hover(page, rows[2], 1000); await scrollPage(page, 420, 900); await shot(page, '06b-الخزينة-حركات'); }); };
S.c15 = async () => { await prep('أسعار'); await scrollPage(page, 380, 700); await sleep(400); await cap(page, 'c15', 7, async () => { const rows = await page.$$('.t-row, tr, .card'); for (const r of rows.slice(2, 6)) await hover(page, r, 800); await shot(page, '07-أسعار-اليوم'); await scrollPage(page, 240, 800); }); };
S.c16 = async () => { await prep('العملاء'); await cap(page, 'c16', 9, async () => { await shot(page, '08-العملاء');
  const inp = await page.$('input[type="search"], input[placeholder], .big-input'); if (inp) { await click(page, inp, 400); await page.keyboard.type('محمد', { delay: 95 }); await sleep(1100); await shot(page, '08b-العملاء-بحث'); }
  const rows = await page.$$('.t-row, tr'); if (rows[1]) { await click(page, rows[1], 1500); await shot(page, '08c-عميل-تفاصيل'); } }); await esc(page); };
S.c17 = async () => { await prep('التقارير'); await cap(page, 'c17', 8, async () => { await shot(page, '09-التقارير'); await clickText(page, '.cat-chip', 'الأسبوع', true, 1400); await scrollPage(page, 520, 950); await shot(page, '09c-التقارير-رسوم'); }); };
S.c18 = async () => { await prep('الورديات'); await cap(page, 'c18', 7.5, async () => { await shot(page, '10-الورديات'); const rows = await page.$$('.t-row, tr, .card'); if (rows[1]) { await click(page, rows[1], 1500); await shot(page, '10b-وردية-تفاصيل'); } }); await esc(page); };
S.c19 = async () => { await prep('التزامن'); await cap(page, 'c19', 8, async () => { await shot(page, '11-التزامن'); const rows = await page.$$('.t-row, tr'); for (const r of rows.slice(0, 3)) await hover(page, r, 750); await scrollPage(page, 380, 800); }); };
S.c20 = async () => { await prep('التدقيق'); await cap(page, 'c20', 8, async () => { await shot(page, '12-سجل-التدقيق'); const rows = await page.$$('.t-row, tr'); for (const r of rows.slice(1, 4)) await hover(page, r, 700); await scrollPage(page, 420, 800); }); };
S.c21 = async () => { await prep('الإعدادات', true); await cap(page, 'c21', 8, async () => { await shot(page, '13-الإعدادات'); await scrollPage(page, 550, 950); await shot(page, '13b-الإعدادات-مستخدمين'); await scrollPage(page, 600, 950); await shot(page, '13d-الإعدادات-صلاحيات'); }); };
S.c22 = async () => { await prep('الدليل', true); await cap(page, 'c22', 6.5, async () => { await shot(page, '14-الدليل'); await scrollPage(page, 550, 1100); }); };
S.c23 = async () => { await prep('الرئيسية', true); await cap(page, 'c23', 9, async () => { const cards = await page.$$('.stat-card, .card'); if (cards[3]) await hover(page, cards[3], 1200); await scrollPage(page, 620, 1200); await shot(page, '17-ختام'); }); };

const order = only || Object.keys(S);
for (const id of order) { if (S[id]) { console.log('GO', id); await S[id](); await esc(page); } }
await browser.close(); console.log('SHORTS2-DONE');
