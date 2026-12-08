import React, { useEffect, useState } from 'react';
import { useLang, demoOn } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { PaymentMethodLabel, useCardify } from '../components.jsx';
import Icon from '../Icon.jsx';

export default function Vault() {
  const { t, fmtMoney } = useLang();
  const { showToast, refreshShift } = useApp();
  const [data, setData] = useState({ entries: [], totals: [] });
  const [form, setForm] = useState({ kind: 'collect', method: 'cash', amount: '', note: '' });
  const [busy, setBusy] = useState(false);
  const cardRef = useCardify();
  const [period, setPeriod] = useState('');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const dayStr = (d) => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const inPeriod = (e) => {
    if (!period) return true;
    const ds = String(e.created_at || '').slice(0, 10);
    if (!ds) return false;
    const now = new Date();
    const today = dayStr(now);
    const yest = dayStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    if (period === 'today') return ds === today;
    if (period === 'yesterday') return ds === yest;
    if (period === '7d') return ds >= dayStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)) && ds <= today;
    if (period === 'month') return ds.slice(0, 7) === today.slice(0, 7);
    if (period === '30d') return ds >= dayStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)) && ds <= today;
    if (period === 'custom') return (!customFrom || ds >= customFrom) && (!customTo || ds <= customTo);
    return true;
  };
  const visibleEntries = data.entries.filter(inPeriod);
  // v3.45: تحصيلات المبيعات (من جدول payments) — مش الخزنة اليدوية بس
  const visibleSales = (data.sales || []).filter(inPeriod);
  const scoped = !!data.scoped; // v3.47: الكاشير بيشوف ورديته بس — من غير حركات يدوية

  const load = async () => { try { setData(await api.get('/vault')); } catch (e) { showToast(e.message, true); } };
  useEffect(() => { load(); }, []);

  const vaultNet = (m) => data.totals.find(x => x.method === m)?.net || 0;
  const salesNet = (m) => (data.salesTotals || []).find(x => x.method === m)?.net || 0;
  const totalFor = (m) => vaultNet(m) + salesNet(m);

  const save = async () => {
    const amt = Number(form.amount);
    if (!(amt > 0)) return showToast(t('positiveAmount') || 'المبلغ لازم يكون أكبر من صفر', true);
    setBusy(true);
    try {
      await api.post('/vault', { kind: form.kind, method: form.method, amount: amt, note: form.note.trim() || undefined });
      setForm({ ...form, amount: '', note: '' });
      await load();
      showToast(t('saved') || 'اتسجلت');
    } catch (e) { showToast(e.message, true); }
    setBusy(false);
  };

  return (
    <div className="page">
      <h1 className="page-title">{t('vault')}</h1>
      {demoOn() && <p className="page-sub">{t('demoBanner')}</p>}

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        {['cash', 'vodafone_cash', 'instapay'].map(m => (
          <div className="stat-card" key={m}>
            <div className="s-label"><PaymentMethodLabel method={m} /></div>
            <div className="s-value money" style={{ color: totalFor(m) >= 0 ? 'var(--primary)' : 'var(--danger)' }}>{fmtMoney(totalFor(m))}</div>
          </div>
        ))}
      </div>

      {data.drawer && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="modal-head"><h3>{t('drawerExpected')}</h3><span style={{ marginInlineStart: 'auto', color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{t('shift')} #{data.drawer.shift_id}</span></div>
          <div className="modal-body">
            <div className="s-value money" style={{ fontSize: 'var(--fh-fs-20)', fontWeight: 800 }}>{fmtMoney(data.drawer.expected)}</div>
            <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '6px 0 0' }}>{t('drawerFormula')}</p>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 10, fontSize: 'var(--fh-fs-13)' }}>
              <span>{t('openingCash')}: {fmtMoney(data.drawer.opening)}</span>
              <span>{t('salesCash')}: {fmtMoney(data.drawer.cash_sales)}</span>
              <span>{t('expenses')}: −{fmtMoney(data.drawer.expenses)}</span>
              <span>{t('withRiders')}: −{fmtMoney(data.drawer.rider_held)}</span>
            </div>
          </div>
        </div>
      )}

      <div className="toolbar bills-toolbar">
        <select value={period} onChange={e => setPeriod(e.target.value)}>
          <option value="">{t('allTime')}</option>
          <option value="today">{t('today')}</option>
          <option value="yesterday">{t('yesterday')}</option>
          <option value="7d">{t('last7')}</option>
          <option value="month">{t('thisMonth')}</option>
          <option value="30d">{t('last30')}</option>
          <option value="custom">{t('periodCustom')}</option>
        </select>
        {period === 'custom' && (
          <div className="bills-custom-range">
            <label>{t('fromDate')} <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} /></label>
            <label>{t('toDate')} <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)} /></label>
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="modal-head"><h3>{t('salesCollections')}</h3><span style={{ marginInlineStart: 'auto', color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{visibleSales.length} {t('salesCollectionsCount')}</span></div>
        <table className="data-table">
          <thead>
            <tr>
              <th>{t('time')}</th><th>{t('receiptNo')}</th><th>{t('type')}</th>
              <th>{t('payment')}</th><th>{t('shift')}</th><th>{t('user')}</th><th>{t('amount')}</th>
            </tr>
          </thead>
          <tbody>
            {visibleSales.map(r => {
              const isRefund = String(r.method).startsWith('refund_');
              return (
                <tr key={'p' + r.id}>
                  <td>{r.created_at}</td>
                  <td style={{ fontWeight: 700 }}>{r.receipt_no || ('#' + r.order_id)}</td>
                  <td><span className={`badge ${isRefund ? 'amber' : 'green'}`}>{isRefund ? t('mvReturn') : t('mvSale')}</span></td>
                  <td><PaymentMethodLabel method={r.method} /></td>
                  <td>{r.shift_id ? '#' + r.shift_id : '—'}</td>
                  <td>{r.user_name || '—'}</td>
                  <td style={{ fontWeight: 800, color: isRefund ? 'var(--danger)' : 'var(--primary)' }}>
                    {isRefund ? '−' : '+'}{fmtMoney(r.amount)}
                  </td>
                </tr>
              );
            })}
            {visibleSales.length === 0 && <tr><td colSpan="7" style={{ textAlign: 'center', color: 'var(--muted)' }}>—</td></tr>}
          </tbody>
        </table>
      </div>

      {!scoped && (<>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="modal-head"><h3>{t('addEntry')}</h3></div>
        <div className="modal-body">
          <div className="pay-methods" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button className={`pay-method${form.kind === 'collect' ? ' active' : ''}`} onClick={() => setForm({ ...form, kind: 'collect' })}>
              <span className="pm-icon"><Icon name="plus" size={20} /></span>{t('collect')}
            </button>
            <button className={`pay-method${form.kind === 'payout' ? ' active' : ''}`} onClick={() => setForm({ ...form, kind: 'payout' })}>
              <span className="pm-icon"><Icon name="minus" size={20} /></span>{t('payout')}
            </button>
          </div>
          <div className="pay-methods">
            {['cash', 'vodafone_cash', 'instapay'].map(m => (
              <button key={m} className={`pay-method${form.method === m ? ' active' : ''}`} onClick={() => setForm({ ...form, method: m })}>
                <PaymentMethodLabel method={m} />
              </button>
            ))}
          </div>
          <div className="field-row">
            <div className="field">
              <label>{t('amount')}</label>
              <input type="number" min="0" step="0.25" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} />
            </div>
            <div className="field">
              <label>{t('notes')}</label>
              <input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} onKeyDown={e => e.key === 'Enter' && save()} />
            </div>
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={save} disabled={busy}>{t('addEntry')}</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 10 }}>
        <div className="modal-head"><h3>{t('manualLedger')}</h3></div>
      </div>
      <table ref={cardRef} className="data-table cardify">
        <thead>
          <tr><th>{t('date')}</th><th>{t('type')}</th><th>{t('amount')}</th><th>{t('payment')}</th><th>{t('notes')}</th><th>{t('user')}</th></tr>
        </thead>
        <tbody>
          {visibleEntries.map(e => (
            <tr key={e.id}>
              <td>{e.created_at}</td>
              <td><span className={`badge ${e.kind === 'collect' ? 'green' : 'amber'}`}>{t(e.kind)}</span></td>
              <td style={{ fontWeight: 800, color: e.kind === 'collect' ? 'var(--primary)' : 'var(--danger)' }}>
                {e.kind === 'collect' ? '+' : '−'}{fmtMoney(e.amount)}
              </td>
              <td><PaymentMethodLabel method={e.method} /></td>
              <td>{e.note || '—'}</td>
              <td>{e.user_name}</td>
            </tr>
          ))}
          {visibleEntries.length === 0 && <tr><td colSpan="6" style={{ textAlign: 'center', color: 'var(--muted)' }}>—</td></tr>}
        </tbody>
      </table>
      </>)}
    </div>
  );
}
