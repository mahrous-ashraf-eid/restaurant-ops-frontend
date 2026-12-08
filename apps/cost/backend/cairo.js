'use strict';
// «اليوم» والوقت المحلي بتوقيت القاهرة (بيراعي التوقيت الصيفي) — بدل UTC أو +2 ثابتة.
const dayF = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
const timeF = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const today = () => dayF.format(new Date());
const addDays = (ds, n) => { const p = ds.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10); };
const nowLocal = () => today() + ' ' + timeF.format(new Date());
// ts في القاعدة متخزن UTC (toISOString). حدود «اليوم» لازم تتحسب بتوقيت القاهرة وتتحوّل لـUTC،
// وتجميع الأيام (day) بتوقيت القاهرة، مش substr(ts,1,10) اللي هو يوم UTC (بيغلط بين 00:00 و02:00/03:00 صباحاً).
const startMs = (ds) => { const p = ds.split('-').map(Number), u = Date.UTC(p[0], p[1] - 1, p[2]); for (const h of [2, 3]) { const t = u - h * 3600000; if (dayF.format(new Date(t)) === ds && dayF.format(new Date(t - 1)) !== ds) return t; } return u - 2 * 3600000; };
const lo = (ds) => new Date(startMs(ds)).toISOString();
const hi = (ds) => new Date(startMs(addDays(ds, 1)) - 1).toISOString();
const rng = (from, to) => [lo(from), hi(to)];
// day(col): تعبير SQL لتاريخ القاهرة من عمود ts (UTC)، بيراعي التوقيت الصيفي (فترات محسوبة من Intl).
const partsF = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
const offMin = (ms) => { const p = {}; partsF.formatToParts(new Date(ms)).forEach(x => { p[x.type] = +x.value; }); return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000) / 60000); };
let _dst = null;
const dstIntervals = () => { if (_dst) return _dst; const out = []; let open = null; for (let y = 2020; y <= 2045; y++) { let prev = offMin(Date.UTC(y, 0, 1, 12)); for (let d = 1; d <= 366; d++) { const t = Date.UTC(y, 0, d, 12), o = offMin(t); if (o !== prev) { let tt = t - 86400000; for (let h = 0; h <= 24; h++) { const x = tt + h * 3600000; if (offMin(x) === o) { tt = x; break; } } if (o === 180) open = tt; else if (open !== null) { out.push([new Date(open).toISOString(), new Date(tt).toISOString()]); open = null; } prev = o; } } } _dst = out; return out; };
const day = (col) => { const iv = dstIntervals(); const cond = iv.length ? iv.map(([a, b]) => `(${col}>='${a}' and ${col}<'${b}')`).join(' or ') : '0'; return `date(substr(${col},1,19),case when ${cond} then '+3 hours' else '+2 hours' end)`; };
module.exports = { today, addDays, nowLocal, lo, hi, rng, day };
