import React, { useEffect, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Badge, useCardify } from '../components.jsx';
import Icon from '../Icon.jsx';
import { cairoDay } from '../cairoDay.js';

const ACTION_TONE = {
  'product.create': 'green', 'product.update': 'amber', 'stock.adjust': 'amber',
  'settings.update': 'gray', 'shift.open': 'green', 'shift.close': 'red',
  'expense.add': 'red', 'expense.delete': 'red', 'supplier.update': 'amber', 'customer.update': 'amber', 'table.update': 'amber', 'table.delete': 'red', 'purchase.receive': 'green', 'backup.download': 'gray',
  'order.void': 'red', 'order.return': 'amber', 'settlement.add': 'green', 'recipe.update': 'amber',
  'user.create': 'green', 'user.update': 'amber', 'user.resetPin': 'red', 'products.import': 'green', 'order.delivery': 'gray', 'kitchen.undo': 'amber', 'kitchen.urgent': 'red'
};

export default function Audit() {
  const { t } = useLang();
  const { showToast } = useApp();
  const cardRef = useCardify();
  const [rows, setRows] = useState([]);
  const [actionFilter, setActionFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [q, setQ] = useState('');
  const [dayPreset, setDayPreset] = useState('');
  const [signals, setSignals] = useState(null);

  const dayRange = (key) => {
    if (!key) return null;
    const d = new Date();
    const fmt = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    if (key === 'today') return [`${fmt(d)} 00:00:00`, `${fmt(d)} 23:59:59`];
    if (key === 'yesterday') { d.setDate(d.getDate() - 1); return [`${fmt(d)} 00:00:00`, `${fmt(d)} 23:59:59`]; }
    if (key === 'week') { const from = new Date(); from.setDate(from.getDate() - 6); return [`${fmt(from)} 00:00:00`, `${fmt(d)} 23:59:59`]; }
    return null;
  };

  const load = async () => {
    const range = dayRange(dayPreset);
    const url = range ? `/audit?from=${encodeURIComponent(range[0])}&to=${encodeURIComponent(range[1])}` : '/audit';
    try { setRows(await api.get(url)); } catch (e) { showToast(e.message, true); }
  };
  useEffect(() => { load(); const iv = setInterval(load, 15000); return () => clearInterval(iv); }, [dayPreset]);
  useEffect(() => { api.get('/fraud-signals').then(d => setSignals(d.signals || [])).catch(() => setSignals([])); }, []);

  const exportCsv = () => {
    const esc = v => { const x0 = String(v ?? ''); const x = /^[=+@\t\r]|^-(?![0-9.]+$)/.test(x0) ? "'" + x0 : x0; return `"${x.replace(/"/g, '""')}"`; };
    const rows2 = [[t('time'), t('user'), t('action'), t('details')].map(esc).join(',')];
    for (const r of filtered) {
      rows2.push([r.created_at, r.user_name || '', t('audit_' + r.action.replace('.', '_')), r.details || ''].map(esc).join(','));
    }
    const blob = new Blob(['\ufeff' + rows2.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fh-audit-${cairoDay()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const actions = [...new Set(rows.map(r => r.action))];
  const users = [...new Set(rows.map(r => r.user_name).filter(Boolean))];
  const needle = q.trim().toLowerCase();
  const filtered = rows.filter(r => (!actionFilter || r.action === actionFilter) && (!userFilter || r.user_name === userFilter)
    && (!needle || String(r.details || '').toLowerCase().includes(needle) || String(r.user_name || '').toLowerCase().includes(needle)));

  return (
    <div className="page">
      <h1 className="page-title">{t('auditLog')}</h1>

      {signals && signals.length > 0 && (
        <div className="report-card" style={{ marginBottom: 16, borderColor: 'var(--danger)' }}>
          <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 6 }}><Icon name="warn" size={17} /> {t('fraudFlags')} <span style={{ fontSize: 'var(--fh-fs-11)', color: 'var(--muted)', fontWeight: 400 }}>({t('fraudFlagsNote')})</span></h3>
          {signals.map((g, i) => (
            <div key={i} style={{ padding: '6px 0', borderBottom: i < signals.length - 1 ? '1px dashed var(--line)' : 'none', fontSize: 'var(--fh-fs-15)' }}>
              {g.kind === 'heavy_user_actions' && t(g.action === 'order.void' ? 'flagVoids' : 'flagDiscounts').replace('{user}', g.user).replace('{n}', g.count)}
              {g.kind === 'refund_after_close' && t('flagRefundAfterClose').replace('{receipt}', g.receipt_no).replace('{amount}', g.amount).replace('{cashier}', g.cashier_name)}
              {g.kind === 'repeat_customer_cancel' && t('flagRepeatCancel').replace('{customer}', g.customer_name).replace('{n}', g.n)}
            </div>
          ))}
        </div>
      )}
      <p className="page-sub">{t('auditSub')}</p>
      <div className="toolbar">
        <select value={actionFilter} onChange={e => setActionFilter(e.target.value)}
          style={{ padding: '10px 14px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)' }}>
          <option value="">{t('allActions')}</option>
          {actions.map(a => <option key={a} value={a}>{t('audit_' + a.replace('.', '_'))}</option>)}
        </select>
        <select value={userFilter} onChange={e => setUserFilter(e.target.value)}
          style={{ padding: '10px 14px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)' }}>
          <option value="">{t('allUsers')}</option>
          {users.map(u => <option key={u} value={u}>{u}</option>)}
        </select>
        <input className="search-input" autoComplete="off" placeholder={t('searchAudit')} value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 240 }} />
        <span style={{ display: 'inline-flex', gap: 4 }}>
          {[['', 'allTime'], ['today', 'today'], ['yesterday', 'yesterday'], ['week', 'last7Days']].map(([k, label]) => (
            <button key={k} className={`btn btn-sm ${dayPreset === k ? 'btn-dark' : 'btn-ghost'}`} onClick={() => setDayPreset(k)}>{t(label)}</button>
          ))}
        </span>
        <button className="btn btn-ghost btn-sm" onClick={exportCsv} disabled={filtered.length === 0}>{t('exportCsv')}</button>
        <span style={{ marginInlineStart: 'auto', fontWeight: 800, color: 'var(--primary)', alignSelf: 'center' }}>{filtered.length} / {rows.length}</span>
      </div>
      <table ref={cardRef} className="data-table cardify">
        <thead>
          <tr><th>{t('action')}</th><th>{t('user')}</th><th>{t('time')}</th><th>{t('details')}</th></tr>
        </thead>
        <tbody>
          {filtered.map(r => (
            <tr key={r.id}>
              <td><Badge tone={ACTION_TONE[r.action] || 'gray'}>{t('audit_' + r.action.replace('.', '_'))}</Badge></td>
              <td>{r.user_name || '—'} {r.role ? <span style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>({t(r.role)})</span> : null}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{r.created_at}</td>
              <td style={{ color: 'var(--muted)' }}>{r.details || '—'}</td>
            </tr>
          ))}
          {filtered.length === 0 && <tr><td colSpan="4" style={{ textAlign: 'center', color: 'var(--muted)' }}>{t('noResults')}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
