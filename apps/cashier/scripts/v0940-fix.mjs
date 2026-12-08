import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2600);
async function nav(l){await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},l);await sleep(2400);}
// kitchen
await nav('مطبخ');
await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await sleep(600);
await page.screenshot({path:'/downloads/mobile-screens/05-المطبخ.png'});console.log('05');
await page.evaluate(()=>window.scrollTo({top:900,behavior:'instant'}));await sleep(900);
await page.screenshot({path:'/downloads/mobile-screens/05b-المطبخ-تكملة.png'});console.log('05b');
// bills view modal scrolled to buttons
await nav('الفواتير');
await page.evaluate(()=>{[...document.querySelectorAll('.data-table tbody tr td.cell-actions .btn')].find(b=>b.textContent.trim()==='عرض')?.click();});await sleep(1500);
await page.evaluate(()=>{const m=document.querySelector('.modal-body, .modal .modal-content, .modal');if(m){(m.classList.contains('modal')?m.querySelector('.modal-body')||m:m).scrollTop=99999;}});
await page.evaluate(()=>{document.querySelectorAll('.modal *').forEach(e=>{if(e.scrollHeight>e.clientHeight+50)e.scrollTop=e.scrollHeight;});});
await sleep(600);
await page.screenshot({path:'/downloads/mobile-screens/03b-الفاتورة-عرض.png'});console.log('03b');
await browser.close();console.log('done');
