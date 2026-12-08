import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';

// Operating limits for top management (v2.29). Defaults are the old numbers; the floors are fixed in code and the server enforces them.
const FIELDS = [
  { key: 'line_cap', label: 'أقصى كمية للبند في الطلب الواحد', unit: 'وحدة', hint: 'لو المنتج ملوش حد خاص بيه' },
  { key: 'login_max_fails', label: 'محاولات الدخول الغلط قبل القفل', unit: 'محاولة', hint: 'مش أقل من 3' },
  { key: 'login_lock_min', label: 'مدة قفل الحساب', unit: 'دقيقة', hint: 'مش أقل من 5' },
  { key: 'session_hours', label: 'مدة الجلسة', unit: 'ساعة', hint: 'مش أكتر من 12' },
];

export default function OpsPanel() {
  const { showToast } = useApp();
  const [d, setD] = useState(null);
  const [v, setV] = useState({});
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/ops-settings').then(r => { setD(r); setV(Object.fromEntries(FIELDS.map(f => [f.key, String(r[f.key])]))); }).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!d || !d.can_edit) return null;
  const bad = (f) => { const n = Number(v[f.key]); const [lo, hi] = d.ranges[f.key]; return !Number.isInteger(n) || n < lo || n > hi; };
  const dirty = FIELDS.some(f => String(d[f.key]) !== v[f.key]);
  const invalid = FIELDS.some(bad);
  const save = async () => {
    setBusy(true);
    try { const body = {}; for (const f of FIELDS) if (String(d[f.key]) !== v[f.key]) body[f.key] = Number(v[f.key]); await api.put('/ops-settings', body); showToast('اتحفظت حدود التشغيل'); load(); }
    catch (e) { showToast('ما اتحفظش'); }
    setBusy(false);
  };
  return (
    <section className="chg" data-ops dir="rtl">
      <header className="chg-head">
        <div>
          <h3>حدود التشغيل والدخول</h3>
          <p>الإدارة العليا بس. كل تغيير بيتسجل باسمك في سجل المراجعة. الحدود الدنيا ثابتة والسيرفر بيرفض أي رقم تحتها.</p>
        </div>
        <div className="chg-actions">
          {dirty && <span className="chg-dirty">فيه تعديلات لسه ما اتحفظتش</span>}
          <button className="btn btn-ghost" disabled={!dirty || busy} onClick={load}>تراجع</button>
          <button className="btn btn-primary" disabled={!dirty || invalid || busy} onClick={save}>{busy ? 'بيحفظ…' : 'حفظ'}</button>
        </div>
      </header>
      {FIELDS.map(f => (
        <div key={f.key} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--line)' }}>
          <div style={{ flex: '1 1 220px' }}><strong>{f.label}</strong><div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{f.hint} (من {d.ranges[f.key][0]} إلى {d.ranges[f.key][1]}، الافتراضي {d.defaults[f.key]})</div></div>
          <span className="chg-val"><input type="number" inputMode="numeric" step="1" value={v[f.key] ?? ''} aria-label={f.label} onChange={e => setV(o => ({ ...o, [f.key]: e.target.value }))} style={bad(f) ? { borderColor: 'var(--danger, #c0392b)' } : undefined} /> <span>{f.unit}</span></span>
        </div>
      ))}
    </section>
  );
}
