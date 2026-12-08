// "Dead UI" sweep: click every control on every screen and report the ones that do nothing (no request, no DOM change, no dialog, no navigation).
// usage: require('./deadui').crawl(b, { name, tabUrls: [...], skip: /regex/ })
const { sleep } = require('./lib.js');
const INSTR = `(()=>{if(window.__dui)return;window.__dui={f:0,c:0,o:0};const F=window.fetch;window.fetch=function(){window.__dui.f++;return F.apply(this,arguments)};const X=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.send=function(){window.__dui.f++;return X.apply(this,arguments)};window.confirm=()=>{window.__dui.c++;return false};window.prompt=()=>{window.__dui.c++;return null};window.alert=()=>{window.__dui.c++};window.open=()=>{window.__dui.o++;return null};})()`;
const LIST = `(()=>{const q='button, a[href], [onclick], select, input[type=checkbox], input[type=radio], summary, [role=button], [role=tab], label[for]';const out=[];document.querySelectorAll(q).forEach((e,i)=>{const r=e.getBoundingClientRect();if(!r.width||!r.height||e.disabled||getComputedStyle(e).visibility==='hidden')return;out.push({k:(e.tagName+'|'+(e.id||'')+'|'+(e.getAttribute('data-tab')||e.getAttribute('data-nav')||e.getAttribute('data-act')||e.getAttribute('href')||'')+'|'+(e.textContent||e.getAttribute('aria-label')||e.title||'').trim().slice(0,40)+'|'+(e.className||'').toString().slice(0,30))})});return JSON.stringify(out)})()`;
function probe(key) { return `(()=>{const k=${JSON.stringify(key)};const q='button, a[href], [onclick], select, input[type=checkbox], input[type=radio], summary, [role=button], [role=tab], label[for]';const els=[...document.querySelectorAll(q)].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&!e.disabled});const e=els.find(e=>(e.tagName+'|'+(e.id||'')+'|'+(e.getAttribute('data-tab')||e.getAttribute('data-nav')||e.getAttribute('data-act')||e.getAttribute('href')||'')+'|'+(e.textContent||e.getAttribute('aria-label')||e.title||'').trim().slice(0,40)+'|'+(e.className||'').toString().slice(0,30))===k);if(!e)return JSON.stringify({gone:1});
 const snap=()=>JSON.stringify({h:document.body.innerHTML.length,t:document.body.innerText.length,loc:location.hash,d:document.querySelectorAll('dialog[open],[role=dialog],.modal,.overlay,.toast,#toast').length,f:window.__dui.f,c:window.__dui.c,o:window.__dui.o,v:e.value,ck:e.checked,ex:e.open,cls:e.className,pr:e.getAttribute('aria-pressed')+e.getAttribute('aria-selected')});
 const before=snap();e.scrollIntoView({block:'center'});
 if(e.tagName==='SELECT'){const i=e.selectedIndex;if(e.options.length>1){e.selectedIndex=(i+1)%e.options.length;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}}else{e.click()}
 return JSON.stringify({before,html:e.outerHTML.slice(0,160)})})()`; }
const AFTER = `(()=>JSON.stringify({h:document.body.innerHTML.length,t:document.body.innerText.length,loc:location.hash,d:document.querySelectorAll('dialog[open],[role=dialog],.modal,.overlay,.toast,#toast').length,f:window.__dui.f,c:window.__dui.c,o:window.__dui.o}))()`;
async function crawl(b, { name, tabUrls, skip = /خروج|logout|sign.?out|nav-item/i, settle = 700, limit = 60 }) {
  const dead = [], seen = []; let total = 0;
  for (const t of tabUrls) {
    const url = typeof t === 'string' ? t : t.url + '#' + t.name, open = async () => { await b.go(typeof t === 'string' ? t : t.url); if (t.js) { await b.ev(t.js); await sleep(900); } await b.ev(INSTR); };
    await open(); await sleep(400);
    // dismiss onboarding tours that block clicks
    await b.ev(`(()=>{const x=[...document.querySelectorAll('button')].find(e=>/تخط|skip/i.test(e.textContent));x&&x.click()})()`);
    const els = JSON.parse(await b.ev(LIST) || '[]').slice(0, limit); let n = 0;
    for (const el of els) {
      if (skip.test(el.k)) continue; if (process.env.DBG) console.log(Date.now() % 1000000, url.slice(-14), el.k.slice(0, 50));
      const cur = await b.ev('location.href'); if (!cur || cur.split('#')[0] + (cur.includes('#') ? '#' : '') === '') { }
      const r = JSON.parse(await b.ev(probe(el.k)) || '{}'); if (r.gone) continue;
      await sleep(settle);
      const bef = JSON.parse(r.before), aft = JSON.parse(await b.ev(AFTER) || '{}'); total++; n++;
      const moved = aft.h !== bef.h || aft.t !== bef.t || aft.loc !== bef.loc || aft.d !== bef.d || aft.f !== bef.f || aft.c !== bef.c || aft.o !== bef.o;
      const st = JSON.parse(await b.ev(probe(el.k).replace('e.click()', 'void 0').replace(/e\.selectedIndex=\(i\+1\)%e\.options\.length;.*?\}\}/, '}') ) || '{}'); // read-only re-snap of the control's own state
      const own = st.before ? JSON.parse(st.before) : {}; const ownChanged = own.v !== bef.v || own.ck !== bef.ck || own.ex !== bef.ex || own.cls !== bef.cls || own.pr !== bef.pr;
      if (!moved && !ownChanged) dead.push({ screen: url.replace(/^https?:\/\/[^/]+/, ''), el: el.k.split('|').slice(0, 4).join(' | '), html: r.html });
      // if the click navigated away to another app screen or opened a modal, return to the screen
      if (aft.loc !== bef.loc || aft.d > bef.d) { await open(); await b.ev(`(()=>{const x=[...document.querySelectorAll('button')].find(e=>/تخط|skip/i.test(e.textContent));x&&x.click()})()`); await sleep(400); }
    }
    seen.push(url.replace(/^https?:\/\/[^/]+/, '') + ' (' + n + ')');
  }
  return { name, total, dead, seen, issues: b.take() };
}
module.exports = { crawl };
