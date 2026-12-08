'use strict';
/* Employees CSV import: template → preview (1 bad row) → commit → list shows new employees. */
const puppeteer = require('puppeteer-core');
const fs = require('fs');
(async () => {
  const csv = [
    'الاسم,الاسم إنجليزي,الهاتف,الرقم القومي,الفرع,القسم,الوظيفة,تاريخ التعيين,نوع العقد,المرتب الأساسي,أجر التأمينات,يوم الراحة,الرقم السري للكشك,ملاحظات',
    'تست واحد,Test One,01011111111,,b1,الكاشير,كاشير,2026-11-25,دوام كامل,5000,0,5,4321,استيراد تجريبي',
    'تست اتنين,Test Two,01022222222,,b2,المطبخ,مساعد شيف,2026-11-25,دوام كامل,4500,0,5,,استيراد تجريبي',
    'تست تلاتة غلط,Test Three,01033333333,,nowhere,الصالة,ويتير,25/11/2026,دوام كامل,abc,0,9,12,صف غلط',
  ].join('\n');
  fs.writeFileSync(require('os').tmpdir()+'/import-demo.csv', csv);

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-prefers-reduced-motion'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 950 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('console: ' + m.text()); });
  await page.goto('http://localhost:4700', { waitUntil: 'networkidle0', timeout: 20000 });
  await page.type('input[name=username]', 'demo-hr');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 500));
  const skip = await page.$('.tour-card [data-x=skip]');
  if (skip) { await skip.click(); await new Promise(r => setTimeout(r, 300)); }
  await page.evaluate(() => { location.hash = '#/employees'; });
  await new Promise(r => setTimeout(r, 1200));
  await page.evaluate(() => { document.querySelector('#impEmp').click(); });
  await new Promise(r => setTimeout(r, 800));
  const input = await page.$('#imp_file');
  await input.uploadFile(require('os').tmpdir()+'/import-demo.csv');
  await new Promise(r => setTimeout(r, 1200));
  await page.screenshot({ path: '/downloads/taqum-29-import-preview.png' });
  const previewText = await page.evaluate(() => document.querySelector('#imp_preview').innerText.slice(0, 400));
  console.log('preview:', previewText.replace(/\n+/g, ' | '));
  await page.evaluate(() => { const b = document.querySelector('#imp_commit'); if (b) b.click(); });
  await new Promise(r => setTimeout(r, 1500));
  await page.screenshot({ path: '/downloads/taqum-30-import-committed.png' });
  const batches = await page.evaluate(() => document.querySelector('#imp_batches').innerText.slice(0, 300));
  console.log('batches:', batches.replace(/\n+/g, ' | '));
  await page.evaluate(() => { document.querySelector('.modal-x, [data-x=close]')?.click(); });
  await new Promise(r => setTimeout(r, 800));
  const listHas = await page.evaluate(() => document.body.innerText.includes('تست واحد') && document.body.innerText.includes('تست اتنين'));
  console.log('list shows imported employees:', listHas);
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
  if (!listHas) process.exit(1);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
