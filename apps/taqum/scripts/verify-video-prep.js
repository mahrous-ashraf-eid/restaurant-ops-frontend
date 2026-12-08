const puppeteer = require('puppeteer-core');
const BASE='http://127.0.0.1:4700';
(async()=>{
  let cookie='';
  const api = async (m,p,body)=>{ const r=await fetch(BASE+p,{method:m,headers:{'Content-Type':'application/json',Cookie:cookie},body:body?JSON.stringify(body):undefined}); const sc=r.headers.get('set-cookie'); if(sc) cookie=sc.split(';')[0]; return {s:r.status,j:await r.json().catch(()=>null)}; };
  await api('POST','/api/auth/login',{username:'demo-owner',password:'demo-1234'});
  const run=(await api('POST','/api/payroll/run',{month:'2026-11'})).j;
  console.log('run built:',run.run_id,'employees:',run.employees);
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage(); await page.setViewport({width:1440,height:960});
  // payroll run screen as owner
  await page.goto(BASE,{waitUntil:'networkidle0'});
  await page.type('input[name=username]','demo-owner');
  await page.type('input[name=password]','demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav',{timeout:10000});
  await new Promise(r=>setTimeout(r,600));
  const skip=await page.$('.tour-card [data-x=skip]'); if(skip){await skip.click();await new Promise(r=>setTimeout(r,300));}
  await page.evaluate(()=>{location.hash='#/kiosk';});
  await new Promise(r=>setTimeout(r,1500));
  await page.screenshot({path:'/downloads/taqum-41-video-kiosk.png'});
  await page.evaluate((id)=>{location.hash='#/payroll/'+id;},run.run_id);
  await new Promise(r=>setTimeout(r,1500));
  await page.screenshot({path:'/downloads/taqum-42-video-payroll.png'});
  await page.evaluate(()=>{location.hash='#/dashboard';});
  await new Promise(r=>setTimeout(r,1500));
  await page.screenshot({path:'/downloads/taqum-43-video-dashboard.png'});
  await browser.close();
  console.log('ok');
})().catch(e=>{console.error('FAIL:',e.message);process.exit(1)});
