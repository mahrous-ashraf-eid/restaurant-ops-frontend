import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=(u,p)=>fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:u,pin:p,branch:'b1'})}).then(r=>r.json());
const owner=await login(1,'2222');const cashier=await login(2,'1111');
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
async function mkpage(u){const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
  await page.goto(B,{waitUntil:'networkidle0'});
  await page.evaluate(x=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(x));},u);
  await page.reload({waitUntil:'networkidle0'});await sleep(2600);return page;}
async function nav(page,l){await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},l);await sleep(2400);}
async function scrollToH(page,re){await page.evaluate(r=>{const rx=new RegExp(r);const el=[...document.querySelectorAll('h3,h4,h2')].find(h=>rx.test(h.textContent||''));if(el)window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-20,behavior:'instant'});},re);await sleep(900);}

// OWNER
let p=await mkpage(owner);
await nav(p,'الفواتير');
await p.screenshot({path:'/downloads/mobile-screens/03-الفواتير.png'});console.log('03 owner');
// view modal of first (printed) bill
await p.evaluate(()=>{[...document.querySelectorAll('.data-table tbody tr td.cell-actions .btn')].find(b=>b.textContent.trim()==='عرض')?.click();});await sleep(1500);
await p.screenshot({path:'/downloads/mobile-screens/03b-الفاتورة-عرض.png'});console.log('03b');
await p.evaluate(()=>{[...document.querySelectorAll('.modal .btn')].find(b=>b.textContent.trim()==='إعادة طباعة')?.click();});await sleep(1200);
await p.evaluate(()=>{const i=[...document.querySelectorAll('.modal input.search-input')].pop();if(i){const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'الطابعة فصلت أول مرة');i.dispatchEvent(new Event('input',{bubbles:true}));}});
await p.screenshot({path:'/downloads/mobile-screens/03c-إعادة-طباعة-سبب.png'});console.log('03c');
await p.keyboard.press('Escape');await p.evaluate(()=>{document.querySelectorAll('.modal .btn-ghost, .modal .modal-close').forEach(b=>{if((b.textContent||'').includes('إلغاء'))b.click();});});await sleep(600);
await p.evaluate(()=>{document.querySelectorAll('.modal [aria-label], .modal .btn-ghost').forEach(b=>{if((b.textContent||'').includes('إغلاق')||(b.textContent||'').includes('إلغاء'))b.click();});});await sleep(800);
await nav(p,'المطبخ');
await p.evaluate(()=>window.scrollTo({top:700,behavior:'instant'}));await sleep(900);
await p.screenshot({path:'/downloads/mobile-screens/05b-المطبخ-تكملة.png'});console.log('05b');
await nav(p,'التحصيلات');
await p.screenshot({path:'/downloads/mobile-screens/07-التحصيلات.png'});console.log('07');
await p.evaluate(()=>window.scrollTo({top:650,behavior:'instant'}));await sleep(900);
await p.screenshot({path:'/downloads/mobile-screens/07b-التحصيلات-تكملة.png'});console.log('07b');
await nav(p,'الإعدادات');
await scrollToH(p,'^المستخدمين$');
await p.screenshot({path:'/downloads/mobile-screens/15-الإعدادات-مستخدمين.png'});console.log('15-users');
await nav(p,'الرئيسية');
await p.evaluate(()=>window.scrollTo({top:500,behavior:'instant'}));await sleep(900);
await p.screenshot({path:'/downloads/mobile-screens/01-الرئيسية.png'});console.log('01');
await p.close();

// CASHIER
p=await mkpage(cashier);
await nav(p,'الفواتير');
await p.screenshot({path:'/downloads/mobile-screens/03-الفواتير-كاشير.png'});console.log('03 cashier');
await browser.close();console.log('done');
