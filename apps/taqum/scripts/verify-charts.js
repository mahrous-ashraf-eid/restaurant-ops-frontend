const puppeteer=require('puppeteer-core');
(async()=>{const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox']});
const p=await b.newPage();p.on('pageerror',e=>console.log('ERR',e.message));
await p.setViewport({width:1300,height:1700});await p.goto('http://127.0.0.1:4700',{waitUntil:'networkidle0'});
await p.type('input[name=username]','demo-owner');await p.type('input[name=password]','demo-1234');await p.click('button[type=submit]');
await p.waitForSelector('nav');await new Promise(r=>setTimeout(r,800));
const skip=await p.$('.tour-card [data-x=skip]');if(skip){await skip.click();}
await p.evaluate(()=>{location.hash='#/analytics'});await new Promise(r=>setTimeout(r,2000));
await p.evaluate(()=>document.documentElement.classList.add('dark'));await new Promise(r=>setTimeout(r,300));
await p.screenshot({path:'/downloads/taqum-56-charts-dark.png'});
await p.evaluate(()=>document.documentElement.classList.remove('dark'));
await p.setViewport({width:390,height:2200,isMobile:true});await new Promise(r=>setTimeout(r,600));
await p.screenshot({path:'/downloads/taqum-57-charts-mobile.png'});await b.close()})()
