import React, { useEffect, useState } from 'react';
import { useLang, demoOn, toLatin } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Modal, PaymentMethodLabel, PrintPortal, useCardify, BranchChips } from '../components.jsx';
import Icon from '../Icon.jsx';
import EmptyArt from '../EmptyArt.jsx';
import { cairoDay } from '../cairoDay.js';

export default function Customers() {
  const { t, fmtMoney } = useLang();
  const { showToast, settings, isManager, user } = useApp();
  const isOwner = !!user && user.role === 'owner';
  const cardRef = useCardify();
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ key: null, dir: 1 });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [statement, setStatement] = useState(null);
  const [settling, setSettling] = useState(null);
  const [printing, setPrinting] = useState(false);
  const [f, setF] = useState({ name: '', phone: '', notes: '', blocked: false, blocked_reason: '', marketing_opt_in: false });
  const [merging, setMerging] = useState(null);
  const [tagFilter, setTagFilter] = useState(null);
  const [newBranches, setNewBranches] = useState([]);
  const [editBranches, setEditBranches] = useState([]);

  const openStatement = async (id) => {
    try { setSettling(null); setStatement(await api.get(`/customers/${id}/statement`)); } catch (e) { showToast(e.message, true); }
  };

  const settle = async () => {
    try {
      await api.post(`/customers/${statement.customer.id}/settle`, { amount: Number(settling.amount), method: settling.method });
      showToast(t('save'));
      setSettling(null);
      openStatement(statement.customer.id);
    } catch (e) { showToast(e.message, true); }
  };

  const load = async (q = search) => {
    setCustomers(await api.get(q.trim() ? `/customers?search=${encodeURIComponent(q)}` : '/customers'));
  };
  useEffect(() => { load(''); }, []);

  const exportCsv = () => {
    const esc = (v) => { const x0 = String(v ?? ''); const x = /^[=+@\t\r]|^-(?![0-9.]+$)/.test(x0) ? "'" + x0 : x0; return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
    const head = 'name,phone,loyalty_points,deferred,notes';
    const lines = customers.map(c => [c.name, c.phone, c.loyalty_points, c.deferred, c.notes].map(esc).join(','));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + head + '\n' + lines.join('\n') + '\n'], { type: 'text/csv' }));
    a.download = `fh-customers-${cairoDay()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(t('exportCsv'));
  };

  const add = async () => {
    try {
      await api.post('/customers', isOwner ? { ...f, branches: newBranches } : f);
      setAdding(false); setF({ name: '', phone: '', notes: '' }); setNewBranches([]);
      load('');
      showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };

  const saveEdit = async () => {
    try {
      await api.put(`/customers/${editing.id}`, f);
      setEditing(null); setF({ name: '', phone: '', notes: '' });
      load('');
      showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };

  const sortVal = (c, k) => k === 'name' ? c.name : Number(c[k]) || 0;
  const filtered = tagFilter === 'inactive'
    ? customers.filter(c => c.order_count > 0 && (!c.last_order_at || new Date(String(c.last_order_at).replace(' ', 'T')) < Date.now() - 30 * 86400000))
    : tagFilter ? customers.filter(c => c.tag === tagFilter) : customers;
  const visible = sort.key
    ? [...filtered].sort((a, b) => {
        const va = sortVal(a, sort.key), vb = sortVal(b, sort.key);
        return (typeof va === 'string' ? va.localeCompare(vb, 'ar') : va - vb) * sort.dir;
      })
    : filtered;
  const Th = ({ k, children }) => (
    <th style={{ cursor: 'pointer', userSelect: 'none' }} title={t('sortHint')}
      onClick={() => setSort(s2 => ({ key: k, dir: s2.key === k ? -s2.dir : 1 }))}>
      {children}{sort.key === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </th>
  );

  return (
    <div className="page">
      <h1 className="page-title">{t('customers')}</h1>
      <p className="page-sub">{t('loyaltyPoints')}</p>
      <div className="toolbar">
        <input className="search-input" autoComplete="off" placeholder={t('searchPlaceholder')} value={search}
          onChange={e => { setSearch(e.target.value); load(e.target.value); }} />
        <button className="btn btn-ghost btn-sm" onClick={exportCsv} disabled={customers.length === 0}>{t('exportCsv')}</button>
        <button className="btn btn-dark btn-sm" onClick={() => setAdding(true)}>+ {t('addCustomer')}</button>
        {[null, 'new', 'repeat', 'vip', 'blocked', 'inactive'].map(f => (
          <button key={String(f)} className={`cat-chip${tagFilter === f ? ' active' : ''}`} onClick={() => setTagFilter(f)}>{f === null ? t('all') : f === 'inactive' ? t('inactive30') : t('tag_' + f)}</button>
        ))}
        {isManager && <button className="btn btn-ghost btn-sm" onClick={async () => {
          try {
            const u = JSON.parse(sessionStorage.getItem('fh-user') || '{}');
            const res = await fetch('/api/customers/winback.csv', { headers: { Authorization: 'Bearer ' + (u.token || '') } });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const a = document.createElement('a');
            a.href = URL.createObjectURL(await res.blob());
            a.download = 'fh-winback.csv';
            a.click();
            URL.revokeObjectURL(a.href);
          } catch (e) { showToast(e.message, true); }
        }}>{t('winbackExport')}</button>}
      </div>
      <table ref={cardRef} className="data-table cardify">
        <thead>
          <tr><Th k="name">{t('name')}</Th><th>{t('phone')}</th><Th k="total_spent">{t('totalSpent')}</Th><Th k="order_count">{t('ordersShort')}</Th><Th k="loyalty_points">{t('loyaltyPoints')}</Th><Th k="deferred">{t('deferredBalance')}</Th><th>{t('notes')}</th><th></th></tr>
        </thead>
        <tbody>
          {visible.map(c => (
            <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => openStatement(c.id)}>
              <td><strong>{c.name}</strong> {c.tag && <span className={`cust-tag tag-${c.tag}`}>{t('tag_' + c.tag)}</span>} {!!c.blocked && <span className="cc-blocked"><Icon name="warn" size={12} /> {c.blocked_reason || t('blockedLabel')}</span>}</td>
              <td style={{ fontFamily: 'monospace' }}>{c.phone || '—'}</td>
              <td>{fmtMoney(c.total_spent || 0)}</td>
              <td>{c.order_count || 0}</td>
              <td>{c.loyalty_points > 0 ? `★ ${c.loyalty_points}` : '—'}</td>
              <td>{c.deferred > 0 ? <strong style={{ color: 'var(--danger)' }}>{fmtMoney(c.deferred)}</strong> : '—'}</td>
              <td style={{ color: 'var(--muted)' }}>{toLatin(c.notes) || '—'}</td>
              <td className="cell-actions"><button className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); setF({ name: c.name, phone: c.phone || '', notes: c.notes || '', blocked: !!c.blocked, blocked_reason: c.blocked_reason || '', marketing_opt_in: !!c.marketing_opt_in }); setEditBranches(Array.isArray(c.branches) ? c.branches : []); setEditing(c); }}>{t('edit')}</button></td>
            </tr>
          ))}
        </tbody>
      </table>

      {statement && (
        <Modal title={statement.customer.name} onClose={() => setStatement(null)} wide>
          <div className="stats-grid" style={{ marginBottom: 14 }}>
            <div className="stat-card"><div className="s-label">{t('ordersCount')}</div><div className="s-value">{statement.orders_count}</div></div>
            <div className="stat-card"><div className="s-label">{t('totalSpent')}</div><div className="s-value money">{fmtMoney(statement.spent)}</div></div>
            <div className="stat-card"><div className="s-label">{t('loyaltyPoints')}</div><div className="s-value">★ {statement.customer.loyalty_points}</div></div>
            {statement.deferred > 0 && <div className="stat-card"><div className="s-label">{t('deferredBalance')}</div><div className="s-value" style={{ color: 'var(--danger)' }}>{fmtMoney(statement.deferred)}</div></div>}
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
            {statement.deferred > 0 && !settling && (
              <button className="btn btn-dark btn-sm" onClick={() => setSettling({ amount: statement.deferred, method: 'cash' })}>{t('settleDeferred')}</button>
            )}
            <button className="btn btn-ghost btn-sm" onClick={() => setPrinting(true)}>{t('printStatement')}</button>
          </div>
          {settling && (
            <div className="report-card" style={{ marginBottom: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <input type="number" min="0" step="0.25" value={settling.amount} onChange={e => setSettling({ ...settling, amount: e.target.value })}
                style={{ width: 110, padding: '9px 10px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)' }} />
              <select value={settling.method} onChange={e => setSettling({ ...settling, method: e.target.value })}
                style={{ padding: '9px 10px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)', font: 'inherit' }}>
                <option value="cash">{t('cash')}</option>
                <option value="vodafone_cash">{t('vodafone_cash')}</option>
                <option value="instapay">{t('instapay')}</option>
              </select>
              <button className="btn btn-primary btn-sm" onClick={settle}>{t('confirm')}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setSettling(null)}>{t('close')}</button>
            </div>
          )}
          {statement.settlements?.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              {statement.settlements.map(x => (
                <div className="t-row" key={x.id} style={{ padding: '4px 0', color: 'var(--primary)' }}>
                  <span>{t('settledPayment')} · <PaymentMethodLabel method={x.method} /> · <span style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{x.created_at}</span></span>
                  <span>-{fmtMoney(x.amount)}</span>
                </div>
              ))}
            </div>
          )}
          {statement.orders.length === 0 && <div className="cart-empty"><EmptyArt kind="receipt" caption={t('noResults')} /></div>}
          {statement.orders.map(o => (
            <div className="t-row" key={o.id} style={{ padding: '6px 0', borderBottom: '1px dashed var(--line)' }}>
              <span><strong style={{ fontFamily: 'monospace' }}>{o.receipt_no}</strong> · <span style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{o.paid_at}</span></span>
              <span style={{ fontWeight: 800 }}>{fmtMoney(o.total)}</span>
            </div>
          ))}
        </Modal>
      )}

      {adding && (
        <Modal title={t('addCustomer')} onClose={() => setAdding(false)}>
          <div className="field"><label>{t('name')}</label><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} autoFocus /></div>
          <div className="field"><label>{t('phone')}</label><input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></div>
          <div className="field"><label>{t('notes')}</label><input value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></div>
          {isOwner && <BranchChips value={newBranches} onChange={setNewBranches} />}
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={add}>{t('add')}</button>
        </Modal>
      )}

      {editing && (
        <Modal title={t('editCustomer')} onClose={() => setEditing(null)}>
          <div className="field"><label>{t('name')}</label><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} autoFocus /></div>
          <div className="field"><label>{t('phone')}</label><input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></div>
          <div className="field"><label>{t('notes')}</label><input value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></div>
          <label className="dlv-save" style={{ marginBottom: 8 }}><input type="checkbox" checked={!!f.blocked} onChange={e => setF({ ...f, blocked: e.target.checked })} /> {t('blockedLabel')}</label>
          {!!f.blocked && <div className="field"><label>{t('blockedReason')}</label><input value={f.blocked_reason || ''} onChange={e => setF({ ...f, blocked_reason: e.target.value })} /></div>}
          <label className="dlv-save" style={{ marginBottom: 8 }}><input type="checkbox" checked={!!f.marketing_opt_in} onChange={e => setF({ ...f, marketing_opt_in: e.target.checked })} /> {t('marketingOptIn')}</label>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={saveEdit}>{t('save')}</button>
          {isOwner && (
            <div style={{ marginTop: 14, borderTop: '1px dashed var(--line)', paddingTop: 10 }}>
              <BranchChips value={editBranches} onChange={setEditBranches} hint={false} />
              <p className="hint" style={{ marginBottom: 8 }}>{t('shareBranchesHint')}</p>
              <button className="btn btn-dark btn-sm" onClick={async () => {
                try {
                  await api.post('/customers/share', { id: editing.id, branches: editBranches.length ? editBranches : '*' });
                  showToast(t('save'));
                  load('');
                } catch (e) { showToast(e.message, true); }
              }}>{t('recordBranches')}</button>
            </div>
          )}
          {isManager && (
            <div style={{ marginTop: 14, borderTop: '1px dashed var(--line)', paddingTop: 10 }}>
              <div className="field"><label>{t('mergeCustomers')}</label>
                <select value={merging || ''} onChange={e => setMerging(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">{t('mergeInto')}</option>
                  {customers.filter(c => c.id !== editing.id).map(c => <option key={c.id} value={c.id}>{c.name} · {c.phone || '—'}</option>)}
                </select>
              </div>
              <button className="btn btn-danger btn-sm" disabled={!merging} onClick={async () => {
                try {
                  await api.post('/customers/merge', { from_id: editing.id, to_id: merging });
                  showToast(t('save'));
                  setEditing(null); setMerging(null); load('');
                } catch (e) { showToast(e.message, true); }
              }}>{t('mergeCustomers')}</button>
            </div>
          )}
        </Modal>
      )}

      {printing && statement && (
        <StatementPrint statement={statement} settings={settings} onDone={() => setPrinting(false)} />
      )}
    </div>
  );
}

function StatementPrint({ statement, settings, onDone }) {
  const { t, lang, fmtMoney } = useLang();
  useEffect(() => {
    const id = setTimeout(() => window.print(), 150);
    const after = () => onDone();
    window.addEventListener('afterprint', after);
    return () => { clearTimeout(id); window.removeEventListener('afterprint', after); };
  }, []);
  const storeName = lang === 'ar' ? settings?.store_name_ar : (settings?.store_name_en || settings?.store_name_ar);
  const c = statement.customer;
  const now = new Date().toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
  return (
    <PrintPortal>
      <div className="stmt-print" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="sp-head">
          <div className="sp-store">{storeName}</div>
          <div className="sp-title">{t('customerStatement')}</div>
          <div className="sp-meta">
            {c.name}{c.phone ? ` · ${c.phone}` : ''} · {t('printedAt')}: {now}
          </div>
        </div>
        <table className="sp-table">
          <thead>
            <tr><th>{t('receipt')}</th><th>{t('date')}</th><th>{t('total')}</th></tr>
          </thead>
          <tbody>
            {statement.orders.map(o => (
              <tr key={o.id}><td className="sp-mono">{o.receipt_no}</td><td>{o.paid_at}</td><td className="sp-num">{fmtMoney(o.total)}</td></tr>
            ))}
            {statement.settlements.map(x => (
              <tr key={`s${x.id}`} className="sp-settle"><td>{t('settledPayment')} · {t(x.method)}</td><td>{x.created_at}</td><td className="sp-num">-{fmtMoney(x.amount)}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="sp-totals">
          <div className="sp-trow"><span>{t('ordersCount')}</span><span>{statement.orders_count}</span></div>
          <div className="sp-trow"><span>{t('totalSpent')}</span><span>{fmtMoney(statement.spent)}</span></div>
          {statement.deferred > 0 && <div className="sp-trow sp-due"><span>{t('deferredBalance')}</span><span>{fmtMoney(statement.deferred)}</span></div>}
          <div className="sp-trow"><span>{t('loyaltyPoints')}</span><span>★ {c.loyalty_points}</span></div>
        </div>
        {demoOn() && <div className="sp-demo">{t('demoBanner')}</div>}
      </div>
    </PrintPortal>
  );
}
