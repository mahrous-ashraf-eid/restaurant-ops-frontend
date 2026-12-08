import React, { useEffect, useRef, useState } from 'react';
import EmptyArt from '../EmptyArt.jsx';
import { useLang, demoOn } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { PrintPortal, Badge, floorName, methodLabel, useCardify } from '../components.jsx';
import Recipes from './Recipes.jsx';

export default function Kitchen() {
  const { t, lang, fmtMoney } = useLang();
  const { showToast } = useApp();
  const [orders, setOrders] = useState([]);
  const [stats, setStats] = useState(null);
  const prepCardRef = useCardify();
  const doneCardRef = useCardify();
  const [printOrder, setPrintOrder] = useState(null);
  const [doneToday, setDoneToday] = useState([]);
  const [showPrep, setShowPrep] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem('fh-kitchen-sound') !== 'off');
  const [voided, setVoided] = useState([]);
  const [printVoid, setPrintVoid] = useState(null);
  const knownIds = useRef(null);
  const knownVoidIds = useRef(null);
  const [dismissed, setDismissed] = useState(() => new Set(JSON.parse(localStorage.getItem('fh-kitchen-dismissed') || '[]')));
  // v2.49: تاب «الوصفات» جوه المطبخ
  // deep link: ?recipes=1 يفتح تاب الوصفات، و?recipes=<id> يفتح وصفة الصنف ده على طول
  const urlRecipe = (() => { try { const v = new URLSearchParams(location.search).get('recipes'); return v ? (Number(v) || 1) : null; } catch { return null; } })();
  const [view, setView] = useState(urlRecipe ? 'recipes' : 'orders');
  const [recipeFocus, setRecipeFocus] = useState(urlRecipe && urlRecipe > 1 ? urlRecipe : null);
  const audioCtx = useRef(null);

  const beep = () => {
    try {
      if (!audioCtx.current) return;
      const ctx = audioCtx.current;
      const now = ctx.currentTime;
      [880, 1320].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.value = f;
        g.gain.setValueAtTime(0.001, now + i * 0.18);
        g.gain.exponentialRampToValueAtTime(0.25, now + i * 0.18 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.18 + 0.16);
        osc.connect(g).connect(ctx.destination);
        osc.start(now + i * 0.18);
        osc.stop(now + i * 0.18 + 0.18);
      });
    } catch (e) { /* audio unavailable */ }
  };

  const voidBeep = () => {
    try {
      if (!audioCtx.current) return;
      const ctx = audioCtx.current;
      const now = ctx.currentTime;
      [440, 330].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.value = f;
        g.gain.setValueAtTime(0.001, now + i * 0.22);
        g.gain.exponentialRampToValueAtTime(0.25, now + i * 0.22 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.22 + 0.2);
        osc.connect(g).connect(ctx.destination);
        osc.start(now + i * 0.22);
        osc.stop(now + i * 0.22 + 0.22);
      });
    } catch (e) { /* audio unavailable */ }
  };

  // browsers need a user gesture before audio: init the context on first tap
  useEffect(() => {
    const init = () => {
      if (!audioCtx.current) {
        try { audioCtx.current = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* unsupported */ }
      }
      audioCtx.current?.resume?.();
    };
    window.addEventListener('pointerdown', init);
    return () => window.removeEventListener('pointerdown', init);
  }, []);

  const load = async () => {
    const rows = await api.get('/kitchen');
    if (knownIds.current !== null) {
      const fresh = rows.filter(o => !knownIds.current.has(o.id));
      if (fresh.length && soundOn && localStorage.getItem('fh-kitchen-sound') !== 'off') beep();
    }
    knownIds.current = new Set(rows.map(o => o.id));
    setOrders(rows);
    const vd = await api.get('/kitchen/voided').catch(() => []);
    const seen = new Set(JSON.parse(localStorage.getItem('fh-kitchen-dismissed') || '[]'));
    if (knownVoidIds.current !== null) {
      const freshVoid = vd.filter(o => !knownVoidIds.current.has(o.id) && !seen.has(o.id));
      if (freshVoid.length && soundOn && localStorage.getItem('fh-kitchen-sound') !== 'off') voidBeep();
    }
    knownVoidIds.current = new Set(vd.map(o => o.id));
    setVoided(vd);
    api.get('/kitchen/stats').then(setStats).catch(() => {});
    api.get('/kitchen/done-today').then(setDoneToday).catch(() => {});
  };

  const undoDone = async (id) => {
    try {
      await api.post(`/orders/${id}/kitchen-undo`);
      await load();
      showToast(t('kitchenUndone'));
    } catch (e) { showToast(e.message, true); }
  };
  useEffect(() => {
    load();
    const iv = setInterval(load, 8000);
    return () => clearInterval(iv);
  }, [soundOn]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    localStorage.setItem('fh-kitchen-sound', next ? 'on' : 'off');
    if (next) {
      if (!audioCtx.current) { try { audioCtx.current = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
      beep();
    }
  };

  const markDone = async (id) => {
    try {
      await api.post(`/orders/${id}/kitchen-done`);
      await load();
      showToast(t('done'));
    } catch (e) { showToast(e.message, true); }
  };

  const toggleItem = async (orderId, itemId) => {
    try {
      const updated = await api.post(`/orders/${orderId}/items/${itemId}/kitchen-toggle`);
      setOrders(prev => prev.map(o => o.id === orderId
        ? { ...o, items: o.items.map(it => it.id === itemId ? updated : it) }
        : o));
    } catch (e) { showToast(e.message, true); }
  };

  const dismissVoid = (id) => {
    const next = new Set(dismissed);
    next.add(id);
    setDismissed(next);
    localStorage.setItem('fh-kitchen-dismissed', JSON.stringify([...next]));
  };

  const elapsed = (created) => {
    const mins = Math.max(0, Math.round((Date.now() - new Date(created.replace(' ', 'T'))) / 60000));
    return `${mins}′`;
  };

  const elapsedMins = (created) => Math.max(0, Math.round((Date.now() - new Date(created.replace(' ', 'T'))) / 60000));
  const kStatus = (o) => {
    const stage = o.items.length && o.items.every(i => i.kitchen_done) ? ['st-ready', 'statusReady', 'green']
      : elapsedMins(o.created_at) > 30 ? ['st-late', 'statusLate', 'red']
      : o.items.some(i => i.kitchen_done) ? ['st-prep', 'statusInPrep', 'amber']
      : ['st-new', 'statusNew', 'blue'];
    if (o.urgent) return ['st-urgent', stage[1], stage[2]];
    return stage;
  };

  const stageOf = (o) => (o.items.length && o.items.every(i => i.kitchen_done)) ? 'ready'
    : elapsedMins(o.created_at) > 30 ? 'late'
    : o.items.some(i => i.kitchen_done) ? 'prep' : 'new';
  const KCOLS = [
    { key: 'new', label: t('statusNew') },
    { key: 'prep', label: t('statusInPrep') },
    { key: 'late', label: t('statusLate') },
    { key: 'ready', label: t('statusReady') },
  ];
  const viewTabs = (
    <div className="toolbar" style={{ marginBottom: 12 }}>
      <button className={`cat-chip${view === 'orders' ? ' active' : ''}`} onClick={() => setView('orders')}>{t('ordersTab')}</button>
      <button className={`cat-chip${view === 'recipes' ? ' active' : ''}`} onClick={() => setView('recipes')}>{t('recipesTab')}</button>
    </div>
  );

  if (view === 'recipes') {
    return (
      <div className="page">
        <h1 className="page-title">{t('kitchen')}</h1>
        {viewTabs}
        <Recipes focusId={recipeFocus} onFocusHandled={() => setRecipeFocus(null)} />
      </div>
    );
  }

  return (
    <div className="page">
      <h1 className="page-title">{t('kitchen')}
        <button className={`btn btn-sm ${soundOn ? 'btn-dark' : 'btn-ghost'}`} style={{ marginInlineStart: 10, verticalAlign: 'middle' }} onClick={toggleSound}>
          {soundOn ? t('soundOn') : t('soundOff')}
        </button>
      </h1>
      <p className="page-sub">
        {t('pending')} · {orders.length}
        {stats?.done_today > 0 && ` · ${t('avgPrepToday')}: ${stats.avg_prep_mins}′ (${stats.done_today})`}
        {stats?.per_item?.length > 0 && (
          <button className="btn btn-ghost btn-sm" style={{ marginInlineStart: 8 }} onClick={() => setShowPrep(v => !v)}>{t('prepByItem')}</button>
        )}
      </p>
      <div className="k-legend">
        {[['var(--info-ink)', t('statusNew')], ['var(--warn-ink)', t('statusInPrep')], ['var(--ok-ink)', t('statusReady')], ['var(--danger)', t('statusLate')], ['var(--urg-ink)', t('urgent')]].map(([c, label]) => (
          <span key={label}><span className="k-dot" style={{ background: c }} />{label}</span>
        ))}
      </div>
      {viewTabs}
      {showPrep && stats?.per_item?.length > 0 && (
        <table ref={prepCardRef} className="data-table cardify" style={{ maxWidth: 640, marginBottom: 14 }}>
          <thead><tr><th>{t('itemName')}</th><th>{t('ordersShort')}</th><th>{t('avgPrepShort')}</th><th>{t('maxPrepShort')}</th></tr></thead>
          <tbody>
            {stats.per_item.map(r => (
              <tr key={r.name}><td style={{ fontWeight: 700 }}>{r.name}</td><td>{r.n}</td><td>{r.avg_min} {t('minShort')}</td><td>{r.max_min} {t('minShort')}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {voided.filter(o => !dismissed.has(o.id)).map(o => (
        <div key={o.id} className="kitchen-card" style={{ border: '2px solid var(--danger)', background: '#fdf1f0', marginBottom: 10 }}>
          <div className="k-head">
            <span className="k-ref"><Badge tone="red">{t('voidedCard')}</Badge> {o.daily_seq ? <span className="k-seq">{o.daily_seq}</span> : o.receipt_no} <span className="ticket-badge">{o.table_name || t(o.order_type === 'dine_in' ? 'dineIn' : o.order_type)}</span></span>
            <span className="k-time">{t('voidedAgo')} {elapsed(o.voided_at || o.created_at)} · {o.receipt_no}</span>
          </div>
          <div className="k-items" style={{ opacity: .6, textDecoration: 'line-through' }}>
            {o.items.map(it => (
              <div className="k-item" key={it.id}><span>{it.name}</span><span className="k-qty">×{it.qty}</span></div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn btn-dark btn-sm" onClick={() => dismissVoid(o.id)}>{t('voidedAck')}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setPrintVoid(o)}>{t('voidedPrintPreview')}</button>
          </div>
        </div>
      ))}
      {orders.length === 0 && <div className="cart-empty"><EmptyArt kind="fried" caption={t('noKitchenOrders')} /></div>}
      <div className="kitchen-board">
        {KCOLS.map(col => (
        <div className="kt-col" key={col.key}>
          <div className="kt-col-head">{col.label}<span className="kt-count">{orders.filter(o => stageOf(o) === col.key).length}</span></div>
        <div className="kt-col-body">
        {orders.filter(o => stageOf(o) === col.key).map(o => { const ks = kStatus(o); return (
          <div className={`kitchen-card ${ks[0]}`} key={o.id}>
            <div className="k-head">
              <div className="k-row1">
                <span className="k-ref">{o.daily_seq ? <span className="k-seq">{o.daily_seq}</span> : o.receipt_no}</span>
                <span className="k-time">{elapsed(o.created_at)} · {o.items.filter(i => i.kitchen_done).length}/{o.items.length} · <span className="k-rcpt">{o.receipt_no}</span></span>
              </div>
              <div className="k-badges">
                <span className="ticket-badge">{o.table_name || t(o.order_type === 'dine_in' ? 'dineIn' : o.order_type)}</span>
                {o.urgent ? <Badge tone="purple">{t('urgent')}</Badge> : null}
                <Badge tone={ks[2]}>{t(ks[1])}</Badge>
                {o.order_type === 'delivery' && o.delivery_status === 'out' && <Badge tone="amber">{t('outForDelivery')}</Badge>}
                {o.order_type === 'delivery' && o.delivery_status === 'delivered' && <Badge tone="green">{t('delivered')}</Badge>}
              </div>
            </div>
            {o.captain_name && <div className="k-captain">{t('captain')}: {o.captain_name}{o.table_floor != null ? ` · ${o.floor_name || floorName(o.table_floor, lang)}` : ''}</div>}
            <div className="k-items">
              {o.items.map(it => (
                <div className={`k-item${it.kitchen_done ? ' k-done' : ''}`} key={it.id} onClick={() => toggleItem(o.id, it.id)} title={t('tapItemDone')}>
                  <span>{it.name}{it.cook_method ? ` - ${it.cook_method_label || methodLabel(it.cook_method, t)}` : ''}{it.note ? <span className="k-note"> · {it.note}</span> : null}</span>
                  <span className="k-qty">×{it.qty}</span>
                  <button className="k-recipe" title={t('openRecipe')} onClick={(e) => { e.stopPropagation(); setRecipeFocus(it.product_id); setView('recipes'); }}>{t('recipeShort')}</button>
                </div>
              ))}
              {o.notes && <div className="k-item" style={{ color: 'var(--accent)' }}>{o.notes}</div>}
            </div>
            <div className="k-foot" style={{ display: 'flex', gap: 6 }}>
              <button className={`btn btn-sm ${o.items.every(i => i.kitchen_done) ? 'btn-primary' : 'btn-ghost'}`} style={{ flex: 1 }} onClick={() => markDone(o.id)}>{t('markDone')}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setPrintOrder(o)}>{t('printTicket')}</button>
              <button className={`btn btn-sm ${o.urgent ? 'btn-urgent' : 'btn-ghost'}`} title={t('urgentHint')}
                onClick={async () => { try { await api.post(`/orders/${o.id}/urgent`); load(); } catch (e) { showToast(e.message, true); } }}>
                {t('urgent')}
              </button>
            </div>
          </div>
        ); })}
        </div>
        </div>
        ))}
      </div>
      {doneToday.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setShowDone(!showDone)}>
            {showDone ? '▾' : '▸'} {t('doneToday')} ({doneToday.length})
          </button>
          {showDone && (
            <table ref={doneCardRef} className="data-table cardify" style={{ marginTop: 10 }}>
              <thead><tr><th>{t('receiptNo')}</th><th>{t('orderType')}</th><th>{t('items')}</th><th>{t('prepTime')}</th><th>{t('doneAt')}</th><th></th></tr></thead>
              <tbody>
                {doneToday.map(o => (
                  <tr key={o.id}>
                    <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{o.receipt_no}</td>
                    <td>{o.table_name || t(o.order_type === 'dine_in' ? 'dineIn' : o.order_type)}</td>
                    <td>{o.item_count}</td>
                    <td><Badge tone={o.prep_mins <= 15 ? 'green' : o.prep_mins <= 30 ? 'amber' : 'red'}>{o.prep_mins}′</Badge></td>
                    <td style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{o.kitchen_done_at.slice(11, 16)}</td>
                    <td className="cell-actions"><button className="btn btn-ghost btn-sm" onClick={() => undoDone(o.id)}>{t('kitchenUndo')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {printOrder && (
        <KitchenTicketPrint order={printOrder} onDone={() => setPrintOrder(null)} />
      )}
      {printVoid && (
        <CancelTicketPrint order={printVoid} onDone={() => setPrintVoid(null)} />
      )}
    </div>
  );
}

function KitchenTicketPrint({ order, onDone }) {
  const { t, lang } = useLang();
  useEffect(() => {
    const id = setTimeout(() => window.print(), 150);
    const after = () => onDone();
    window.addEventListener('afterprint', after);
    return () => { clearTimeout(id); window.removeEventListener('afterprint', after); };
  }, []);
  return (
    <PrintPortal>
      <div className="kitchen-ticket" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="kt-head">
          <div style={{ textAlign: 'center' }}>
            <div className="kt-type">{t(order.order_type === 'dine_in' ? 'dineIn' : order.order_type)}</div>
            <span className="kt-seqbox">{order.daily_seq || order.receipt_no}</span>
            {order.urgent ? <div><span className="ticket-badge">{t('urgent')}</span></div> : null}
          </div>
          <table className="kt-info"><tbody>
            <tr><td className="r-ilabel">{t('cashier')}</td><td className="r-ival">{order.cashier_name || '—'}</td></tr>
            <tr><td className="r-ilabel">{t('captain')}</td><td className="r-ival">{order.captain_name || '—'}</td></tr>
            {order.table_floor != null && <tr><td className="r-ilabel">{t('floor')}</td><td className="r-ival">{order.floor_name || floorName(order.table_floor, lang)}</td></tr>}
            {order.table_name && <tr><td className="r-ilabel">{t('table')}</td><td className="r-ival">{order.table_name}</td></tr>}
            <tr><td className="r-ilabel">{t('time')}</td><td className="r-ival" dir="ltr">{order.created_at || ''}</td></tr>
            <tr><td className="r-ilabel">{t('printerName')}</td><td className="r-ival">{t('kitchenTicket')}</td></tr>
          </tbody></table>
        </div>
        <table className="kt-table">
          <thead><tr><th style={{ textAlign: 'start' }}>{t('itemName')}</th><th>{t('qtyCount')}</th><th style={{ textAlign: 'start' }}>{t('notes')}</th></tr></thead>
          <tbody>
            {order.items.map(it => (
              <tr key={it.id}>
                <td className="kt-name">{it.name}{it.cook_method ? ` - ${it.cook_method_label || methodLabel(it.cook_method, t)}` : ''}</td>
                <td className="kt-qtycell">{it.qty}{it.unit ? ` ${it.unit}` : ''}</td>
                <td className="kt-notecell">{it.note || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {order.notes && <div className="kt-notes">{order.notes}</div>}
        <div className="kt-meta" style={{ textAlign: 'center', marginTop: '2mm' }}>{order.receipt_no}</div>
        {demoOn() && <div className="kt-demo">نسخة تجريبية — بيانات وهمية للعرض · DEMO</div>}
      </div>
    </PrintPortal>
  );
}

function CancelTicketPrint({ order, onDone }) {
  const { t, lang } = useLang();
  useEffect(() => {
    const id = setTimeout(() => window.print(), 150);
    const after = () => onDone();
    window.addEventListener('afterprint', after);
    return () => { clearTimeout(id); window.removeEventListener('afterprint', after); };
  }, []);
  return (
    <PrintPortal>
      <div className="kitchen-ticket" dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ border: '3px solid #b91c1c' }}>
        <div className="kt-head">
          <div style={{ marginBottom: 4 }}><span className="ticket-badge red lg">{t('voidedBadge')}</span></div>
          <div style={{ textAlign: 'center' }}>
            <span className="kt-seqbox">{order.daily_seq || order.receipt_no}</span>
            <div style={{ margin: '2mm 0', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <span className="ticket-badge">{t(order.order_type === 'dine_in' ? 'dineIn' : order.order_type)}</span>
              {order.table_name && <span style={{ fontWeight: 800, fontSize: 'var(--fh-fs-20)' }}>{order.table_name}</span>}
            </div>
          </div>
          <div className="kt-meta">{order.receipt_no} · {order.voided_at || order.created_at}</div>
        </div>
        <table className="kt-table">
          <thead><tr><th style={{ textAlign: 'start' }}>{t('itemName')}</th><th>{t('qtyCount')}</th><th style={{ textAlign: 'start' }}>{t('notes')}</th></tr></thead>
          <tbody>
            {order.items.map(it => (
              <tr key={it.id}>
                <td className="kt-name"><span style={{ color: '#b91c1c', fontWeight: 800 }}>× </span>{it.name}</td>
                <td className="kt-qtycell">×{it.qty}{it.unit ? ` ${it.unit}` : ''}</td>
                <td className="kt-notecell">{it.note || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {demoOn() && <div className="kt-demo">نسخة تجريبية — بيانات وهمية للعرض · DEMO</div>}
      </div>
    </PrintPortal>
  );
}
