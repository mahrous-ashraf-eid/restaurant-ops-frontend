import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:760,height:1150});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
const openBill=async(rn)=>{
  await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الفواتير'))?.click();});await sleep(2200);
  await page.evaluate((rn)=>{const el=[...document.querySelectorAll('*')].filter(d=>d.children.length<4&&(d.textContent||'').trim().startsWith(rn)).pop();el?.closest('tr,div[class*="row"],div[class*="card"]')?.querySelector('button')?.click();},rn);
  await sleep(1500);
};
for(const [rn,file] of [['TN-000090','/downloads/v0922-receipt-dinein.png'],['TN-000091','/downloads/v0922-receipt-takeaway.png']]){
  await openBill(rn);
  const el=await page.$('.receipt-paper');
  if(el){await el.screenshot({path:file});console.log('shot ok',file);} else {console.log('NO receipt-paper for',rn);await page.screenshot({path:file});}
  await page.keyboard.press('Escape');await sleep(600);
  await page.evaluate(()=>{document.querySelector('.modal .btn-ghost, .modal [aria-label="close"], .modal .x')?.click();});await sleep(500);
}
// tables screen (floor names in tabs)
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2200);
await page.screenshot({path:'/downloads/v0922-tables.png'});
// settings floors section
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الإعدادات'))?.click();});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('h3')].find(h=>(h.textContent||'').trim()==='الأدوار')?.scrollIntoView({block:'start'});});await sleep(600);
await page.screenshot({path:'/downloads/v0922-floors.png'});
await browser.close();console.log('done');
