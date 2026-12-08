import { launch, sleep, nav } from './lib.mjs';
import puppeteer from 'puppeteer-core';
import { B } from './lib.mjs';
const OUT = '/downloads/cashier-video/shots-dark/';
import fs from 'node:fs'; fs.mkdirSync(OUT, { recursive: true });
const { browser, page } = await launch();
await page.evaluate(() => localStorage.setItem('fh-theme', 'dark'));
await page.reload({ waitUntil: 'networkidle0' }); await sleep(2500);
const screens = [['الرئيسية','01'],['الكاشير','02'],['الفواتير','03'],['الطاولات','04'],['مطبخ','05'],['الدليفري','06'],['الخزينة','07'],['أسعار','08'],['العملاء','09'],['التقارير','10'],['الورديات','11'],['التزامن','12'],['التدقيق','13'],['الإعدادات','14'],['الدليل','15']];
for (const [label, num] of screens) {
  await nav(page, label); await sleep(1400);
  await page.screenshot({ path: `${OUT}${num}-dark-${label}.png` });
  console.log('shot', num, label);
}
await browser.close(); console.log('DARK-DONE');
