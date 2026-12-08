import { launch, sleep, hover, click, clickText, byText, nav, scrollPage, startRec, B } from './lib.mjs';
import puppeteer from 'puppeteer-core';
const CLIPS = '/downloads/cashier-video/clips/', SHOTS = '/downloads/cashier-video/shots/';
// 1) tables-extras: move-table flow on desktop (reuses owner session)
{
  const { browser, page } = await launch();
  const r = await startRec(page, CLIPS + 'tables-extras.webm'); console.log('rec tables-extras');
  await nav(page, 'الطاولات');
  const occ = await byText(page, '.table-card, .card', 'مشغول', false) || await byText(page, '.table-card, .card', 'متبقي', false);
  if (occ) { await click(page, occ, 1800); }
  const mv = await byText(page, 'button', 'نقل الطاولة', false);
  if (mv) { await click(page, mv, 1600); await page.screenshot({ path: SHOTS + '03c-نقل-طاولة.png' });
    const tgt = (await page.$$('.modal .table-card, .modal button')).slice(1)[0];
    if (tgt) await hover(page, tgt, 900);
    await page.keyboard.press('Escape'); await sleep(700);
  }
  await sleep(800); await r.stop(); console.log('saved tables-extras');
  await browser.close();
}
// 2) tablet view (1024x1366) for c22b
{
  const owner = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: 1, pin: '2222', branch: 'b1' }) })).json();
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1024, height: 1366, deviceScaleFactor: 1 });
  await page.goto(B, { waitUntil: 'networkidle0' });
  await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, owner);
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(2600);
  const r = await startRec(page, CLIPS + 'tablet.webm'); console.log('rec tablet');
  await page.screenshot({ path: SHOTS + '16-تابلت-الرئيسية.png' });
  await scrollPage(page, 400, 900); await sleep(800);
  await clickText(page, '.nav-btn', 'الكاشير', false, 2400);
  await page.screenshot({ path: SHOTS + '16b-تابلت-الكاشير.png' });
  const tiles = await page.$$('.product-tile'); if (tiles[2]) { await tiles[2].click(); await sleep(900); }
  await page.screenshot({ path: SHOTS + '16c-تابلت-الكاشير-سلة.png' });
  await sleep(900); await r.stop(); console.log('saved tablet');
  await browser.close();
}
console.log('EXTRAS-DONE');
