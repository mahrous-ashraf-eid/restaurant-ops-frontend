// Console-error + broken-link sweep across all cashier screens.
import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'owner',password:'demo-owner-123',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:1440,height:1000});
const errors=[];
page.on('console',m=>{if(m.type()==='error')errors.push('[console] '+m.text().slice(0,200));});
page.on('pageerror',e=>errors.push('[pageerror] '+String(e).slice(0,200)));
page.on('requestfailed',r=>{const u=r.url();if(!u.includes('favicon'))errors.push('[reqfail] '+(r.failure()?.errorText||'')+' '+u.slice(0,120));});
page.on('response',r=>{if(r.status()>=400&&!r.url().includes('favicon'))errors.push('[http'+r.status()+'] '+r.url().slice(0,120));});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(1500);
const visited=[];
for(let round=0;round<3;round++){
  const navs=await page.evaluate(()=>[...document.querySelectorAll('.nav-btn')].map(n=>(n.textContent||'').trim()));
  for(const label of navs){
    if(visited.includes(label))continue;
    const before=errors.length;
    await page.evaluate(l=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').trim()===l)?.click();},label);
    await sleep(1800);
    visited.push(label);
    const newErr=errors.slice(before).map(e=>label+' :: '+e);
    if(newErr.length)console.log(newErr.join('\n'));
  }
}
console.log('VISITED: '+visited.length+' screens');
console.log('TOTAL ERRORS: '+errors.length);
if(errors.length)console.log(errors.join('\n'));
await browser.close();
