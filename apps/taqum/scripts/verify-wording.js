const puppeteer=require('puppeteer-core');
const BASE='http://127.0.0.1:4700';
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
  await page.screenshot({path:'/downloads/taqum-52-wording-employees.png',clip:{x:0,y:60,width:900,height:120}});
  await page.evaluate(()=>{location.hash='#/attendance';});
  await new Promise(r=>setTimeout(r,1200));
  await page.screenshot({path:'/downloads/taqum-53-wording-attendance.png'});
  await browser.close();
  console.log('ok');
})().catch(e=>{console.error('FAIL:',e.message);process.exit(1)});
