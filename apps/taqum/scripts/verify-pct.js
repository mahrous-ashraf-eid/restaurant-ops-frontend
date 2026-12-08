const puppeteer=require('puppeteer-core');
(async()=>{const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox']});
const p=await b.newPage();await p.setViewport({width:1440,height:1500});await p.goto('http://127.0.0.1:4700',{waitUntil:'networkidle0'});
await p.type('input[name=username]','demo-owner');await p.type('input[name=password]','demo-1234');await p.click('button[type=submit]');
await p.waitForSelector('nav');await new Promise(r=>setTimeout(r,2500));
const skip=await p.$('.tour-card [data-x=skip]');if(skip){await skip.click();await new Promise(r=>setTimeout(r,300));}
await p.evaluate(()=>{const e=document.querySelector('#laborPanel');if(e)e.scrollIntoView()});
await new Promise(r=>setTimeout(r,500));
console.log(await p.evaluate(()=>document.querySelector('#laborPanel')?.innerText));
await p.screenshot({path:'/downloads/taqum-54-pct-guard.png'});await b.close()})()
