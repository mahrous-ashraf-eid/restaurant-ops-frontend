import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'general-manager', pin:'1111',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:1440,height:1000});
await page.goto(B,{waitUntil:'networkidle0'});await sleep(1500);
await page.screenshot({path:'/downloads/walk-login.png'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2000);
await page.screenshot({path:'/downloads/walk-home.png'});
for(const [nav,file] of [['الكاشير','walk-pos'],['الفواتير','walk-bills'],['الورديات','walk-shifts']]){
  await page.evaluate(n=>{[...document.querySelectorAll('.nav-btn')].find(x=>(x.textContent||'').includes(n))?.click();},nav);
  await sleep(2200);
  await page.screenshot({path:`/downloads/${file}.png`});
}
await browser.close();console.log('done');
