import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:760,height:1150});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
// tables floor 2 with free-text name
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2000);
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='الدور 2')?.click();});await sleep(1200);
await page.screenshot({path:'/downloads/v0921-tables.png'});
// kitchen preview of TN-000090
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('مطبخ'))?.click();});await sleep(2200);
const clicked=await page.evaluate(()=>{
  const cards=[...document.querySelectorAll('div,section,article')];
  const card=cards.find(c=>(c.textContent||'').includes('TN-000090') && c.querySelector('button'));
  if(!card) return false;
  const btn=[...card.querySelectorAll('button')].find(b=>(b.textContent||'').includes('معاينة'));
  if(!btn) return 'no-preview-btn';
  btn.click(); return true;
});
console.log('kitchen preview click:',clicked);await sleep(1500);
const el=await page.$('.kitchen-ticket');
if(el){await el.screenshot({path:'/downloads/v0921-kitchen-ticket.png'});console.log('kt shot ok');}
else await page.screenshot({path:'/downloads/v0921-kitchen-ticket.png'});
await browser.close();console.log('done');
