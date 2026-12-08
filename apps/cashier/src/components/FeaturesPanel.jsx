import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';

// Feature registry for top management (v2.30). Off = hidden from the screens and refused by the server; saved data stays.
export default function FeaturesPanel() {
  const { showToast, refreshFeatures } = useApp();
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState('');
  const load = () => api.get('/features').then(setD).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!d || !d.can_edit) return null;
  const toggle = async (f) => {
    setBusy(f.key);
    try { await api.put(`/features/${f.key}`, { enabled: !f.enabled }); showToast(f.enabled ? `اتقفلت: ${f.name_ar}` : `اتفتحت: ${f.name_ar}`); await load(); refreshFeatures && refreshFeatures(); }
    catch (e) { showToast('ما اتغيرتش'); }
    setBusy('');
  };
  return (
    <section className="chg" data-features dir="rtl">
      <header className="chg-head">
        <div>
          <h3>الميزات</h3>
          <p>الإدارة العليا بس. لما الميزة تتقفل بتختفي من الشاشات والسيرفر بيرفضها، والبيانات القديمة بتفضل محفوظة. كل تغيير بيتسجل في سجل المراجعة. الميزات الأساسية ما تتقفلش.</p>
        </div>
      </header>
      <div className="chg-grid">
        {d.features.map(f => (
          <div key={f.key} className="chg-row" data-feature={f.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: '1px solid var(--border, #e5e5e5)' }}>
            <div style={{ minWidth: 0 }}>
              <strong>{f.name_ar}</strong>
              <div style={{ fontSize: 'var(--fh-fs-13)', opacity: .75 }}>{f.desc_ar}</div>
            </div>
            {f.locked
              ? <span style={{ fontSize: 'var(--fh-fs-13)', opacity: .7, whiteSpace: 'nowrap' }}>أساسية</span>
              : <button className={'btn ' + (f.enabled ? 'btn-primary' : 'btn-ghost')} disabled={busy === f.key} onClick={() => toggle(f)} style={{ whiteSpace: 'nowrap' }}>{f.enabled ? 'شغالة' : 'مقفولة'}</button>}
          </div>
        ))}
      </div>
    </section>
  );
}
