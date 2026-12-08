import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=async(u,p)=>(await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:u,pin:p,branch:'b1'})})).json());
const mgr=await login(1,'2222');
// bind cashier (user 2) to floor 2 for the restricted shot (unbound again after)
await fetch(B+'/api/users/2',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+mgr.token},body:JSON.stringify({allowed_floors:[2]})});
const cash=await login(2,'1111');
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const errors=[];
const open=async(u,w=1400,h=900)=>{const page=await browser.newPage();await page.setViewport({width:w,height:h});
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(B,{waitUntil:'networkidle0'});
  await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},u);
  await page.reload({waitUntil:'networkidle0'});await sleep(2500);return page;};
const goTables=async page=>{await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2600);};

// 1) manager wide view, floor 2 (has all three states)
let p=await open(mgr);await goTables(p);
await p.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('الدور 2'))?.click();});await sleep(1500);
await p.screenshot({path:'/downloads/v0926-cards-wide.png'});
await p.close();

// 2) settings: users table with floors column
p=await open(mgr,1200,1000);
await p.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الإعدادات'))?.click();});await sleep(2500);
await p.evaluate(()=>{const el=[...document.querySelectorAll('h3')].find(h=>(h.textContent||'').includes('المستخدمون'));el?.scrollIntoView({block:'start'});window.scrollBy(0,-80);});await sleep(800);
await p.screenshot({path:'/downloads/v0926-settings-users.png'});
// open floors edit modal for the cashier row
await p.evaluate(()=>{[...document.querySelectorAll('table tr')].find(r=>(r.textContent||'').includes('كاشير')&&(r.textContent||'').includes('الدور'))?.querySelectorAll('button')?.[1]?.click();});await sleep(1000);
await p.screenshot({path:'/downloads/v0926-floors-modal.png'});
await p.close();

// 3) restricted cashier: tables screen shows only الدور 2
p=await open(cash);await goTables(p);
await p.screenshot({path:'/downloads/v0926-cashier-restricted.png'});
await p.close();

await browser.close();
// unbind again
await fetch(B+'/api/users/2',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+mgr.token},body:JSON.stringify({allowed_floors:[]})});
console.log('done; js errors:',errors.length);
