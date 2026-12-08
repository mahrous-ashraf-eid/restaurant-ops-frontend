import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:760,height:1150});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
// receipts per type via Bills preview
const openBill=async(rn)=>{
  await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الفواتير'))?.click();});await sleep(2200);
  const found=await page.evaluate((rn)=>{const rows=[...document.querySelectorAll('tr, .t-row, div')].filter(d=>(d.textContent||'').includes(rn));return rows.length>0;},rn);
  await page.evaluate((rn)=>{const el=[...document.querySelectorAll('*')].filter(d=>d.children.length<4&&(d.textContent||'').trim().startsWith(rn)).pop();el?.closest('tr,div[class*="row"],div[class*="card"]')?.querySelector('button')?.click();},rn);
  await sleep(1500);
  return found;
};
for(const [rn,file] of [['TN-000090','/downloads/v0921-receipt-dinein.png'],['TN-000091','/downloads/v0921-receipt-takeaway.png'],['TN-000092','/downloads/v0921-receipt-delivery.png']]){
  console.log(rn,'found:',await openBill(rn));
  const el=await page.$('.receipt-paper');
  if(el){await el.screenshot({path:file});console.log('shot ok',file);}
  else {console.log('NO receipt-paper');await page.screenshot({path:file});}
  await page.keyboard.press('Escape');await sleep(600);
  await page.evaluate(()=>{document.querySelector('.modal .btn-ghost, .modal [aria-label="close"], .modal .x')?.click();});await sleep(500);
}
// tables grid with free-text name
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2200);
await page.screenshot({path:'/downloads/v0921-tables.png'});
// kitchen ticket preview
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('مطبخ'))?.click();});await sleep(2200);
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('معاينة'))?.click();});await sleep(1200);
await page.screenshot({path:'/downloads/v0921-kitchen-ticket.png'});
await page.keyboard.press('Escape');await sleep(500);
// settings methods section
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الإعدادات'))?.click();});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('h3')].find(h=>(h.textContent||'').includes('قائمة التسويات'))?.scrollIntoView({block:'start'});});await sleep(600);
await page.screenshot({path:'/downloads/v0921-settings-methods.png'});
await browser.close();console.log('done');
