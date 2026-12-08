import React, { useEffect, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Modal, ReceiptPaper, ReceiptPrintCopy, OrderStatusBadge, PaymentMethodLabel, PrintPortal, Badge, ManagerPinModal, RowMenu, useCardify } from '../components.jsx';
import { ReturnModal } from './POS.jsx';
import EmptyArt from '../EmptyArt.jsx';
import { managerOk, grantManager, clearManager } from '../managerGate.js';
import { cairoDay } from '../cairoDay.js';

const OT_PATHS = {
  retail: 'M3 9l1-5h16l1 5M4 9v11h16V9M9 20v-6h6v6',
  dine_in: 'M4 3v8a2 2 0 002 2v8M8 3v8M6 3v6M16 3c-2 2-3 5-3 8h3v10',
  takeaway: 'M6 8h12l-1 13H7L6 8zM9 8a3 3 0 016 0',
  delivery: 'M2 6h11v10H2zM13 10h4l4 3v3h-8M6 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z',
};
function OrderTypeIcon({ type }) {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={OT_PATHS[type] || OT_PATHS.retail} /></svg>;
}

export default function Bills() {
  const { t, fmtMoney } = useLang();
  const { settings, showToast, refreshLowStock, setScreen, isManager, user, navIntent, setNavIntent } = useApp();
  const isAdminRole = !!user && ['owner', 'admin', 'general_manager', 'manager'].includes(user.role);
  const timesLabel = (n) => n === 1 ? t('printedOnce') : n === 2 ? t('printedTwice') : `${n} ${t('printedMany')}`;
  const cardRef = useCardify();
  const [pinAction, setPinAction] = useState(null);
  const withManager = (fn) => {
    if (isManager) return fn(null);
    const a = managerOk();
    if (a) { clearManager(); fn(a); }
    else setPinAction(() => fn);
  };
  const [orders, setOrders] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [period, setPeriod] = useState('');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ key: null, dir: 1 });
  const [viewOrder, setViewOrder] = useState(null);
  const [returnOrder, setReturnOrder] = useState(null);
  const [reprintOrder, setReprintOrder] = useState(null);
  const [reprintMark, setReprintMark] = useState(true);
  const [reprintAsk, setReprintAsk] = useState(null);
  const [reprintReason, setReprintReason] = useState('');
  const isBill = (o) => o.status === 'paid' || o.status === 'partially_returned' || o.status === 'returned';
  const confirmReprint = async () => {
    if (!reprintReason.trim()) return showToast(t('reasonRequired'), true);
    try {
      await api.post(`/orders/${reprintAsk.id}/reprint`, { reason: reprintReason.trim() });
      const fresh = await api.get(`/orders/${reprintAsk.id}`);
      if (viewOrder && viewOrder.id === reprintAsk.id) setViewOrder(fresh);
      setReprintAsk(null); setReprintReason('');
      setReprintMark(false); setReprintOrder(fresh);
    } catch (e) { showToast(e.message, true); }
  };

  const load = async () => {
    // v3.74: «كل الحالات» لازم تشمل المعلّق — قبل كده كان بيرجّع المدفوع بس، فالطلب اللي بيمنع
    // قفل اليوم مكانش موجود في الشاشة اللي المفروض تحلّه.
    if (statusFilter) { setOrders(await api.get(`/orders?status=${statusFilter}&limit=100`)); return; }
    const [paid, held] = await Promise.all([api.get('/orders?limit=100'), api.get('/orders?status=held&limit=100')]);
    const byId = new Map();
    [...(paid || []), ...(held || [])].forEach((o) => byId.set(o.id, o));
    setOrders([...byId.values()].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))));
  };
  useEffect(() => { load(); }, [statusFilter]);
  // v3.74: من بانر قفل اليوم — «افتح الفواتير المعلّقة» بيفتح الشاشة مفلترة على المعلّق.
  const appNav = useApp();
  useEffect(() => {
    const ni = appNav && appNav.navIntent;
    if (ni && ni.billsStatus) { setStatusFilter(ni.billsStatus); if (appNav.setNavIntent) appNav.setNavIntent(null); }
  }, [appNav && appNav.navIntent]);

  const openOrder = async (id) => setViewOrder(await api.get(`/orders/${id}`));

  // traceability deep link: another screen (Home) asked to open a specific
  // receipt — the figure and its source record stay connected
  useEffect(() => {
    if (!navIntent?.orderId) return;
    setNavIntent(null);
    openOrder(navIntent.orderId).catch(() => {});
  }, [navIntent]);

  const dayStr = (d) => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const inPeriod = (o) => {
    if (!period) return true;
    const ds = String(o.paid_at || o.created_at || '').slice(0, 10);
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
  let filtered = orders.filter(o =>
    inPeriod(o) &&
    (!typeFilter || o.order_type === typeFilter) &&
    (!methodFilter || (o.methods || '').split(',').includes(methodFilter)) &&
    (!search.trim() || o.receipt_no?.includes(search.trim()) || o.customer_name?.includes(search.trim()))
  );
  const sortVal = (o, k) => k === 'time' ? String(o.created_at) : k === 'customer' ? (o.customer_name || '') : Number(o.total) || 0;
  if (sort.key) {
    filtered = [...filtered].sort((a, b) => {
      const va = sortVal(a, sort.key), vb = sortVal(b, sort.key);
      const c = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
      return c * sort.dir;
    });
  }
  const Th = ({ k, children }) => (
    <th style={{ cursor: 'pointer', userSelect: 'none' }} title={t('sortHint')}
      onClick={() => setSort(s2 => ({ key: k, dir: s2.key === k ? -s2.dir : 1 }))}>
      {children}{sort.key === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </th>
  );
  const filteredTotal = filtered.filter(o => o.status !== 'void').reduce((s, o) => s + (o.total || 0), 0);

  const typeName = { retail: t('takeaway'), dine_in: t('dineIn'), takeaway: t('takeaway'), delivery: t('delivery') };

  const exportCsv = () => {
    const esc = (v) => { const x0 = String(v ?? ''); const x = /^[=+@\t\r]|^-(?![0-9.]+$)/.test(x0) ? "'" + x0 : x0; return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
    const head = 'receipt_no,time,type,status,customer,total,methods';
    const statusName = { held: t('held'), paid: t('paid'), void: t('voided'), returned: t('returnedStatus'), partially_returned: t('partiallyReturned') };
    const lines = filtered.map(o => [o.receipt_no, o.created_at, typeName[o.order_type] || o.order_type, statusName[o.status] || o.status, o.customer_name || '', o.total, o.methods || ''].map(esc).join(','));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + head + '\n' + lines.join('\n') + '\n'], { type: 'text/csv' }));
    a.download = `fh-bills-${cairoDay()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(t('exportCsv'));
  };

  const setDelivery = async (id, status) => {
    try { await api.post(`/orders/${id}/delivery-status`, { status }); load(); } catch (e) { showToast(e.message, true); }
  };

  return (
    <div className="page">
      <h1 className="page-title">{t('bills')}</h1>
      <p className="page-sub">{filtered.length} {t('billsUnit')}</p>
      <div className="toolbar bills-toolbar">
        <input className="search-input" autoComplete="off" placeholder={t('searchBillHint')} value={search} onChange={e => setSearch(e.target.value)} />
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
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">{t('allStatuses')}</option>
          <option value="held">{t('held')}</option>
          <option value="paid">{t('paid')}</option>
          <option value="partially_returned">{t('partiallyReturned')}</option>
          <option value="returned">{t('returnedStatus')}</option>
          <option value="void">{t('voided')}</option>
        </select>
        <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
          <option value="">{t('allTypes')}</option>
          <option value="dine_in">{t('dineIn')}</option>
          <option value="takeaway">{t('takeaway')}</option>
          <option value="delivery">{t('delivery')}</option>
        </select>
        <select value={methodFilter} onChange={e => setMethodFilter(e.target.value)}>
          <option value="">{t('allMethods')}</option>
          <option value="cash">{t('cash')}</option>
          <option value="vodafone_cash">{t('vodafone_cash')}</option>
          <option value="instapay">{t('instapay')}</option>
          <option value="deferred">{t('deferred')}</option>
        </select>
        <button className="btn btn-ghost btn-sm" onClick={exportCsv} disabled={filtered.length === 0}>{t('exportCsv')}</button>
        <span style={{ fontWeight: 800, color: 'var(--primary)', alignSelf: 'center' }}>
          {fmtMoney(filteredTotal)} · {filtered.length} {t('billsUnit')}
        </span>
      </div>
      <table ref={cardRef} className="data-table cardify">
        <thead>
          <tr>
            <th>{t('receiptNo')}</th><Th k="total">{t('total')}</Th><th>{t('status')}</th>
            <Th k="time">{t('time')}</Th><th>{t('orderType')}</th><Th k="customer">{t('customer')}</Th><th></th>
          </tr>
        </thead>
        <tbody>
          {filtered.map(o => (
            <tr key={o.id}>
              <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{o.receipt_no}</td>
              <td style={{ fontWeight: 800 }}>{fmtMoney(o.total)}</td>
              <td><OrderStatusBadge status={o.status} /></td>
              <td style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)' }}>{o.paid_at || o.created_at}</td>
              <td>
                <span className={`otype otype-${o.order_type}`}>
                  <OrderTypeIcon type={o.order_type} />{typeName[o.order_type] || o.order_type}{o.table_name ? ` · ${o.table_name}` : ''}
                </span>
                {o.order_type === 'delivery' && o.delivery_status === 'out' && <Badge tone="amber">{t('outForDelivery')}</Badge>}
                {o.order_type === 'delivery' && o.delivery_status === 'delivered' && <Badge tone="green">{t('delivered')}</Badge>}</td>
              <td>{o.customer_name || '—'}</td>
              <td className="cell-actions">
                <RowMenu items={[
                  { label: t('viewOrder'), onClick: () => openOrder(o.id) },
                  isBill(o) && ((o.print_count || 0) > 0
                    ? { label: t('printed'), disabled: true }
                    : { label: t('print'), onClick: async () => { setReprintMark(true); setReprintOrder(await api.get(`/orders/${o.id}`)); } }),
                  isAdminRole && isBill(o) && { label: t('reprint'), onClick: () => { setReprintAsk(o); setReprintReason(''); } },
                  isAdminRole && (o.status === 'paid' || o.status === 'partially_returned') && { label: t('returnOrder'), onClick: async () => setReturnOrder(await api.get(`/orders/${o.id}`)) },
                  o.order_type === 'delivery' && (o.status === 'paid' || o.status === 'partially_returned') && !o.delivery_status && { label: t('markOut'), onClick: () => setDelivery(o.id, 'out') },
                  o.order_type === 'delivery' && o.delivery_status === 'out' && { label: t('markDelivered'), onClick: () => setDelivery(o.id, 'delivered') },
                ]} />
              </td>
            </tr>
          ))}
          {filtered.length === 0 && <tr><td colSpan="7"><div className="cart-empty"><EmptyArt kind="receipt" caption={t('noResults')} /></div></td></tr>}
        </tbody>
      </table>

      {viewOrder && (
        <Modal title={`${t('receipt')} · ${viewOrder.receipt_no}`} onClose={() => setViewOrder(null)}>
          <ReceiptPaper order={viewOrder} settings={settings} />
          {(viewOrder.print_count || 0) > 0 && (
            <div style={{ marginTop: 10, fontSize: 'var(--fh-fs-13)', color: 'var(--muted)', textAlign: 'center', fontWeight: 700 }}>
              {t('printed')} {timesLabel(viewOrder.print_count)}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
            {(viewOrder.print_count || 0) > 0
              ? <button className="btn btn-dark" style={{ flex: 1 }} disabled>{t('printed')}</button>
              : <button className="btn btn-dark" style={{ flex: 1 }} onClick={async () => { try { await api.post(`/orders/${viewOrder.id}/printed`, {}); } catch (e) { /* ignore */ } window.print(); setViewOrder(await api.get(`/orders/${viewOrder.id}`)); load(); }}>{t('print')}</button>
            }
            {isAdminRole && (viewOrder.print_count || 0) > 0 && (
              <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => { setReprintAsk(viewOrder); setReprintReason(''); }}>{t('reprint')}</button>
            )}
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => {
              sessionStorage.setItem('fh-repeat-cart', JSON.stringify(viewOrder.items.filter(it => it.product_id).map(it => ({ product_id: it.product_id, name: it.name, unit: it.unit, unit_price: it.unit_price, qty: it.qty }))));
              setViewOrder(null);
              setScreen('pos');
            }}>{t('repeatBill')}</button>
            <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setViewOrder(null)}>{t('close')}</button>
          </div>
        </Modal>
      )}

      {viewOrder && !reprintOrder && !reprintAsk && <ReceiptPrintCopy order={viewOrder} settings={settings} />}

      {reprintOrder && <ReprintTicket order={reprintOrder} settings={settings} onDone={async () => {
        const o = reprintOrder; const mark = reprintMark; setReprintOrder(null);
        if (mark) { try { await api.post(`/orders/${o.id}/printed`, {}); } catch (e) { /* ignore */ } }
        load();
      }} />}

      {reprintAsk && (
        <Modal title={`${t('reprint')} · ${reprintAsk.receipt_no}`} onClose={() => setReprintAsk(null)}>
          <label style={{ display: 'block', fontWeight: 700, marginBottom: 6 }}>{t('reprintReason')}</label>
          <input className="search-input" autoComplete="off" style={{ width: '100%', marginBottom: 14 }} value={reprintReason} onChange={e => setReprintReason(e.target.value)} />
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={confirmReprint}>{t('reprint')}</button>
            <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setReprintAsk(null)}>{t('cancel')}</button>
          </div>
        </Modal>
      )}

      {returnOrder && (
        <ReturnModal initialOrder={returnOrder} withManager={withManager}
          onClose={() => setReturnOrder(null)}
          onDone={() => { setReturnOrder(null); load(); refreshLowStock(); }} />
      )}

      {pinAction && (
        <ManagerPinModal
          onClose={() => setPinAction(null)}
          onApproved={(a) => { const f = pinAction; setPinAction(null); f(a); }} />
      )}
    </div>
  );
}

function ReprintTicket({ order, settings, onDone }) {
  useEffect(() => {
    const id = setTimeout(() => window.print(), 150);
    const after = () => onDone();
    window.addEventListener('afterprint', after);
    return () => { clearTimeout(id); window.removeEventListener('afterprint', after); };
  }, []);
  return <PrintPortal><ReceiptPaper order={order} settings={settings} /></PrintPortal>;
}
