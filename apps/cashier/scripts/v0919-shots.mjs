// v0.9.19 screenshots: dine-in flow steps + tickets + settings + Z captain sales
import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'general-manager', pin:'1111',branch:'b1'})})).json();
// guarantee a dine_in captain + method order on the kitchen board
const prods=await(await fetch(B+'/api/products',{headers:{Authorization:'Bearer '+login.token}})).json();
const captains=await(await fetch(B+'/api/captains',{headers:{Authorization:'Bearer '+login.token}})).json();
const tables=await(await fetch(B+'/api/tables',{headers:{Authorization:'Bearer '+login.token}})).json();
const fish=prods.find(p=>p.daily_price&&p.category_id===9);
const tray=prods.find(p=>p.price>0&&!p.daily_price);
const ft=tables.find(t=>t.status==='free');
await fetch(B+'/api/orders',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+login.token},body:JSON.stringify({order_type:'dine_in',table_id:ft?.id,captain_id:captains[0]?.id,items:[{product_id:fish.id,qty:0.94,unit_price:360,cook_method:'grill',note:'من غير بصل'},{product_id:tray.id,qty:2}]})});
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:760,height:1150});
await page.evaluateOnNewDocument(()=>{window.print=()=>{};});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');localStorage.removeItem('fh-kitchen-dismissed');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(1800);
const nav=async(txt)=>{await page.evaluate(t=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(t))?.click();},txt);await sleep(2200);};

// 1) Tables: floor tabs + grid, then tap a free table -> captain modal
await nav('الطاولات');
await page.screenshot({path:'/downloads/v0919-tables.png'});
await page.evaluate(()=>{const btns=[...document.querySelectorAll('button')].filter(b=>/طاولة/.test(b.textContent||''));const free=btns.find(b=>!/مشغولة|الحساب/.test(b.textContent||''));free?.click();});
await sleep(1200);
console.log('captain modal:',await page.evaluate(()=>!!document.querySelector('.modal')));
await page.screenshot({path:'/downloads/v0919-captain-modal.png'});

// 2) pick captain -> POS with captain chips
await page.evaluate(()=>{[...document.querySelectorAll('.modal .cat-chip')][0]?.click();});
await sleep(2200);
await page.screenshot({path:'/downloads/v0919-pos-captain.png'});

// 3) cooking-method modal: fish category -> tap fish -> weight modal -> method modal
await page.evaluate(()=>{[...document.querySelectorAll('.cat-chip')].filter(c=>/أسماك/.test(c.textContent||''))[0]?.click();});
await sleep(1500);
await page.evaluate(()=>{document.querySelector('.product-tile')?.click();});
await sleep(1200);
const ins=await page.$$('.modal input');
console.log('weight inputs:',ins.length);
if(ins.length>=2){await ins[0].click({clickCount:3});await ins[0].type('360');await ins[1].click();await ins[1].type('0.94');await ins[1].press('Enter');await sleep(1200);}
console.log('method modal:',await page.evaluate(()=>document.querySelector('.modal')?.textContent?.includes('التسوية')));
await page.screenshot({path:'/downloads/v0919-method-modal.png'});
await page.evaluate(()=>{[...document.querySelectorAll('.modal .cat-chip')].find(c=>(c.textContent||'').includes('مشوي'))?.click();});
await sleep(1000);

// 4) kitchen card with captain + method
await nav('مطبخ');
await page.screenshot({path:'/downloads/v0919-kitchen-card.png'});
// kitchen ticket print preview of the dine-in order (has captain row)
await page.evaluate(()=>{const cards=[...document.querySelectorAll('.kitchen-card')].filter(c=>!(c.textContent||'').includes('اتلغى'));const c=cards.find(c=>(c.textContent||'').includes('كابتن'))||cards[0];if(!c)return;[...c.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='طباعة')?.click();});
await sleep(1500);
await page.screenshot({path:'/downloads/v0919-kitchen-ticket.png'});

// 5) receipt preview from Bills (pick the dine_in TN-000073-like row: first print button)
await nav('الفواتير');
await page.evaluate(()=>{const btns=[...document.querySelectorAll('button')].filter(b=>(b.textContent||'').trim()==='طباعة');btns[0]?.click();});
await sleep(1800);
await page.screenshot({path:'/downloads/v0919-receipt.png'});

// 6) settings: captains + method cats (manager login)
const mgr=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
await page.evaluate(u=>{sessionStorage.setItem('fh-user',JSON.stringify(u));},mgr);
await page.reload({waitUntil:'networkidle0'});await sleep(1800);
await nav('الإعدادات');
await page.evaluate(()=>{const h=[...document.querySelectorAll('h3')].find(x=>(x.textContent||'').includes('الكباتن'));h?.scrollIntoView({block:'center'});});
await sleep(600);
await page.screenshot({path:'/downloads/v0919-settings-captains.png'});
await page.evaluate(()=>{const h=[...document.querySelectorAll('h3')].find(x=>(x.textContent||'').includes('فئات التسويات'));h?.scrollIntoView({block:'center'});});
await sleep(600);
await page.screenshot({path:'/downloads/v0919-settings-methods.png'});

// 7) Z report captain sales
await nav('الورديات');
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>/تقرير|X|Z|عرض/.test(b.textContent||''))?.click();});
await sleep(1800);
await page.evaluate(()=>{const el=[...document.querySelectorAll('*')].find(x=>x.children.length===0&&(x.textContent||'').trim()==='مبيعات الكباتن');el?.scrollIntoView({block:'center'});});
await sleep(500);
await page.screenshot({path:'/downloads/v0919-zreport.png'});

await browser.close();console.log('done');
