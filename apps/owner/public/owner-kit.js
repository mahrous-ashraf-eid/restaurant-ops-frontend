// owner-kit.js: small, dependency-free, RTL-safe dashboard pieces for the owner app. Original code (no third-party code copied).
// Rules follow public MIT guidance (abdiraimov-otabek/dashboard-design-skill, Community-Access/accessibility-agents), see README.
const NF = {
  egp: new Intl.NumberFormat('ar-EG-u-nu-latn', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 }),
  num: new Intl.NumberFormat('ar-EG-u-nu-latn'),
  pct: new Intl.NumberFormat('ar-EG-u-nu-latn', { style: 'percent', maximumFractionDigits: 1 }),
  compact: new Intl.NumberFormat('ar-EG-u-nu-latn', { notation: 'compact', maximumFractionDigits: 1 }),
};
export const fmt = {
  egp: v => v == null ? '—' : NF.egp.format(v),           // "—" for no data, never a fake 0
  num: v => v == null ? '—' : NF.num.format(v),
  pct: v => v == null ? '—' : (v > 0 && v < 0.001 ? '<0.1%' : NF.pct.format(v)),
  compact: v => v == null ? '—' : NF.compact.format(v),
};
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// numbers and ranges are bidi-isolated so "1.3 / 5" never flips inside Arabic text
const bdi = s => `<bdi>${esc(s)}</bdi>`;

// Delta vs a baseline. Direction shown by arrow + text, never colour alone. `goodWhen`: 'up' | 'down'.
export function delta(cur, prev, goodWhen = 'up', minBase = 0) {
  if (cur == null || prev == null || prev === 0) return { text: '—', cls: 'flat', arrow: '' };
  const d = (cur - prev) / Math.abs(prev), small = Math.abs(prev) < minBase;     // tiny base never shouts
  const up = d > 0, bad = !small && (goodWhen === 'up' ? d < 0 : d > 0);
  return { text: fmt.pct(Math.abs(d)), arrow: up ? '▲' : d < 0 ? '▼' : '', cls: small ? 'flat' : bad ? 'bad' : (d === 0 ? 'flat' : 'good') };
}

// KPI card: value + one baseline + optional goal bullet (value vs target tick)
export function kpiCard({ label, value, valueText, prev, goodWhen = 'up', goal, goalLabel, spark, minBase = 0 }) {
  const dl = delta(value, prev, goodWhen, minBase);
  let bullet = '';
  if (goal != null && value != null) {
    const max = Math.max(goal * 1.5, value * 1.1), w = Math.min(100, value / max * 100), g = goal / max * 100;
    bullet = `<div class="bullet" role="img" aria-label="${esc(label)}: ${esc(valueText)} ${esc(goalLabel || 'الهدف')} ${esc(fmt.pct(goal))}"><i style="inset-inline-start:0;width:${w}%"></i><b style="inset-inline-start:${g}%"></b></div>`;
  }
  return `<article class="kpi"><div class="lbl">${esc(label)}</div><div class="val">${bdi(valueText ?? fmt.num(value))}</div>
  <div class="dl ${dl.cls}"><span aria-hidden="true">${dl.arrow}</span> ${bdi(dl.text)} <span class="mut">عن الفترة السابقة</span></div>${bullet}${spark ? sparkline(spark, { label: label }) : ''}</article>`;
}

// Sparkline. In RTL the oldest point sits on the right (reads in the same direction as the text); pass rtl:false to keep LTR.
export function sparkline(vals, { w = 120, h = 32, rtl = true, label = '' } = {}) {
  const clean = vals.filter(v => v != null); if (clean.length < 2) return '';
  const lo = Math.min(...clean), hi = Math.max(...clean), r = hi - lo || 1, n = vals.length;
  const pts = vals.map((v, i) => v == null ? null : [(rtl ? n - 1 - i : i) / (n - 1) * (w - 4) + 2, h - 2 - (v - lo) / r * (h - 4)]).filter(Boolean);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const last = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="اتجاه ${esc(label)}: من ${esc(fmt.compact(clean[0]))} إلى ${esc(fmt.compact(clean[clean.length - 1]))}"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.5" fill="currentColor"/></svg>`;
}

// Branch comparison: ranked horizontal bars (length encodes value), target tick, plus a real data table for screen readers/PDF.
export function branchCompare({ title, rows, target, format = fmt.egp, goodWhen = 'up', id = 'bc' }) {
  const sorted = [...rows].sort((a, b) => goodWhen === 'down' ? a.value - b.value : b.value - a.value);
  const max = Math.max(...sorted.map(r => r.value), target ?? 0) * 1.05 || 1;
  const bars = sorted.map(r => {
    const bad = target != null && (goodWhen === 'down' ? r.value > target : r.value < target);
    return `<li class="br ${bad ? 'bad' : ''}"><span class="nm">${esc(r.name)}</span><span class="track" aria-hidden="true"><i style="width:${r.value / max * 100}%"></i>${target != null ? `<b style="inset-inline-start:${target / max * 100}%"></b>` : ''}</span><span class="vl">${bdi(format(r.value))}</span>${bad ? '<span class="flag">يحتاج متابعة</span>' : ''}</li>`;
  }).join('');
  const table = `<details class="dt"><summary>عرض الجدول</summary><table id="${id}-t"><caption>${esc(title)}</caption><thead><tr><th scope="col">الفرع</th><th scope="col">القيمة</th></tr></thead><tbody>${sorted.map(r => `<tr><th scope="row">${esc(r.name)}</th><td>${bdi(format(r.value))}</td></tr>`).join('')}</tbody></table></details>`;
  return `<section class="card"><h3>${esc(title)}</h3><ol class="bars">${bars}</ol>${table}</section>`;
}

// Alerts: icon + short text + one action. Severity never by colour alone. Announced politely to assistive tech.
export function alertList(items) {
  if (!items.length) return `<section class="card"><h3>تنبيهات</h3><p class="mut">مفيش تنبيهات دلوقتي</p></section>`;
  const ico = { high: '⚠', med: '●', low: '○' }, lab = { high: 'عاجل', med: 'متوسط', low: 'للعلم' };
  return `<section class="card" aria-live="polite"><h3>تنبيهات</h3><ul class="alerts">${items.map(a => `<li class="al ${a.sev}"><span class="ic" aria-hidden="true">${ico[a.sev]}</span><span class="tx"><span class="sv">${lab[a.sev]}:</span> ${esc(a.text)}</span><a class="act" href="${esc(a.href || '#')}">${esc(a.action)}</a></li>`).join('')}</ul></section>`;
}
