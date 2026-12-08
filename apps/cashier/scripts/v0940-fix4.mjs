import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2600);
await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},'مطبخ');await sleep(2400);
// expand prep-by-item (button text = prepByItem)
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='زمن التجهيز حسب الصنف')?.click();});
await sleep(1000);
await page.evaluate(()=>{const t=document.querySelector('table.data-table.cardify');if(t)window.scrollTo({top:t.getBoundingClientRect().top+window.scrollY-40,behavior:'instant'});});
await sleep(700);
await page.screenshot({path:'/downloads/mobile-screens/05d-المطبخ-تجهيز-الأصناف.png'});console.log('05d');
// expand done-today
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('اللي اتجهز النهارده'))?.click();});
await sleep(1200);
await page.evaluate(()=>{const ts=[...document.querySelectorAll('table.data-table.cardify')];const t=ts[ts.length-1];if(t)window.scrollTo({top:t.getBoundingClientRect().top+window.scrollY-40,behavior:'instant'});});
await sleep(700);
await page.screenshot({path:'/downloads/mobile-screens/05c-المطبخ-المكتملة.png'});console.log('05c');
// settings users
await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},'الإعدادات');await sleep(2600);
await page.evaluate(()=>{const h=[...document.querySelectorAll('h3')].find(h=>/المستخدم/.test(h.textContent||''));if(h)window.scrollTo({top:h.getBoundingClientRect().top+window.scrollY-20,behavior:'instant'});});
await sleep(900);
await page.screenshot({path:'/downloads/mobile-screens/15-الإعدادات-مستخدمين.png'});console.log('15');
await browser.close();console.log('done');
