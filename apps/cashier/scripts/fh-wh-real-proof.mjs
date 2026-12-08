import puppeteer from 'puppeteer-core';
const BASE = process.argv[2] || 'http://127.0.0.1:4601';
const shot = process.argv[3] || '/downloads/fh-wh-real-rig.png';
const browser = await puppeteer.launch({executablePath:'/usr/bin/google-chrome', headless:'new', args:['--no-sandbox','--disable-dev-shm-usage']});
const page = await browser.newPage();
await page.setViewport({width:1920, height:1080});
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(BASE, {waitUntil:'networkidle0'});
await page.evaluate(async () => {
  const res = await fetch('/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username: 'general-manager', pin:'1111', branch:'b1'})});
  sessionStorage.setItem('fh-user', JSON.stringify(await res.json()));
});
await page.reload({waitUntil:'networkidle0'});
await page.evaluate(() => { const b=[...document.querySelectorAll('button, a')].find(x=>/الرئيسية|Home/.test(x.innerText||'')); b && b.click(); });
await new Promise(r=>setTimeout(r,3500));
const card = await page.evaluate(() => {
  const txt = document.body.innerText;
  return { linked: !txt.includes('مش مرتبط'), hasWh: /المخزن المركزي/.test(txt) };
});
console.log('warehouse card linked:', card.linked, '| card present:', card.hasWh);
await page.screenshot({path: shot});
console.log('errors:', errors.length ? errors.join(' | ') : 'none');
await browser.close();
