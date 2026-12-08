import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const cashier=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'general-manager', pin:'1111',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
async function shot(w,h,path,nav){
  const page=await browser.newPage();await page.setViewport({width:w,height:h});
  await page.goto(B,{waitUntil:'networkidle0'});
  await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},cashier);
  await page.reload({waitUntil:'networkidle0'});await sleep(2400);
  if(nav) await page.evaluate(label=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(label))?.click();},nav);
  await sleep(2400);
  await page.screenshot({path});
  await page.close();
}
await shot(1500,1000,'/downloads/v0934-kitchen-desktop.png','مطبخ');
await shot(390,844,'/downloads/v0934-kitchen-mobile.png','مطبخ');
await shot(834,1112,'/downloads/v0934-kitchen-tablet.png','مطبخ');
await browser.close();console.log('done');
