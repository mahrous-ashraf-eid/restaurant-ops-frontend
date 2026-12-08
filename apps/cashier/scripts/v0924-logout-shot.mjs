import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'general-manager', pin:'1111',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:820,height:950});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2000);
const clicked=await page.evaluate(()=>{
  const bar=document.querySelector('.tables-topbar');
  const btns=bar?[...bar.querySelectorAll('button')]:[];
  if(btns.length<2) return 'btns:'+btns.length;
  btns[btns.length-1].click(); return 'clicked '+btns.length;
});
console.log(clicked);await sleep(1000);
await page.screenshot({path:'/downloads/v0924-tables-logout.png'});
await browser.close();
