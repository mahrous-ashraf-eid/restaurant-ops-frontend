// fh-crawl.mjs — visual + console-error crawl of every nav screen at 3 sizes.
// Usage: node scripts/fh-crawl.mjs [outdir]   (server must run on :4600)
import { launch, sleep } from './video/lib.mjs';
import fs from 'node:fs';

const OUT = process.argv[2] || '/tmp/fh-crawl';
fs.mkdirSync(OUT, { recursive: true });
const SIZES = [
  ['mobile', 440, 956, 2],
  ['tablet', 834, 1112, 1.5],
  ['desktop', 1920, 1080, 1],
];
const errors = [];
const { browser, page } = await launch();
page.on('pageerror', e => errors.push(['pageerror', e.message]));
page.on('console', m => { if (m.type() === 'error') errors.push(['console', m.text().slice(0, 200)]); });
page.on('requestfailed', r => { if (!/favicon/.test(r.url())) errors.push(['reqfail', r.url().slice(0, 120), r.failure()?.errorText || '']); });

for (const [name, w, h, dsf] of SIZES) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dsf });
  await page.goto('http://localhost:4600', { waitUntil: 'networkidle0', timeout: 30000 }).catch(e => errors.push([name, 'goto', e.message]));
  await sleep(1200);
  // collect nav labels
  const labels = await page.$$eval('.nav-btn .nav-label', els => els.map(e => e.textContent.trim()));
  const count = await page.$$eval('.nav-btn', els => els.length);
  console.log(`[${name}] ${count} nav items: ${labels.join(' | ')}`);
  await page.screenshot({ path: `${OUT}/${name}-0-home.png` });
  for (let i = 0; i < count; i++) {
    const btns = await page.$$('.nav-btn');
    if (!btns[i]) { errors.push([name, `nav ${i}`, 'button vanished']); continue; }
    const label = labels[i] || `nav${i}`;
    await btns[i].click().catch(e => errors.push([name, label, 'click: ' + e.message]));
    await sleep(900);
    const slug = label.replace(/[^\w؀-ۿ]+/g, '_').slice(0, 30);
    await page.screenshot({ path: `${OUT}/${name}-${i + 1}-${slug}.png` }).catch(() => {});
  }
}

console.log('\n=== console/page errors ===');
for (const e of errors) console.log(e.join(' · '));
console.log(`done. shots in ${OUT}`);
await browser.close();
