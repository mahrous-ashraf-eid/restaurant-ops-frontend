import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import Icon from '../Icon.jsx';
import { computeCharges } from '../charges.js';

// Tax and service per order type. Top management adds, edits, turns off and deletes rules here; nothing is fixed in code.
const TYPES = [
  { key: 'dine_in', label: 'الصالة', icon: 'utensils', hint: 'الطلبات اللي بتتاكل في المكان' },
  { key: 'delivery', label: 'التوصيل', icon: 'bike', hint: 'رسوم التوصيل بتتحدد بالمنطقة وبتفضل منفصلة' },
  { key: 'takeaway', label: 'التيك أواي', icon: 'shopping-bag', hint: 'الطلبات اللي بتتاخد من المحل' },
];
const KIND = { tax: 'ضريبة', service: 'خدمة' };
const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
let tmpId = -1;

export default function ChargesPanel() {
  const { showToast } = useApp();
  const [rules, setRules] = useState([]);
  const [orig, setOrig] = useState([]);
  const [canEdit, setCanEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState('500');
  const [prevType, setPrevType] = useState('dine_in');
  const [zoneFee, setZoneFee] = useState('30');
  const [errs, setErrs] = useState({});

  const load = () => api.get('/charge-rules').then(d => { setRules(d.rules || []); setOrig(d.rules || []); setCanEdit(!!d.can_edit); setErrs({}); }).catch(() => {});
  useEffect(() => { load(); }, []);

  const dirty = useMemo(() => JSON.stringify(rules) !== JSON.stringify(orig), [rules, orig]);
  const upd = (id, patch) => setRules(rs => rs.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const add = (type, kind) => setRules(rs => [...rs, { id: tmpId--, order_type: type, kind, name_ar: kind === 'tax' ? 'ضريبة' : 'خدمة', mode: 'percent', value: 0, enabled: 1, sort: rs.filter(r => r.order_type === type).length + 1, isNew: true }]);
  const del = (id) => setRules(rs => rs.filter(r => r.id !== id));

  const validate = () => {
    const e = {};
    for (const r of rules) {
      const v = Number(r.value);
      if (!String(r.name_ar || '').trim()) e[r.id] = 'اكتب اسم البند';
      else if (!Number.isFinite(v) || v < 0 || String(r.value) === '') e[r.id] = 'اكتب رقم صحيح';
      else if (r.mode === 'percent' && v > 100) e[r.id] = 'النسبة لازم تكون من 0 لـ 100';
    }
    setErrs(e); return Object.keys(e).length === 0;
  };
  const save = async () => {
    if (!validate()) { showToast('راجع الأرقام المعلّمة بالأحمر'); return; }
    setBusy(true);
    try {
      const keep = new Set(rules.filter(r => !r.isNew).map(r => r.id));
      for (const o of orig) if (!keep.has(o.id)) await api.del('/charge-rules/' + o.id);
      for (const r of rules) {
        const body = { order_type: r.order_type, kind: r.kind, name_ar: String(r.name_ar).trim(), mode: r.mode, value: Number(r.value), enabled: r.enabled ? 1 : 0, sort: r.sort };
        if (r.isNew) await api.post('/charge-rules', body);
        else { const o = orig.find(x => x.id === r.id); if (o && JSON.stringify({ ...o, value: Number(o.value) }) !== JSON.stringify({ ...r, value: Number(r.value) })) await api.put('/charge-rules/' + r.id, body); }
      }
      showToast('اتحفظت إعدادات الضريبة والخدمة');
      await load();
    } catch (e) { showToast(e.message || 'مقدرتش أحفظ'); }
    setBusy(false);
  };

  const food = Math.max(0, Number(sample) || 0);
  const draftActive = rules.filter(r => r.enabled).map(r => ({ ...r, value: Number(r.value) || 0 }));
  const pv = computeCharges(draftActive, prevType, food);
  const fee = prevType === 'delivery' ? Math.max(0, Number(zoneFee) || 0) : 0;
  const prevTotal = food + pv.service + fee;

  return (
    <section className="chg" data-charges dir="rtl">
      <header className="chg-head">
        <div>
          <h3>الضريبة والخدمة</h3>
          <p>{canEdit ? 'الإدارة العليا بتتحكم في كل بند من هنا: تضيف وتعدّل النسبة وتوقّف أو تشيل. التغيير بيسري على الفواتير الجديدة بس.' : 'للعرض بس. التعديل من الإدارة العليا.'}</p>
        </div>
        {canEdit && (
          <div className="chg-actions">
            {dirty && <span className="chg-dirty">فيه تعديلات لسه ما اتحفظتش</span>}
            <button className="btn btn-ghost" disabled={!dirty || busy} onClick={load}>تراجع</button>
            <button className="btn btn-primary" disabled={!dirty || busy} onClick={save}>{busy ? 'بيحفظ…' : 'حفظ'}</button>
          </div>
        )}
      </header>

      <div className="chg-grid">
        {TYPES.map(ty => {
          const rs = rules.filter(r => r.order_type === ty.key).sort((a, b) => a.sort - b.sort || a.id - b.id);
          const taxPct = rs.filter(r => r.kind === 'tax' && r.enabled).reduce((s, r) => s + (Number(r.value) || 0), 0);
          const svc = rs.filter(r => r.kind === 'service' && r.enabled);
          return (
            <article className="chg-card" key={ty.key}>
              <div className="chg-card-head">
                <span className="chg-ico"><Icon name={ty.icon} size={20} /></span>
                <div className="chg-card-title"><b>{ty.label}</b><small>{ty.hint}</small></div>
                <div className="chg-chips">
                  <span className={'chg-chip ' + (taxPct > 0 ? 'on' : '')}>{taxPct > 0 ? `ضريبة ${fmt(taxPct)}%` : 'من غير ضريبة'}</span>
                  <span className={'chg-chip ' + (svc.length ? 'on' : '')}>{svc.length ? 'خدمة ' + svc.map(r => (r.mode === 'percent' ? fmt(Number(r.value)) + '%' : fmt(Number(r.value)) + ' ج.م')).join(' + ') : 'من غير خدمة'}</span>
                </div>
              </div>
              {rs.length === 0 && <div className="chg-empty">مفيش بنود ضريبة أو خدمة على الطلبات دي.</div>}
              {rs.map(r => (
                <div className={'chg-row ' + (r.enabled ? '' : 'off') + (errs[r.id] ? ' bad' : '')} key={r.id}>
                  <span className={'chg-kind ' + r.kind}>{KIND[r.kind]}</span>
                  <input className="chg-name" value={r.name_ar} disabled={!canEdit} maxLength={40} aria-label="اسم البند" onChange={e => upd(r.id, { name_ar: e.target.value })} />
                  <div className="chg-l2">
                  {r.kind === 'service' ? (
                    <select className="chg-mode" value={r.mode} disabled={!canEdit} aria-label="نوع القيمة" onChange={e => upd(r.id, { mode: e.target.value })}>
                      <option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت</option>
                    </select>
                  ) : <span className="chg-mode fixedtxt">نسبة % (داخل السعر)</span>}
                  <span className="chg-val"><input type="number" inputMode="decimal" min="0" step="0.5" value={r.value} disabled={!canEdit} aria-label="القيمة" onChange={e => upd(r.id, { value: e.target.value })} /><i>{r.mode === 'percent' ? '%' : 'ج.م'}</i></span>
                  <label className="chg-sw" title={r.enabled ? 'شغّال' : 'موقوف'}><input type="checkbox" checked={!!r.enabled} disabled={!canEdit} onChange={e => upd(r.id, { enabled: e.target.checked ? 1 : 0 })} /><span /></label>
                  {canEdit && <button className="chg-del" aria-label="شيل البند" onClick={() => del(r.id)}><Icon name="trash" size={16} /></button>}
                  </div>
                  {errs[r.id] && <div className="chg-err">{errs[r.id]}</div>}
                </div>
              ))}
              {canEdit && rs.length < 10 && (
                <div className="chg-add">
                  <button className="btn btn-ghost btn-sm" onClick={() => add(ty.key, 'tax')}><Icon name="plus" size={14} /> إضافة ضريبة</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => add(ty.key, 'service')}><Icon name="plus" size={14} /> إضافة خدمة</button>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <aside className="chg-prev">
        <div className="chg-prev-head">
          <b>معاينة على فاتورة مثال</b>
          <div className="chg-seg" role="tablist">
            {TYPES.map(ty => <button key={ty.key} role="tab" aria-selected={prevType === ty.key} className={prevType === ty.key ? 'on' : ''} onClick={() => setPrevType(ty.key)}>{ty.label}</button>)}
          </div>
          <label className="chg-sample">مبلغ الأكل <input type="number" min="0" value={sample} onChange={e => setSample(e.target.value)} /> ج.م</label>
          {prevType === 'delivery' && <label className="chg-sample">رسم توصيل المنطقة <input type="number" min="0" value={zoneFee} onChange={e => setZoneFee(e.target.value)} /> ج.م</label>}
        </div>
        <div className="chg-bill">
          <div><span>الأكل (بعد الخصم)</span><span>{fmt(food)}</span></div>
          {pv.lines.filter(l => l.kind === 'service').map((l, i) => <div key={i}><span>{l.name}{l.mode === 'percent' ? ` (${fmt(l.rate)}%)` : ''}</span><span>{fmt(l.amount)}</span></div>)}
          {fee > 0 && <div><span>خدمة التوصيل (رسم المنطقة)</span><span>{fmt(fee)}</span></div>}
          <div className="grand"><span>الإجمالي</span><span>{fmt(prevTotal)} ج.م</span></div>
          {pv.lines.filter(l => l.kind === 'tax').length > 0
            ? pv.lines.filter(l => l.kind === 'tax').map((l, i) => <div className="note" key={i}><span>منها {l.name} ({fmt(l.rate)}%) داخل السعر</span><span>{fmt(l.amount)}</span></div>)
            : <div className="note"><span>من غير ضريبة</span><span>0</span></div>}
        </div>
      </aside>
    </section>
  );
}
