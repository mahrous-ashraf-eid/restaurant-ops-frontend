import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2800);
async function nav(l){await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},l);await sleep(2400);}
async function chip(txt){await page.evaluate(x=>{[...document.querySelectorAll('.cat-chip')].find(n=>(n.textContent||'').trim()===x)?.click();},txt);await sleep(1600);}
// home
await page.screenshot({path:'/downloads/mobile-screens/01-الرئيسية.png'});console.log('01');
// delivery tabs
await nav('الدليفري');
await chip('الطيارين');await page.screenshot({path:'/downloads/mobile-screens/06b-الدليفري-طيارين.png'});console.log('06b');
await chip('المناطق');await page.screenshot({path:'/downloads/mobile-screens/06c-الدليفري-مناطق.png'});console.log('06c');
await chip('تقرير الطيارين');await page.screenshot({path:'/downloads/mobile-screens/06d-الدليفري-تقرير.png'});console.log('06d');
await chip('تسوية الطيارين');await page.screenshot({path:'/downloads/mobile-screens/06e-الدليفري-تسوية.png'});console.log('06e');
// inventory
await nav('المخزون');
await page.screenshot({path:'/downloads/mobile-screens/16-المخزون.png'});console.log('16');
// purchases
await nav('المشتريات');
await page.screenshot({path:'/downloads/mobile-screens/17-المشتريات.png'});console.log('17');
await page.evaluate(()=>window.scrollTo({top:900,behavior:'instant'}));await sleep(800);
await page.screenshot({path:'/downloads/mobile-screens/17b-المشتريات-تكملة.png'});console.log('17b');
// kitchen prep table
await nav('مطبخ');
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='زمن التجهيز حسب الصنف')?.click();});await sleep(1100);
await page.evaluate(()=>{const t=document.querySelector('table.data-table.cardify');if(t)window.scrollTo({top:t.getBoundingClientRect().top+window.scrollY-40,behavior:'instant'});});await sleep(700);
await page.screenshot({path:'/downloads/mobile-screens/05d-المطبخ-تجهيز-الأصناف.png'});console.log('05d');
// settings users
await nav('الإعدادات');
await page.evaluate(()=>{const h=[...document.querySelectorAll('h3')].find(h=>/المستخدم/.test(h.textContent||''));if(h)window.scrollTo({top:h.getBoundingClientRect().top+window.scrollY-20,behavior:'instant'});});await sleep(900);
await page.screenshot({path:'/downloads/mobile-screens/15-الإعدادات-مستخدمين.png'});console.log('15');
await browser.close();console.log('done');
