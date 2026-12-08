import puppeteer from 'puppeteer-core';
const BASE = 'https://PUT-PUBLIC-URL-HERE.example';
const browser = await puppeteer.launch({executablePath:'/usr/bin/google-chrome', headless:'new', args:['--no-sandbox','--disable-dev-shm-usage']});
const page = await browser.newPage();
await page.setViewport({width:1920, height:1080, deviceScaleFactor:1});
const errors = [];
page.on('pageerror', e => errors.push('pageerror: '+e.message));
page.on('console', m => { if (m.type()==='error') errors.push('console: '+m.text()); });
await page.goto(BASE, {waitUntil:'networkidle0', timeout:60000});
const login = await page.evaluate(async (base) => {
  const res = await fetch(base + '/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username: 'general-manager', pin:'1111', branch:'b1'})});
  const data = await res.json();
  if (data && data.token) { sessionStorage.setItem('fh-user', JSON.stringify(data)); return {ok:true, name:data.name, role:data.role}; }
  return {ok:false, data};
}, BASE);
console.log('login via public URL:', JSON.stringify(login));
await page.reload({waitUntil:'networkidle0', timeout:60000});
await new Promise(r=>setTimeout(r,3000));
await page.screenshot({path:'/downloads/fh-public-home.png'});
console.log('errors:', errors.length ? errors.slice(0,5).join(' | ') : 'none');
await browser.close();
