import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:760,height:1150});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
// kitchen board: card should show floor name
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('مطبخ'))?.click();});await sleep(2200);
const card=await page.evaluate(()=>{
  const c=[...document.querySelectorAll('.kitchen-card')].find(c=>(c.textContent||'').includes('TN-000090'));
  return c?c.textContent.slice(0,220):'no-card';
});
console.log('KCARD:',card.replace(/\s+/g,' '));
// POS method modal: open order on a table then pick a fish item
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(1800);
await page.evaluate(()=>{[...document.querySelectorAll('.table-card')].find(c=>(c.textContent||'').includes('فتح أوردر'))?.click();});await sleep(1500);
// captain picker may appear
await page.evaluate(()=>{const b=[...document.querySelectorAll('.modal button, .cat-chip')].find(b=>(b.textContent||'').includes('كابتن أحمد'));b?.click();});await sleep(2200);
await page.evaluate(()=>{const b=[...document.querySelectorAll('.cat-chip')].find(b=>(b.textContent||'').includes('أسماك'));b?.click();});await sleep(1200);
await page.evaluate(()=>{const b=[...document.querySelectorAll('.prod-card, .p-card, [class*="prod"]')].find(b=>(b.textContent||'').includes('استاكوزا'));b?.click();});await sleep(1500);
const modal=await page.$('.modal');
if(modal){await modal.screenshot({path:'/downloads/v0922-method-modal.png'});console.log('modal shot ok');}
else {await page.screenshot({path:'/downloads/v0922-method-modal.png'});console.log('no modal — full shot');}
await browser.close();console.log('done');
