import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2600);
await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},'الفواتير');await sleep(2400);
await page.evaluate(()=>{[...document.querySelectorAll('.data-table tbody tr td.cell-actions .btn')].find(b=>b.textContent.trim()==='عرض')?.click();});await sleep(1500);
await page.evaluate(()=>{const m=document.querySelector('.modal');if(m)m.scrollTop=m.scrollHeight;});
await sleep(700);
await page.screenshot({path:'/downloads/mobile-screens/03b-الفاتورة-عرض.png'});console.log('03b');
// kitchen deep scroll for done-today table
await page.keyboard.press('Escape');await sleep(800);
await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},'مطبخ');await sleep(2400);
await page.evaluate(()=>window.scrollTo({top:document.body.scrollHeight,behavior:'instant'}));await sleep(1000);
await page.screenshot({path:'/downloads/mobile-screens/05c-المطبخ-المكتملة.png'});console.log('05c');
await browser.close();console.log('done');
