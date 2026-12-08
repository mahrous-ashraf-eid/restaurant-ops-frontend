import puppeteer from 'puppeteer-core';
const BASE = 'http://127.0.0.1:4600';
const browser = await puppeteer.launch({executablePath:'/usr/bin/google-chrome', headless:'new', args:['--no-sandbox','--disable-dev-shm-usage']});
const errors = [];
async function shot(theme, file, q) {
  const page = await browser.newPage();
  await page.setViewport({width:390, height:844, deviceScaleFactor:2});
  page.on('pageerror', e => errors.push(theme+' pageerror: '+e.message));
  page.on('console', m => { if (m.type()==='error') errors.push(theme+' console: '+m.text()); });
  await page.evaluateOnNewDocument((th) => { try { localStorage.setItem('fh-theme', th); } catch {} }, theme);
  await page.goto(BASE, {waitUntil:'networkidle0'});
  await page.evaluate(async () => {
    const res = await fetch('/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username: 'general-manager', pin:'1111', branch:'b1'})});
    sessionStorage.setItem('fh-user', JSON.stringify(await res.json()));
  });
  await page.reload({waitUntil:'networkidle0'});
  await page.waitForSelector('.asst-fab', {timeout:15000});
  await new Promise(r=>setTimeout(r,700));
  await page.click('.asst-fab');
  await page.waitForSelector('.asst-input', {timeout:8000});
  await page.type('.asst-input', 'مبيعات النهارده كام؟', {delay: 10});
  await page.click('.asst-send');
  await new Promise(r=>setTimeout(r,1600));
  await page.type('.asst-input', q, {delay: 10});
  await page.click('.asst-send');
  await new Promise(r=>setTimeout(r,1800));
  await page.screenshot({path:file});
  await page.close();
}
await shot('light', '/downloads/fh-asst-390-light.png', 'حالة الوردية؟');
await shot('dark', '/downloads/fh-asst-390-dark.png', 'في إيه مستني في المطبخ؟');
console.log('errors:', errors.length ? errors.join(' | ') : 'none');
await browser.close();
