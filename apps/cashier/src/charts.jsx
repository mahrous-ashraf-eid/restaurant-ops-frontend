// Tiny dependency-free SVG charts for the analytics page. Theme-aware via fixed
// palette that reads on both dark and light themes. Demo data — للعرض فقط.
import React from 'react';

export const CHART_COLORS = ['#E8B429', '#2e9e6b', '#4a90d9', '#e07b39', '#8e6cc9', '#e05c5c', '#3aa6a6', '#b8860b', '#6b8e23', '#c0668f'];

// Donut + legend. data: [{ label, value }]. Values <= 0 are skipped.
export function Donut({ data, size = 150, thickness = 24, fmtVal }) {
  const items = (data || []).filter(d => d.value > 0);
  const total = items.reduce((s, d) => s + d.value, 0);
  if (!items.length || total <= 0) return null;
  const r = (size - thickness) / 2;
  const cx = size / 2, cy = size / 2;
  const C = 2 * Math.PI * r;
  let acc = 0;
  const segs = items.map((d, i) => {
    const frac = d.value / total;
    const seg = { ...d, frac, offset: acc, color: CHART_COLORS[i % CHART_COLORS.length] };
    acc += frac;
    return seg;
  });
  return (
    <div className="donut-wrap">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ direction: 'ltr', flexShrink: 0 }}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--line)" strokeWidth={thickness} />
        {segs.map(s => (
          <circle key={s.label} cx={cx} cy={cy} r={r} fill="none"
            stroke={s.color} strokeWidth={thickness}
            strokeDasharray={`${Math.max(s.frac * C - 1.5, 0.5)} ${C}`}
            strokeDashoffset={-s.offset * C + C / 4}
            strokeLinecap="butt">
            <title>{`${s.label}: ${fmtVal ? fmtVal(s.value) : s.value} (${Math.round(s.frac * 100)}%)`}</title>
          </circle>
        ))}
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central"
          style={{ fill: 'var(--ink)', fontWeight: 800, fontSize: size * 0.11 }}>
          {total >= 100000 ? `${Math.round(total / 1000)}k` : Math.round(total).toLocaleString('en-US')}
        </text>
      </svg>
      <div className="donut-legend">
        {segs.map(s => (
          <div className="donut-legend-row" key={s.label}>
            <span className="donut-dot" style={{ background: s.color }} />
            <span className="donut-name">{s.label}</span>
            <span className="donut-val">{fmtVal ? fmtVal(s.value) : s.value} · {Math.round(s.frac * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Area/line trend. data: [{ label, value, title? }] in chronological order.
export function TrendLine({ data, height = 150, fmtVal }) {
  const pts = (data || []).filter(Boolean);
  if (!pts.length) return null;
  const W = 620, H = height, padX = 58, padTop = 22, padBottom = 26;
  const iw = W - padX * 2, ih = H - padTop - padBottom;
  const max = Math.max(...pts.map(p => p.value), 1);
  const x = (i) => pts.length === 1 ? W / 2 : padX + (i / (pts.length - 1)) * iw;
  const y = (v) => padTop + ih - (v / max) * ih;
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.value)}`).join(' ');
  const area = `${line} L${x(pts.length - 1)},${padTop + ih} L${x(0)},${padTop + ih} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', direction: 'ltr', display: 'block' }}>
      <defs>
        <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map(f => (
        <line key={f} x1={padX} x2={W - padX} y1={padTop + ih * f} y2={padTop + ih * f}
          stroke="var(--line)" strokeWidth="1" strokeDasharray="3 5" />
      ))}
      {pts.length > 1 && <path d={area} fill="url(#trendFill)" />}
      {pts.length > 1 && <path d={line} fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
      {pts.map((p, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(p.value)} r="4" fill="var(--primary)" stroke="var(--surface)" strokeWidth="2">
            <title>{p.title || `${p.label}: ${fmtVal ? fmtVal(p.value) : p.value}`}</title>
          </circle>
          {p.value > 0 && (
            <text x={x(i)} y={y(p.value) - 9} textAnchor="middle"
              style={{ fill: 'var(--muted)', fontSize: 'var(--fh-fs-11)', fontWeight: 700 }}>
              {fmtVal ? fmtVal(p.value) : p.value}
            </text>
          )}
          <text x={x(i)} y={H - 6} textAnchor="middle" style={{ fill: 'var(--muted)', fontSize: 'var(--fh-fs-11)' }}>{p.label}</text>
        </g>
      ))}
    </svg>
  );
}

// Heatmap: rows = weekdays, columns = 4-hour blocks. Intensity is relative to the busiest cell.
export function Heatmap({ grid, rowLabels, colLabels }) {
  const max = Math.max(1, ...grid.flat());
  return (
    <div style={{ overflowX: 'auto', direction: 'ltr' }} role="img" aria-label={rowLabels.join(', ')}>
      <table style={{ borderCollapse: 'separate', borderSpacing: 3, width: '100%', fontSize: 'var(--fh-fs-11)', textAlign: 'center' }}>
        <thead><tr><th />{colLabels.map(c => <th key={c} style={{ fontWeight: 600, opacity: .7 }}>{c}</th>)}</tr></thead>
        <tbody>{grid.map((row, i) => (
          <tr key={i}><th style={{ fontWeight: 600, opacity: .7, textAlign: 'end', paddingInlineEnd: 6, whiteSpace: 'nowrap' }}>{rowLabels[i]}</th>
            {row.map((n, j) => <td key={j} title={`${rowLabels[i]} ${colLabels[j]}: ${n}`} style={{ height: 26, borderRadius: 'var(--fh-r-btn)', background: n ? `color-mix(in srgb, var(--primary) ${Math.round(12 + (n / max) * 78)}%, transparent)` : 'var(--line)', color: n / max > 0.6 ? '#111' : 'inherit' }}>{n || ''}</td>)}</tr>))}</tbody>
      </table>
    </div>
  );
}

// Vertical columns with a label under each one.
export function Columns({ rows, fmtVal }) {
  const W = 360, H = 130, pad = 8, max = Math.max(1, ...rows.map(r => r.value)), bw = (W - pad * 2) / Math.max(1, rows.length);
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} style={{ width: '100%', height: 'auto', direction: 'ltr', display: 'block' }} role="img" aria-label={rows.map(r => r.label).join(', ')}>
      {rows.map((r, i) => { const bh = (r.value / max) * H; return (
        <g key={r.label}><rect x={pad + i * bw + bw * 0.15} y={H - bh} width={bw * 0.7} height={Math.max(r.value ? 2 : 0, bh)} rx="4" fill={CHART_COLORS[i % CHART_COLORS.length]}><title>{r.label}: {fmtVal ? fmtVal(r.value) : r.value}</title></rect>
          <text x={pad + i * bw + bw / 2} y={H + 15} textAnchor="middle" fontSize="11" fill="currentColor" opacity=".7">{r.label}</text></g>); })}
    </svg>
  );
}
