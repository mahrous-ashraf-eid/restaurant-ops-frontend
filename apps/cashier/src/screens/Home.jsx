import React, { useEffect, useState } from 'react';
import { useLang, demoOn } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import Icon from '../Icon.jsx';

// cashier home: one big new-order button + the four numbers that matter (branch-scoped, /home/summary)
export default function Home() {
  const { t, fmtMoney } = useLang();
  const { setScreen, shift, openShiftModal, setNavIntent, settings } = useApp();
  const [d, setD] = useState(null);
  const [cd, setCd] = useState({});
  useEffect(() => {
    (async () => {
      try { const r = await api.get('/cards' + (localStorage.getItem('fh_showdemo') === '1' ? '?demo=1' : '')); const m = {}; (r.cards || []).forEach(c => { m[c.key] = c; }); setCd(m); } catch (e) { /* offline: keep last */ }
    })();
  }, [shift]);
  const cval = (k, fb, money) => { const c = cd[k]; if (!c) return fb; if (c.value == null) return '—'; return money ? fmtMoney(c.value) : String(c.value); };
  const csrc = (k) => (cd[k] && cd[k].source) || '';
  const cseed = (k) => (cd[k] && cd[k].has_seeded ? (cd[k].seeded_rows || 0) : 0);
  const load = async () => { try { setD(await api.get('/home/summary')); } catch (e) { /* offline: keep last */ } };
  useEffect(() => { load(); const iv = setInterval(load, 30000); return () => clearInterval(iv); }, [shift]);
  // central warehouse availability (read-only feed; server caches and polls at most once a minute)
  const [wh, setWh] = useState(null);
  const loadWh = async () => { try { setWh(await api.get('/warehouse/stock')); } catch (e) { /* keep last */ } };
  useEffect(() => { loadWh(); const iv = setInterval(loadWh, 60000); return () => clearInterval(iv); }, []);

  const typeName = { retail: t('takeaway'), dine_in: t('dineIn'), takeaway: t('takeaway'), delivery: t('delivery') };
  const hours = d?.by_hour || [];
  const maxH = Math.max(1, ...hours.map(h => h.s));
  const recent = d?.recent || [];

  const cards = [
    { key: 'todaySales', icon: 'chart', label: t('todaySales'), value: d ? cval('todaySales', fmtMoney(d.today_sales), true) : '…', sub: d ? `${d.today_orders} ${t('billsUnit')}` : '', to: 'reports' },
    { key: 'openOrders', icon: 'receipt', label: t('openOrders'), value: d ? cval('openOrders', String(d.open_orders)) : '…', to: 'bills' },
    { key: 'deliveries', icon: 'truck', label: t('deliveriesInProgress'), value: d ? cval('deliveries', String(d.deliveries_in_progress)) : '…', to: 'delivery' },
    { key: 'shiftCash', icon: 'cash', label: t('myShiftCash'), value: d ? (d.shift_open ? cval('shiftCash', fmtMoney(d.shift_cash), true) : t('noShift')) : '…', small: !!(d && !d.shift_open), to: 'shifts' },
  ];

  return (
    <div className="page" style={{ maxWidth: 1180, width: '100%', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h1 className="page-title" style={{ margin: 0 }}>{t('home')}</h1>
        <button className="btn btn-sm" style={{ marginInlineStart: 'auto' }}
          onClick={() => { const nv = localStorage.getItem('fh_showdemo') === '1' ? '0' : '1'; try { Object.keys(localStorage).filter(k => k.indexOf('fh-cache:') === 0).forEach(k => localStorage.removeItem(k)); } catch (e) {} localStorage.setItem('fh_showdemo', nv); try { document.cookie = 'fh_showdemo=' + nv + ';path=/;max-age=31536000;SameSite=Lax'; } catch (e) {} location.reload(); }}>
          البيانات التجريبية: {localStorage.getItem('fh_showdemo') === '1' ? 'ظاهرة' : 'مخفية'}
        </button>
      </div>
      {demoOn() && <p className="page-sub">{t('demoBanner')}</p>}

      <button className="btn btn-primary" style={{ width: '100%', padding: '22px 16px', fontSize: 'var(--fh-fs-20)', fontWeight: 800, marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}
        onClick={() => setScreen('pos')}>
        <Icon name="receipt" size={24} /> {t('newOrder')}
      </button>

      {Number(settings && settings.demo_data || 0) > 0 && (
        <div className="fh-action-strip" data-kind="action">
          <span className="fh-as-ic"><Icon name="warn" size={18} /></span>
          <span className="fh-as-tx"><b>فيه بيانات عرض في النظام ({Number(settings.demo_data).toLocaleString('ar-EG-u-nu-latn')} سجل)</b> — امسحها قبل التشغيل الحقيقي.</span>
          <button className="btn btn-primary btn-sm" data-testid="open-demo-clear" onClick={() => setScreen('settings')}><Icon name="trash" size={16} /> افتح شاشة المسح</button>
        </div>
      )}

      {!shift && (
        <div className="eta-note" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <span style={{ flex: 1 }}><strong>{t('noShiftTitle')}</strong> — {t('noShiftBody')}</span>
          <button className="btn btn-primary btn-sm" onClick={openShiftModal}>{t('openShiftNow')}</button>
        </div>
      )}

      {wh && (
        <div style={{ background: 'var(--surface)', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-card)', padding: 14, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginBottom: wh.linked ? 8 : 2 }}>
            <Icon name="store" size={20} /> <strong style={{ color: 'var(--text)' }}>{t('whTitle')}</strong>
            {wh.demo && <span style={{ fontSize: 'var(--fh-fs-11)', border: '1px solid var(--line)', borderRadius: 'var(--fh-r-btn)', padding: '1px 7px', color: 'var(--muted)' }}>{t('whDemoData')}</span>}
            <span style={{ marginInlineStart: 'auto', fontSize: 'var(--fh-fs-11)' }}>{t('whLastCheck')}: {wh.checked_at ? new Date(wh.checked_at).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }) : '—'}</span>
          </div>
          {!wh.linked ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--muted)', fontSize: 'var(--fh-fs-15)' }}>
              <Icon name="warn" size={15} /> {t('whNotLinked')} — {t('whNotLinkedHint')}
            </div>
          ) : (
            (() => {
              const low = (wh.items || []).filter(i => i.low || i.qty <= 0);
              if (!low.length) return <div style={{ fontSize: 'var(--fh-fs-15)' }}>{t('whAllGood')}</div>;
              return (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 'var(--fh-fs-13)', fontWeight: 700 }}>{low.length} {t('whLowCount')}:</span>
                  {low.slice(0, 6).map(i => (
                    <span key={i.id} className="cat-chip" style={{ cursor: 'default' }}>
                      {i.name} · {i.qty <= 0 ? t('whOutOfStock') : `${i.qty} ${i.unit}`}
                    </span>
                  ))}
                </div>
              );
            })()
          )}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        {cards.map(c => (
          <button key={c.label} onClick={() => c.to && setScreen(c.to)}
            style={{ background: 'var(--surface)', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-card)', padding: 16, textAlign: 'start', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
            <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-15)', fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon name={c.icon} size={20} /> {c.label}
            </div>
            <div style={{ fontSize: c.small ? 'var(--fh-fs-15)' : 'var(--fh-fs-20)', fontWeight: 800, lineHeight: c.small ? 1.5 : undefined, marginTop: 10 }}>{c.value}</div>
            {c.sub ? <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginTop: 2, marginBottom: 6 }}>{c.sub}</div> : null}
            {csrc(c.key) ? <div title={`المصدر: ${csrc(c.key)}`} style={{ display: 'inline-flex', alignItems: 'center', width: 'fit-content', alignSelf: 'flex-end', marginTop: 'auto', padding: '4px 10px', border: '1px solid var(--line)', borderRadius: 'var(--fh-r-btn)', background: 'transparent', color: 'var(--muted)', fontSize: 'var(--fh-fs-11)', fontWeight: 600, lineHeight: 1.4 }}>من أين الرقم؟</div> : null}
            {cseed(c.key) ? <div style={{ display: 'inline-block', marginTop: 6, background: '#F6E7B4', color: '#5a4300', borderRadius: 'var(--fh-r-btn)', padding: '1px 8px', fontSize: 'var(--fh-fs-11)' }}>مزروع {cseed(c.key)}</div> : null}
          </button>
        ))}
      </div>

      {d && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, marginTop: 14 }}>
          <div className="hour-card" style={{ background: 'var(--surface)', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-card)', padding: 16 }}>
            <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon name="chart" size={20} /> {t('salesByHour')}
            </div>
            {hours.length === 0 ? <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', padding: '18px 0', textAlign: 'center' }}>{t('noSalesYet')}</div> : (
              <div className="hour-chart">
                {hours.map(h => (
                  <div key={h.h} className="hour-col" style={{ cursor: 'pointer' }} onClick={() => setScreen('bills')} title={`${h.h}:00 · ${fmtMoney(h.s)}`}>
                    <span className="hour-val">{h.s >= 1000 ? `${(h.s / 1000).toFixed(1)}k` : h.s}</span>
                    <div className="hour-track"><div className="hour-bar" style={{ height: `${Math.max(3, Math.round((h.s / maxH) * 100))}%` }} /></div>
                    <span className="hour-lab">{h.h}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ background: 'var(--surface)', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-card)', padding: 16 }}>
            <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon name="receipt" size={20} /> {t('recentOrders')}
            </div>
            {recent.length === 0 ? <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', padding: '18px 0', textAlign: 'center' }}>{t('noSalesYet')}</div> :
              recent.map(o => (
                <div key={o.id} className="recent-row" onClick={() => { setNavIntent({ orderId: o.id }); setScreen('bills'); }}>
                  <div className="recent-main">
                    <div style={{ fontWeight: 700, fontSize: 'var(--fh-fs-15)' }}>{o.receipt_no} · {typeName[o.order_type] || o.order_type}
                      {/* v3.77: أي صف ديمو لازم يقول إنه ديمو — قبل كده كان بيتعرض جنب الحقيقي من غير أي علامة */}
                      {o.demo ? <span className="badge gray" style={{ marginInlineStart: 6, fontSize: 'var(--fh-fs-11)' }}>ديمو</span> : null}
                    </div>
                    <div className="recent-sub">{(o.paid_at || '').slice(11, 16)}{o.customer_name ? ` · ${o.customer_name}` : ''}</div>
                  </div>
                  <div style={{ fontWeight: 800 }}>{fmtMoney(o.total)}</div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
