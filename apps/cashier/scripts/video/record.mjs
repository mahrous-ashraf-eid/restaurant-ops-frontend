import { launch, sleep, hover, click, clickText, hoverText, byText, nav, scrollPage, startRec, B } from './lib.mjs';
const CLIPS = '/downloads/cashier-video/clips/', SHOTS = '/downloads/cashier-video/shots/';
const which = (process.argv[2] || 'home,bills,tables,kitchen,delivery,vault,dailyprices,customers,reports,shifts,sync,audit,settings,guide,pos').split(',');
const { browser, page } = await launch();
async function shot(name) { await page.screenshot({ path: SHOTS + name + '.png' }); console.log('shot', name); }
async function clean() { await page.keyboard.press('Escape'); await sleep(500); const x = await $('.modal-x'); if (x) await x.click().catch(() => {}); await sleep(500); }
async function rec(name, fn) { await clean(); const r = await startRec(page, CLIPS + name + '.webm'); console.log('rec', name); await fn(); await sleep(1200); await r.stop(); console.log('saved', name); }
const $ = s => page.$(s);
const $$ = s => page.$$(s);

const flows = {
  async home() {
    await hover(page, await $('.page-title') || page, 1200).catch(()=>{});
    const cards = await $$('.stat-card, .card'); if (cards[0]) await hover(page, cards[0]); if (cards[1]) await hover(page, cards[1]); if (cards[2]) await hover(page, cards[2]);
    await shot('01-الرئيسية');
    await scrollPage(page, 620, 1100); await sleep(900); await shot('01b-الرئيسية-الرسم');
    const rows = await $$('.t-row, tr'); if (rows[2]) await hover(page, rows[2]);
    await scrollPage(page, -700, 800);
  },
  async bills() {
    await nav(page, 'الفواتير');
    const rows = await $$('.cardify tbody tr, .card'); if (rows[0]) await hover(page, rows[0]);
    await shot('02-الفواتير');
    await clickText(page, 'button', 'عرض', true, 1600); await shot('02b-الفاتورة-عرض');
    const modal = await $('.modal'); if (modal) { await hover(page, modal, 800); await page.evaluate(() => { const m = document.querySelector('.modal'); if (m) m.scrollTop = m.scrollHeight; }); await sleep(900); await shot('02c-الفاتورة-تفاصيل'); }
    const x1 = await $('.modal-x'); if (x1) await click(page, x1, 900);
    const reBtn = await byText(page, 'button', 'إعادة طباعة', true) || await byText(page, 'button', 'طباعة', true);
    if (reBtn) { await click(page, reBtn, 1400);
      const reason = await $('.modal input'); if (reason) { await click(page, reason, 400); await page.keyboard.type('العميل طلب نسخة تانية', { delay: 55 }); await sleep(600); await shot('02d-إعادة-الطباعة-سبب');
        const conf = await $('.modal .btn-primary'); if (conf) { await click(page, conf, 2400); }
        await shot('02e-إعادة-الطباعة-إيصال');
        await page.reload({ waitUntil: 'networkidle0' }); await sleep(2200); await nav(page, 'الفواتير'); await shot('02f-الفواتير-بعد-الطباعة');
      }
    }
  },
  async tables() {
    await nav(page, 'الطاولات');
    const chips = await $$('.cat-chip'); if (chips[1]) await click(page, chips[1], 1200);
    await shot('03-الطاولات');
    const cards = await $$('.table-card, .card'); for (const c of cards.slice(0, 3)) await hover(page, c, 500);
    const occ = await byText(page, '.table-card, .card', 'مشغول', false);
    if (occ) { await click(page, occ, 1800); await shot('03b-طاولة-مشغولة'); }
    if (chips[0]) await click(page, chips[0], 900);
  },
  async kitchen() {
    await nav(page, 'مطبخ');
    await sleep(900); await shot('04-المطبخ-اللوحة');
    const cards = await $$('.k-card, .card'); for (const c of cards.slice(0, 3)) await hover(page, c, 500);
    await scrollPage(page, 500, 900); await shot('04b-المطبخ-تمرير');
    await clickText(page, 'button', 'زمن التجهيز حسب الصنف', true, 1500); await shot('04c-المطبخ-زمن-الصنف');
    await scrollPage(page, 450, 800);
    await clickText(page, 'button', 'اللي اتجهز النهاردة', true, 1400); await shot('04d-المطبخ-اتجهز-النهاردة');
    await scrollPage(page, -600, 700);
  },
  async delivery() {
    await nav(page, 'الدليفري');
    await sleep(800); await shot('05-الدليفري-اللوحة');
    await scrollPage(page, 500, 800);
    await clickText(page, '.cat-chip', 'الطيارين', true, 1300); await shot('05b-الدليفري-الطيارين');
    await clickText(page, '.cat-chip', 'المناطق', true, 1300); await shot('05c-الدليفري-المناطق');
    await clickText(page, '.cat-chip', 'تقرير الطيارين', true, 1400); await shot('05d-الدليفري-تقرير');
    await clickText(page, '.cat-chip', 'الأسبوع', true, 1300); await shot('05e-الدليفري-تقرير-أسبوع');
    await clickText(page, '.cat-chip', 'تسوية الطيار', true, 1300); await shot('05f-الدليفري-تسوية');
    const settleBtn = await page.evaluateHandle(() => [...document.querySelectorAll('td.cell-actions button')].find(b => !b.disabled)).then(h => h.asElement());
    if (settleBtn) { await click(page, settleBtn, 1400); await shot('05g-الدليفري-تسوية-مودال'); await page.keyboard.press('Escape'); await sleep(600); await clickText(page, '.modal button', '×', false, 500).catch(()=>{}); }
  },
  async vault() {
    await nav(page, 'الخزينة');
    await sleep(800); await shot('06-الخزينة');
    const rows = await $$('.t-row, tr'); if (rows[1]) await hover(page, rows[1]);
    await scrollPage(page, 450, 800); await shot('06b-الخزينة-حركات');
    const addBtn = await byText(page, 'button', 'إيداع', false) || await byText(page, 'button', 'حركة', false);
    if (addBtn) { await click(page, addBtn, 1300); await shot('06c-الخزينة-حركة-جديدة'); await page.keyboard.press('Escape'); await sleep(600); }
    await scrollPage(page, -500, 600);
  },
  async dailyprices() {
    await nav(page, 'أسعار');
    await sleep(900); await shot('07-أسعار-اليوم');
    const rows = await $$('.t-row, tr, .card'); for (const r of rows.slice(0, 3)) await hover(page, r, 450);
    await scrollPage(page, 400, 700); await shot('07b-أسعار-اليوم-تمرير');
  },
  async customers() {
    await nav(page, 'العملاء');
    await sleep(800); await shot('08-العملاء');
    const inp = await $('input[type="search"], input[placeholder], .big-input');
    if (inp) { await click(page, inp, 500); await page.keyboard.type('محمد', { delay: 90 }); await sleep(1100); await shot('08b-العملاء-بحث'); }
    const rows = await $$('.t-row, tr'); if (rows[1]) await click(page, rows[1], 1500); await shot('08c-عميل-تفاصيل').catch(()=>{});
    await page.keyboard.press('Escape'); await sleep(600);
  },
  async reports() {
    await nav(page, 'التقارير');
    await sleep(1100); await shot('09-التقارير');
    await clickText(page, '.cat-chip', 'الأسبوع', true, 1400); await shot('09b-التقارير-أسبوع');
    await scrollPage(page, 550, 900); await shot('09c-التقارير-رسوم');
    const tabs = await $$('.cat-chip'); if (tabs[3]) await click(page, tabs[3], 1300); await shot('09d-التقارير-تاب');
    await scrollPage(page, -600, 700);
  },
  async shifts() {
    await nav(page, 'الورديات');
    await sleep(900); await shot('10-الورديات');
    const rows = await $$('.t-row, tr, .card'); if (rows[1]) await click(page, rows[1], 1600); await shot('10b-وردية-تفاصيل').catch(()=>{});
    await page.keyboard.press('Escape'); await sleep(600);
    await scrollPage(page, 400, 700);
  },
  async sync() {
    await nav(page, 'التزامن');
    await sleep(900); await shot('11-التزامن');
    const rows = await $$('.t-row, tr'); for (const r of rows.slice(0, 3)) await hover(page, r, 450);
    await scrollPage(page, 450, 800); await shot('11b-التزامن-تمرير');
  },
  async audit() {
    await nav(page, 'التدقيق');
    await sleep(900); await shot('12-سجل-التدقيق');
    const sel = await $('select'); if (sel) { await hover(page, sel, 600); }
    const rows = await $$('.t-row, tr'); for (const r of rows.slice(1, 4)) await hover(page, r, 400);
    await scrollPage(page, 500, 800); await shot('12b-التدقيق-تمرير');
  },
  async settings() {
    await nav(page, 'الإعدادات');
    await sleep(900); await shot('13-الإعدادات');
    await scrollPage(page, 550, 900); await shot('13b-الإعدادات-مستخدمين');
    await scrollPage(page, 600, 900); await shot('13c-الإعدادات-طابعات');
    await scrollPage(page, 650, 900); await shot('13d-الإعدادات-صلاحيات');
    await scrollPage(page, 650, 900); await shot('13e-الإعدادات-نسخ');
    await scrollPage(page, -9999, 900);
  },
  async guide() {
    await nav(page, 'الدليل');
    await sleep(900); await shot('14-الدليل');
    await scrollPage(page, 600, 1000); await shot('14b-الدليل-تمرير');
    await scrollPage(page, 600, 1000);
  },
  async pos() {
    await nav(page, 'الكاشير');
    await sleep(1200);
    const chips = await $$('.products-grid ~ * .cat-chip, .cat-chip'); if (chips[1]) await click(page, chips[1], 1100);
    await shot('15-الكاشير');
    // pick two simple fixed-price products via API info
    const picks = await page.evaluate(async () => {
      const r = await fetch('/api/products', { headers: {} }).then(r => r.json()).catch(() => []);
      return (Array.isArray(r) ? r : r.products || []).filter(p => p.is_active && p.price < 900 && p.price > 30).slice(0, 2).map(p => p.name_ar);
    });
    for (const name of picks) { const t = await byText(page, '.product-tile', name, false); if (t) await click(page, t, 800); }
    await sleep(700); await shot('15b-الكاشير-سلة');
    const cart = await $('.cart-panel'); if (cart) await hover(page, cart, 900);
    const payBtn = await page.evaluateHandle(() => [...document.querySelectorAll('button.btn-primary')].find(b => (b.textContent || '').includes('ادفع') || (b.textContent || '').includes('دفع'))).then(h => h.asElement());
    if (payBtn) { await click(page, payBtn, 1500); await shot('15c-الكاشير-دفع');
      const confirm = await $('.pay-confirm'); if (confirm) { await click(page, confirm, 2200); }
      await sleep(1200); await shot('15d-الكاشير-إيصال');
      const modal = await $('.modal'); if (modal) { await page.evaluate(() => { const m = document.querySelector('.modal'); if (m) m.scrollTop = m.scrollHeight; }); await sleep(800); await shot('15e-الكاشير-إيصال-كامل'); }
      await page.keyboard.press('Escape'); await sleep(700);
      await clickText(page, '.modal button', '×', false, 600).catch(()=>{});
    }
  },
};

for (const name of which) { if (flows[name]) { try { await rec(name, flows[name]); } catch (e) { console.log('FLOW-ERR', name, e.message); } } }
await browser.close(); console.log('ALL-DONE');
