const puppeteer=require('puppeteer-core');
const BASE=process.env.BASE||'http://127.0.0.1:4700';
(async()=>{
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage(); await page.setViewport({width:1440,height:960});
  await page.goto(BASE,{waitUntil:'networkidle0'});
  await page.type('input[name=username]','demo-owner');
  await page.type('input[name=password]','demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav',{timeout:10000});
  await new Promise(r=>setTimeout(r,600));
  const skip=await page.$('.tour-card [data-x=skip]'); if(skip){await skip.click();await new Promise(r=>setTimeout(r,300));}
  await page.evaluate(()=>{location.hash='#/employees';});
  await new Promise(r=>setTimeout(r,1200));
  // type variant spelling "ساره" into the topbar global search
  await page.click('#globalSearch');
  await page.type('#globalSearch','ساره');
  await new Promise(r=>setTimeout(r,900));
  await page.screenshot({path:'/downloads/taqum-45-search-variant.png'});
  const rows=await page.evaluate(()=>[...document.querySelectorAll('#searchResults button')].slice(0,5).map(b=>b.innerText.replace(/\n/g,' | ')));
  console.log('results:',JSON.stringify(rows));
  await browser.close();
  console.log('ok');
})().catch(e=>{console.error('FAIL:',e.message);process.exit(1)});
