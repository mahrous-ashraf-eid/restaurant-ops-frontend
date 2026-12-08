import puppeteer from 'puppeteer-core';
export const B = 'http://localhost:4600';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launch() {
  const owner = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: 1, pin: '2222', branch: 'b1' }) })).json();
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  await page.goto(B, { waitUntil: 'networkidle0' });
  await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, owner);
  await page.evaluateOnNewDocument(() => { window.__injectCur = () => {
    if (document.getElementById('__cur')) return;
    const st = document.createElement('style');
    st.textContent = `#__cur{position:fixed;left:960px;top:540px;width:20px;height:20px;border-radius:50%;background:rgba(13,77,58,.92);border:2.5px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.45);z-index:999999;pointer-events:none;transform:translate(-50%,-50%)}
    #__cur .ring{position:absolute;inset:-9px;border-radius:50%;border:2px solid rgba(13,77,58,.5)}
    @keyframes __rip{0%{transform:translate(-50%,-50%) scale(.4);opacity:.9}100%{transform:translate(-50%,-50%) scale(2.4);opacity:0}}
    .__ripple{position:fixed;width:26px;height:26px;border-radius:50%;border:3px solid #0d4d3a;z-index:999998;pointer-events:none;animation:__rip .55s ease-out forwards}`;
    document.head.appendChild(st);
    const c = document.createElement('div'); c.id = '__cur'; c.innerHTML = '<div class="ring"></div>'; document.body.appendChild(c);
    window.__curPos = { x: 960, y: 540 };
    window.__moveCur = (tx, ty, dur = 550) => new Promise(res => {
      const el = document.getElementById('__cur'), p0 = { ...window.__curPos }, t0 = performance.now();
      const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        const x = p0.x + (tx - p0.x) * e, y = p0.y + (ty - p0.y) * e;
        el.style.left = x + 'px'; el.style.top = y + 'px';
        if (k < 1) requestAnimationFrame(step); else { window.__curPos = { x: tx, y: ty }; res(); } };
      requestAnimationFrame(step);
    });
    window.__ripple = (x, y) => { const r = document.createElement('div'); r.className = '__ripple'; r.style.left = x + 'px'; r.style.top = y + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 600); };
  };
  if (document.body) window.__injectCur(); else document.addEventListener('DOMContentLoaded', window.__injectCur);
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(2500);
  await page.evaluate(() => window.__injectCur && window.__injectCur());
  return { browser, page };
}

export async function box(page, el) { const b = await el.boundingBox(); return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; }
export async function centerScroll(page, el) { await page.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'smooth' }), el); await sleep(750); }
export async function hover(page, el, dwellMs = 900) { await centerScroll(page, el); const p = await box(page, el); if (!p) return; await page.evaluate((x, y) => window.__moveCur(x, y), p.x, p.y); await sleep(dwellMs); return p; }
export async function click(page, el, dwellMs = 900) { const p = await hover(page, el, 450); if (!p) return; await page.evaluate((x, y) => window.__ripple(x, y), p.x, p.y); await sleep(200); await el.click(); await sleep(dwellMs); }
export async function byText(page, selector, text, exact = true) {
  return page.evaluateHandle((sel, t, ex) => { const els = [...document.querySelectorAll(sel)]; return els.find(e => { const s = (e.textContent || '').trim(); return ex ? s === t : s.includes(t); }) || null; }, selector, text, exact).then(h => h.asElement());
}
export async function hoverText(page, selector, text, exact = true, dwellMs = 900) { const el = await byText(page, selector, text, exact); if (el) return hover(page, el, dwellMs); }
export async function clickText(page, selector, text, exact = true, dwellMs = 1000) { const el = await byText(page, selector, text, exact); if (el) return click(page, el, dwellMs); console.log('MISS click:', text); }
export async function nav(page, label) { await clickText(page, '.nav-btn', label, false, 2200); }
export async function scrollPage(page, dy, ms = 900) { await page.evaluate((d, m) => { let targets = [document.scrollingElement, ...document.querySelectorAll('.main, .page')].filter((e, i, a) => e && a.indexOf(e) === i && e.scrollHeight > e.clientHeight + 4); if (!targets.length) targets = [document.scrollingElement]; const starts = targets.map(e => e.scrollTop), t0 = performance.now(); const step = t => { const k = Math.min(1, (t - t0) / m), e = 1 - Math.pow(1 - k, 3); targets.forEach((el, i) => { el.scrollTop = starts[i] + d * e; }); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }, dy, ms); await sleep(ms + 250); }
export async function startRec(page, path) { return page.screencast({ path }); }
