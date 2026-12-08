// رسوم التحليلات: SVG نقي بدون مكتبات - منحنى ناعم، دونات، حلقات، سبارك لاين
const ANC = (() => {
  const N = (v) => new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 0 }).format(v || 0);
  const COLORS = ['#1E9C68', '#E8B429', '#136B47', '#F2C84C', '#5bc98a', '#B9772F'];
  function smooth(pts) { // monotone cubic (no overshoot below zero)
    const n = pts.length; if (n < 2) return n ? `M${pts[0][0]},${pts[0][1]}` : '';
    const dx = [], m = [], t = [];
    for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1); }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) { if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; } const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b; if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; } }
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += ` C${pts[i][0] + h},${pts[i][1] + t[i] * h} ${pts[i + 1][0] - h},${pts[i + 1][1] - t[i + 1] * h} ${pts[i + 1][0]},${pts[i + 1][1]}`; }
    return d;
  }
  const nice = (v) => { const p = Math.pow(10, Math.floor(Math.log10(v || 1))), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
  const W = 520, H = 250, PL = 46, PR = 14, PT = 20, PB = 30;
  function geom(series, prev) {
    const n = series.length;
    const mx = nice(Math.max(1, ...series.map(s => s.revenue), ...(prev ? series.map(s => s.prevRevenue) : [])) * 1.05);
    const x = (i) => PL + (W - PL - PR) * (n === 1 ? 0.5 : i / (n - 1));
    const y = (v) => PT + (H - PT - PB) * (1 - v / mx);
    return { n, mx, x, y };
  }
  function hero(d, cmp, sel) {
    const S = d.daily, g = geom(S, cmp), { n, mx, x, y } = g;
    const pts = S.map((s, i) => [x(i), y(s.revenue)]), pp = S.map((s, i) => [x(i), y(s.prevRevenue)]);
    const line = smooth(pts), area = `${line} L${x(n - 1)},${H - PB} L${x(0)},${H - PB} Z`;
    const ticks = [0, .25, .5, .75, 1].map(t => `<line class="anc-grid" x1="${PL}" x2="${W - PR}" y1="${y(mx * t)}" y2="${y(mx * t)}"/><text class="anc-ax" x="${PL - 7}" y="${y(mx * t) + 3.5}" text-anchor="end">${t ? N(mx * t / 1000) + 'k' : '0'}</text>`).join('');
    const step = Math.ceil(n / 6);
    const xl = S.map((s, i) => i % step ? '' : `<text class="anc-ax" x="${x(i)}" y="${H - 10}" text-anchor="middle">${s.d.slice(5)}</text>`).join('');
    const act = S.filter(s => s.orders > 0), avg = act.length ? act.reduce((t, s) => t + s.revenue, 0) / act.length : 0;
    let bi = 0; S.forEach((s, i) => { if (s.revenue > S[bi].revenue) bi = i; });
    const best = S[bi] && S[bi].revenue > 0 ? `<g><circle class="anc-peak-ring" cx="${x(bi)}" cy="${y(S[bi].revenue)}" r="9"/><circle class="anc-peak" cx="${x(bi)}" cy="${y(S[bi].revenue)}" r="4.5"/><text class="anc-tag" x="${Math.min(Math.max(x(bi), PL + 24), W - PR - 24)}" y="${y(S[bi].revenue) - 14}" text-anchor="middle">أعلى يوم ${N(S[bi].revenue / 1000)}k</text></g>` : '';
    const avgL = avg ? `<line class="anc-avg" x1="${PL}" x2="${W - PR}" y1="${y(avg)}" y2="${y(avg)}"/><text class="anc-avg-t" x="${W - PR}" y="${y(avg) - 4}" text-anchor="end">المتوسط ${N(avg / 1000)}k</text>` : '';
    const selDot = sel != null ? `<line class="anc-cross" x1="${x(sel)}" x2="${x(sel)}" y1="${PT}" y2="${H - PB}"/><circle class="anc-sel-ring" cx="${x(sel)}" cy="${y(S[sel].revenue)}" r="9"/><circle class="anc-sel" cx="${x(sel)}" cy="${y(S[sel].revenue)}" r="4.5"/>` : '';
    return `<div class="anc-hero"><svg class="anc-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="الإيراد يوم بيوم">
      <defs><linearGradient id="ancA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E8B429" stop-opacity=".42"/><stop offset=".6" stop-color="#1E9C68" stop-opacity=".10"/><stop offset="1" stop-color="#1E9C68" stop-opacity="0"/></linearGradient>
      <linearGradient id="ancL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1E9C68"/><stop offset=".55" stop-color="#E8B429"/><stop offset="1" stop-color="#F2C84C"/></linearGradient>
      <filter id="ancG" x="-5%" y="-30%" width="110%" height="160%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
      ${ticks}${xl}${avgL}
      ${cmp ? `<path class="anc-prev" d="${smooth(pp)}"/>` : ''}
      <path class="anc-area" d="${area}"/><path class="anc-line" d="${line}" filter="url(#ancG)" pathLength="1"/>${best}${selDot}
      <rect class="anc-hit" x="${PL}" y="${PT}" width="${W - PL - PR}" height="${H - PT - PB}"/></svg><div class="anc-tip" hidden></div></div>`;
  }
  function bindHero(wrap, d, cmp, pick, hint) {
    const svg = wrap.querySelector('svg'), tip = wrap.querySelector('.anc-tip'), S = d.daily, g = geom(S, cmp);
    const idxAt = (cx) => { const r = svg.getBoundingClientRect(), vx = (cx - r.left) / r.width * W; let bi = 0, bd = 1e9; for (let i = 0; i < g.n; i++) { const dd = Math.abs(g.x(i) - vx); if (dd < bd) { bd = dd; bi = i; } } return bi; };
    const show = (i, cx) => {
      const s = S[i], r = svg.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      tip.hidden = false; tip.innerHTML = `<b>${hint.date(s.d)}</b><span>${N(s.revenue)} ج.م</span><small>${N(s.orders)} طلب</small>`;
      const px = g.x(i) / W * r.width + (r.left - wr.left), py = g.y(s.revenue) / H * r.height;
      tip.style.left = Math.min(Math.max(px - tip.offsetWidth / 2, 2), wr.width - tip.offsetWidth - 2) + 'px'; tip.style.top = Math.max(py - tip.offsetHeight - 14, 0) + 'px';
      let c = svg.querySelector('.anc-live'); if (!c) { c = document.createElementNS('http://www.w3.org/2000/svg', 'g'); c.setAttribute('class', 'anc-live'); svg.appendChild(c); }
      c.innerHTML = `<line class="anc-cross" x1="${g.x(i)}" x2="${g.x(i)}" y1="${PT}" y2="${H - PB}"/><circle class="anc-sel-ring" cx="${g.x(i)}" cy="${g.y(s.revenue)}" r="9"/><circle class="anc-sel" cx="${g.x(i)}" cy="${g.y(s.revenue)}" r="4.5"/>`;
    };
    svg.addEventListener('pointermove', e => show(idxAt(e.clientX), e.clientX));
    svg.addEventListener('pointerleave', () => { tip.hidden = true; const c = svg.querySelector('.anc-live'); if (c) c.remove(); });
    svg.addEventListener('click', e => pick(idxAt(e.clientX)));
  }
  function spark(vals, color = '#E8B429') {
    const w = 84, h = 28, n = vals.length; if (n < 2) return '';
    const mx = Math.max(...vals, 1), mn = Math.min(...vals, 0), r = (mx - mn) || 1;
    const pts = vals.map((v, i) => [2 + (w - 4) * i / (n - 1), h - 3 - (v - mn) / r * (h - 8)]);
    const d = smooth(pts), id = 's' + Math.random().toString(36).slice(2, 7);
    return `<svg class="anc-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${d} L${pts[n - 1][0]},${h} L${pts[0][0]},${h} Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/><circle cx="${pts[n - 1][0]}" cy="${pts[n - 1][1]}" r="2.6" fill="${color}"/></svg>`;
  }
  function ring(pct, color = '#E8B429', label) {
    const r = 15, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct)) / 100;
    return `<svg class="anc-ring" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true"><circle cx="20" cy="20" r="${r}" fill="none" class="anc-ring-bg" stroke-width="5"/><circle cx="20" cy="20" r="${r}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 20 20)"/></svg>`;
  }
  function donut(items, cap) {
    const R = 66, C = 2 * Math.PI * R, tot = items.reduce((t, i) => t + i.value, 0) || 1; let cum = 0;
    const segs = items.map((it, i) => { const len = Math.max(0, it.value / tot * C - 3), off = -cum; cum += it.value / tot * C; return `<circle class="anc-seg" data-i="${i}" cx="90" cy="90" r="${R}" fill="none" stroke="${it.color || COLORS[i % COLORS.length]}" stroke-width="24" stroke-dasharray="${len.toFixed(1)} ${(C - len).toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 90 90)"/>`; }).join('');
    return `<div class="anc-donut"><svg viewBox="0 0 180 180" width="100%" role="img">${segs}<g class="anc-dc"><text class="anc-d1" x="90" y="84" text-anchor="middle">${cap.top}</text><text class="anc-d2" x="90" y="104" text-anchor="middle">${cap.sub}</text></g></svg></div>`;
  }
  function scatter(pts, opt) { // pts: {x,y,label}
    const w = 520, h = 230, pl = 46, pr = 14, pt = 14, pb = 30;
    if (!pts.length) return '';
    const mx = Math.max(...pts.map(p => p.x)) * 1.08, my = nice(Math.max(...pts.map(p => p.y)) * 1.1);
    const X = v => pl + (w - pl - pr) * v / mx, Y = v => pt + (h - pt - pb) * (1 - v / my);
    const gl = [0, .5, 1].map(t => `<line class="anc-grid" x1="${pl}" x2="${w - pr}" y1="${Y(my * t)}" y2="${Y(my * t)}"/><text class="anc-ax" x="${pl - 7}" y="${Y(my * t) + 3.5}" text-anchor="end">${opt.yf(my * t)}</text>`).join('');
    const xs = [0, .5, 1].map(t => `<text class="anc-ax" x="${X(mx * t / 1.08 * 1.08 * (t === 1 ? 0.93 : 1))}" y="${h - 10}" text-anchor="middle">${N(mx * t * (t === 1 ? 0.93 : 1))}</text>`).join('');
    const dots = pts.map((p, i) => `<circle class="anc-bub" data-i="${i}" cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.r || 7}"/>`).join('');
    return `<svg class="anc-svg" viewBox="0 0 ${w} ${h}" width="100%" role="img">${gl}${xs}<text class="anc-ax" x="${w - pr}" y="${pt + 2}" text-anchor="end">${opt.xl} ←</text>${dots}</svg>`;
  }
  return { hero, bindHero, spark, ring, donut, scatter, COLORS, smooth };
})();
ANC.waterfall = function (steps, fmt) { // horizontal bridge: steps {label, v, total}
  const w = 520, rowH = 52, pl = 8, pr = 8, bw = w - pl - pr;
  let run = 0; const rows = steps.map(s => { const a = s.total ? 0 : run, b = s.total ? s.v : run + s.v; if (s.total) run = s.v; else run += s.v; return { ...s, a, b }; });
  const mx = Math.max(...rows.map(r => Math.max(r.a, r.b)), 1) * 1.02, X = v => pl + bw * v / mx, h = rows.length * rowH + 4;
  const body = rows.map((r, i) => { const y = i * rowH + 2, x1 = X(Math.min(r.a, r.b)), x2 = X(Math.max(r.a, r.b)), cls = r.total ? 'tot' : r.v >= 0 ? 'up' : 'dn';
    const prev = i ? rows[i - 1] : null;
    return `<g class="anc-wf" data-i="${i}" tabindex="0" role="button"><rect class="anc-wf-hit" x="0" y="${y}" width="${w}" height="${rowH - 2}"/><text class="anc-wl" x="${pl}" y="${y + 17}">${r.label}</text><text class="anc-wv ${cls}" x="${w - pr}" y="${y + 17}" text-anchor="end">${r.total ? '' : (r.v >= 0 ? '+' : '-')}${fmt(Math.abs(r.v))}</text>
      <rect class="anc-wb ${cls}" x="${x1}" y="${y + 27}" width="${Math.max(3, x2 - x1)}" height="15" rx="5"/>${prev ? `<line class="anc-wc" x1="${X(prev.b)}" x2="${X(prev.b)}" y1="${y - 8}" y2="${y + 27}"/>` : ''}</g>`; }).join('');
  return `<svg class="anc-svg" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="من الإيراد للربح">${body}</svg>`;
};
ANC.bullet = function (val, target, max, color) { // bar = actual, tick = target, bands
  const w = 520, h = 26, X = v => Math.min(w, w * v / max);
  return `<svg class="anc-bullet" viewBox="0 0 ${w} ${h}" width="100%" preserveAspectRatio="none" aria-hidden="true"><rect class="b1" x="0" y="0" width="${w}" height="${h}" rx="8"/><rect class="b2" x="0" y="0" width="${X(target)}" height="${h}" rx="8"/><rect x="0" y="8" width="${X(val)}" height="10" rx="5" fill="${color}"/><rect class="bt" x="${X(target) - 1.5}" y="2" width="3" height="${h - 4}" rx="1.5"/></svg>`;
};
