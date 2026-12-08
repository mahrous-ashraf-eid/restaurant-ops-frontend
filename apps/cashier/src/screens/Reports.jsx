import React, { useEffect, useState } from 'react';
import { useLang, demoOn } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { PaymentMethodLabel, PrintPortal } from '../components.jsx';
import { Donut, TrendLine, Heatmap, Columns } from '../charts.jsx';
import { cairoDay } from '../cairoDay.js';

export default function Reports() {
  const { t, lang, fmtMoney } = useLang();
  const { settings } = useApp();
  const [data, setData] = useState(null);
  const [daily, setDaily] = useState([]);
  const [date, setDate] = useState(cairoDay());
  const [rangeLabel, setRangeLabel] = useState('');
  const [printing, setPrinting] = useState(false);
  const [eng, setEng] = useState(null);
  const [forecast, setForecast] = useState(null);
  const [heat, setHeat] = useState(null);
  const [priceLog, setPriceLog] = useState(null);

  const load = async (from, to, label = '') => {
    setRangeLabel(label);
    setData(await api.get(`/reports/summary?from=${encodeURIComponent(from + ' 00:00:00')}&to=${encodeURIComponent(to + ' 23:59:59')}`));
  };
  const dayStr = (offset) => cairoDay(offset);
  const pickDay = (d) => { setDate(d); load(d, d); };
  const presets = [
    { key: 'today', from: () => dayStr(0), to: () => dayStr(0) },
    { key: 'yesterday', from: () => dayStr(1), to: () => dayStr(1) },
    { key: 'last7', from: () => dayStr(6), to: () => dayStr(0) },
    { key: 'last30', from: () => dayStr(29), to: () => dayStr(0) },
  ];
  useEffect(() => {
    pickDay(cairoDay());
    api.get('/reports/daily?days=7').then(setDaily).catch(() => {});
    api.get('/analysis/menu-engineering?days=30').then(setEng).catch(() => {});
    api.get('/analysis/fish-forecast').then(setForecast).catch(() => {});
    api.get('/reports/heatmap?days=30').then(setHeat).catch(() => {});
    api.get('/reports/price-changes?days=30').then(setPriceLog).catch(() => {});
  }, []);

  useEffect(() => {
    const h = () => { pickDay(date); api.get('/reports/daily?days=7').then(setDaily).catch(() => {}); api.get('/analysis/menu-engineering?days=30').then(setEng).catch(() => {}); api.get('/analysis/fish-forecast').then(setForecast).catch(() => {}); api.get('/reports/heatmap?days=30').then(setHeat).catch(() => {}); api.get('/reports/price-changes?days=30').then(setPriceLog).catch(() => {}); };
    document.addEventListener('fh-branch', h); return () => document.removeEventListener('fh-branch', h);
  }, [date]);

  const exportCsv = () => {
    if (!data) return;
    const esc = (v) => { const x0 = String(v ?? ''); const x = /^[=+@\t\r]|^-(?![0-9.]+$)/.test(x0) ? "'" + x0 : x0; return `"${x.replace(/"/g, '""')}"`; };
    const rows = [];
    rows.push([t('reports'), rangeLabel || date].map(esc).join(','));
    rows.push('');
    rows.push([t('todaySales'), data.sales].map(esc).join(','));
    rows.push([t('ordersCount'), data.orders].map(esc).join(','));
    rows.push([t('avgBasket'), Math.round(data.avg_basket * 100) / 100].map(esc).join(','));
    rows.push([t('discount'), data.discounts].map(esc).join(','));
    if (data.vat > 0) rows.push([t('vat'), data.vat].map(esc).join(','));
    rows.push([t('refunds'), data.refunds].map(esc).join(','));
    rows.push([t('grossProfit'), data.gross_profit].map(esc).join(','));
    rows.push([t('margin'), data.sales > 0 ? `${Math.round((data.gross_profit / data.sales) * 100)}%` : '—'].map(esc).join(','));
    if ((data.expenses || 0) > 0) {
      rows.push([t('expensesRange'), data.expenses].map(esc).join(','));
      rows.push([t('netProfit'), Math.round((data.gross_profit - data.expenses) * 100) / 100].map(esc).join(','));
      for (const c of (data.expenses_by_category || [])) rows.push([`${t('expensesByCat')} · ${c.category}`, c.total, c.count].map(esc).join(','));
    }
    if (data.prev) {
      rows.push('');
      rows.push([t('vsPrev'), `${data.prev.from} → ${data.prev.to}`].map(esc).join(','));
      rows.push([t('todaySales'), data.prev.sales].map(esc).join(','));
      rows.push([t('ordersCount'), data.prev.orders].map(esc).join(','));
      rows.push([t('grossProfit'), data.prev.gross_profit].map(esc).join(','));
    }
    rows.push('');
    rows.push([t('byMethod'), t('total'), t('ordersCount')].map(esc).join(','));
    for (const m of data.by_method) {
      const base = m.method.replace('refund_', '');
      rows.push([m.method.startsWith('refund_') ? `مرتجع ${t(base)}` : t(base), m.amount, m.count].map(esc).join(','));
    }
    rows.push('');
    rows.push([t('topProducts'), t('qty'), t('total'), t('grossProfit')].map(esc).join(','));
    for (const pr of data.top_products) rows.push([pr.name, pr.qty, pr.revenue, pr.revenue - pr.cogs].map(esc).join(','));
    const blob = new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fh-report-${date}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const maxRevenue = data ? Math.max(...data.top_products.map(p => p.revenue), 1) : 1;

  function Delta({ cur, prev, t, raw }) {
    if (prev === undefined || prev === null) return null;
    const diff = Math.round((cur - prev) * 100) / 100;
    const pct = prev > 0 ? Math.round((diff / prev) * 100) : (cur > 0 ? 100 : 0);
    const up = diff >= 0;
    return (
      <div style={{ fontSize: 'var(--fh-fs-13)', fontWeight: 700, marginTop: 4, color: up ? 'var(--primary)' : 'var(--danger)' }}
        title={t('vsPrev')}>
        {up ? '▲' : '▼'} {raw ? Math.abs(diff) : `${Math.abs(pct)}%`} <span style={{ color: 'var(--muted)', fontWeight: 500 }}>{t('vsPrev')}</span>
      </div>
    );
  }
  const printEl = printing && data ? (
    <ReportPrint data={data} settings={settings} rangeLabel={rangeLabel || date} onDone={() => setPrinting(false)} />
  ) : null;
  const methodName = (m) => <PaymentMethodLabel method={m} />;
  const typeName = { retail: t('takeaway'), dine_in: t('dineIn'), takeaway: t('takeaway'), delivery: t('delivery') };
  const DemoTag = () => <span className="demo-tag">{t('demoOnly')}</span>;

  return (
    <div className="page">
      <h1 className="page-title">{t('reports')}</h1>
      <p className="page-sub" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ display: 'inline-flex', gap: 6 }}>
          {presets.map(pr => (
            <button key={pr.key} className={`btn btn-sm ${rangeLabel === t(pr.key) ? 'btn-dark' : 'btn-ghost'}`}
              onClick={() => load(pr.from(), pr.to(), t(pr.key))}>{t(pr.key)}</button>
          ))}
        </span>
        {t('date')}: <input type="date" value={date} onChange={e => pickDay(e.target.value)} style={{ padding: '4px 8px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)' }} />
        <button className="btn btn-ghost btn-sm" onClick={exportCsv} disabled={!data}>{t('exportCsv')}</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setPrinting(true)} disabled={!data}>{t('printReport')}</button></p>

      <div className="eta-note">⚠️ {t('etaNote')}</div>

      {printEl}
      {data && (
        <>
          <div className={`stats-grid sg-${(() => { const n = 7 + (data.vat > 0 ? 1 : 0) + ((data.expenses || 0) > 0 ? 1 : 0); return (n === 9 ? 3 : 4) + (n % 2 ? (n === 9 ? ' sg-widem' : ' sg-wide') : ''); })()}`}>
            <div className="stat-card"><div className="s-label">{rangeLabel || t('todaySales')}</div><div className="s-value money">{fmtMoney(data.sales)}</div><Delta cur={data.sales} prev={data.prev?.sales} t={t} /></div>
            <div className="stat-card"><div className="s-label">{t('ordersCount')}</div><div className="s-value">{data.orders}</div><Delta cur={data.orders} prev={data.prev?.orders} t={t} raw /></div>
            <div className="stat-card"><div className="s-label">{t('avgBasket')}</div><div className="s-value">{fmtMoney(data.avg_basket)}</div></div>
            <div className="stat-card"><div className="s-label">{t('discount')}</div><div className="s-value">{fmtMoney(data.discounts)}</div></div>
            {data.vat > 0 && <div className="stat-card"><div className="s-label">{t('vat')}</div><div className="s-value">{fmtMoney(data.vat)}</div></div>}
            <div className="stat-card"><div className="s-label">{t('refunds')}</div><div className="s-value" style={{ color: 'var(--danger)' }}>{fmtMoney(data.refunds)}</div></div>
            <div className="stat-card"><div className="s-label">{t('grossProfit')}{data.no_cost_rows > 0 ? ` (${t('exclCost')})` : ''}</div>{data.no_cost_rows > 0 ? <div className="s-value">{lang === 'ar' ? 'غير متاح' : 'N/A'}</div> : <><div className="s-value money">{fmtMoney(data.gross_profit)}</div><Delta cur={data.gross_profit} prev={data.prev?.gross_profit} t={t} /></>}</div>
            <div className="stat-card"><div className="s-label">{t('margin')}{data.no_cost_rows > 0 ? ` (${t('exclCost')})` : ''}</div><div className="s-value">{data.no_cost_rows > 0 ? (lang === 'ar' ? 'غير متاح' : 'N/A') : (data.sales > 0 ? `${Math.round((data.gross_profit / data.sales) * 100)}%` : '—')}</div></div>
            {(data.expenses || 0) > 0 && <div className="stat-card"><div className="s-label">{t('expensesRange')}</div><div className="s-value" style={{ color: 'var(--danger)' }}>{fmtMoney(data.expenses)}</div></div>}
            {(data.expenses || 0) > 0 && <div className="stat-card"><div className="s-label">{t('netProfit')}</div><div className="s-value money" style={{ color: data.gross_profit - data.expenses >= 0 ? 'var(--primary)' : 'var(--danger)' }}>{fmtMoney(data.gross_profit - data.expenses)}</div></div>}
          </div>

          {data.legacy_cost_rows > 0 && (
            <div className="muted" style={{ marginBottom: 18, fontSize: 'var(--fh-fs-13)' }}>
              {t('legacyCostNote').replace('{n}', data.legacy_cost_rows)}
            </div>
          )}

          {data.no_cost_rows > 0 && (
            <div className="eta-note" style={{ marginBottom: 18 }}>
              ⚠️ {t('noCostNote').replace('{n}', data.no_cost_rows)}
            </div>
          )}

          {daily.length > 0 && (
            <div className="report-card" style={{ marginBottom: 18 }}>
              <h3>{t('salesTrend')} <DemoTag /></h3>
              <TrendLine
                data={daily.map(d => ({
                  label: new Date(d.day + 'T12:00:00').toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short' }),
                  value: d.sales,
                  title: `${d.day} · ${fmtMoney(d.sales)}`,
                }))}
                fmtVal={(v) => Math.round(v).toLocaleString('en-US')}
              />
            </div>
          )}

          {heat && heat.grid.flat().some(n => n > 0) && (() => {
            const wd = t('heatWeekdays').split('|');
            return (
              <div className="report-card" style={{ marginBottom: 18 }}>
                <h3>{t('heatTitle')} <DemoTag /></h3>
                <Heatmap grid={heat.grid} rowLabels={wd} colLabels={['0-4', '4-8', '8-12', '12-16', '16-20', '20-24']} />
                <h3 style={{ marginTop: 18 }}>{t('weekdaySales')}</h3>
                <Columns rows={heat.sales.map((v, i) => ({ label: wd[i], value: v }))} fmtVal={(v) => fmtMoney(v)} />
              </div>
            );
          })()}

          {(data.by_hour || []).length > 1 && (
            <div className="report-card" style={{ marginBottom: 18 }}>
              <h3>{t('byHour')} <DemoTag /></h3>
              <div className="trend-chart">
                {data.by_hour.map(h => {
                  const max = Math.max(...data.by_hour.map(x => x.sales), 1);
                  const hr = h.hour % 12 || 12;
                  const label = lang === 'ar' ? `${hr}${h.hour < 12 ? ' ص' : ' م'}` : `${hr}${h.hour < 12 ? 'am' : 'pm'}`;
                  return (
                    <div className="trend-col" key={h.hour} title={`${label} · ${fmtMoney(h.sales)} · ${h.orders} ${t('ordersCount')}`}>
                      <span className="trend-val">{h.sales > 0 ? (h.sales >= 1000 ? `${(h.sales / 1000).toFixed(1)}k` : Math.round(h.sales)) : ''}</span>
                      <span className="trend-bar" style={{ height: `${Math.max((h.sales / max) * 100, 2)}%` }} />
                      <span className="trend-day">{label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="report-grid">
            <div className="report-card">
              <h3>{t('topProducts')}</h3>
              {data.top_products.length === 0 && <div className="cart-empty">{t('noResults')}</div>}
              {data.top_products.map(p => (
                <div className="bar-row" key={p.name}>
                  <span className="bar-label">{p.name}</span>
                  <span className="bar-track"><span className="bar-fill" style={{ width: `${(p.revenue / maxRevenue) * 100}%` }} /></span>
                  <span className="bar-val">{fmtMoney(p.revenue)} · <span style={{ color: 'var(--primary)' }}>{fmtMoney(p.revenue - p.cogs)}</span></span>
                </div>
              ))}
            </div>
            <div className="report-card">
              <h3>{t('topCustomers')}</h3>
              {(!data.top_customers || data.top_customers.length === 0) && <div className="cart-empty">{t('noResults')}</div>}
              {(data.top_customers || []).map(c => (
                <div className="bar-row" key={c.name}>
                  <span className="bar-label">{c.name}</span>
                  <span className="bar-track"><span className="bar-fill" style={{ width: `${(c.revenue / Math.max(...data.top_customers.map(x => x.revenue), 1)) * 100}%` }} /></span>
                  <span className="bar-val">{fmtMoney(c.revenue)} ({c.orders})</span>
                </div>
              ))}
            </div>
            <div className="report-card">
              <h3>{t('byCashier')}</h3>
              {(!data.by_cashier || data.by_cashier.length === 0) && <div className="cart-empty">{t('noResults')}</div>}
              {(data.by_cashier || []).map(c => (
                <div className="bar-row" key={c.cashier_name}>
                  <span className="bar-label">{c.cashier_name}</span>
                  <span className="bar-track"><span className="bar-fill" style={{ width: `${(c.sales / Math.max(...data.by_cashier.map(x => x.sales), 1)) * 100}%` }} /></span>
                  <span className="bar-val">{fmtMoney(c.sales)} ({c.orders}){c.discounts > 0 ? <span style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}> · {t('discount')}: {fmtMoney(c.discounts)}</span> : null}</span>
                </div>
              ))}
            </div>
            <div className="report-card">
              <h3>{t('byCategory')} <DemoTag /></h3>
              {(!data.by_category || data.by_category.length === 0) && <div className="cart-empty">{t('noResults')}</div>}
              {(data.by_category || []).filter(c => c.revenue > 0).length > 1 && (
                <Donut
                  data={data.by_category.filter(c => c.revenue > 0).slice(0, 8).map(c => ({ label: lang === 'ar' ? (c.name_ar || '—') : (c.name_en || c.name_ar || '—'), value: c.revenue }))}
                  fmtVal={(v) => fmtMoney(v)}
                />
              )}
              {(data.by_category || []).map(c => (
                <div className="bar-row" key={c.name_ar}>
                  <span className="bar-label">{lang === 'ar' ? (c.name_ar || '—') : (c.name_en || c.name_ar || '—')}</span>
                  <span className="bar-track"><span className="bar-fill" style={{ width: `${(c.revenue / Math.max(...data.by_category.map(x => x.revenue), 1)) * 100}%` }} /></span>
                  <span className="bar-val">{fmtMoney(c.revenue)}</span>
                </div>
              ))}
            </div>
            <div className="report-card">
              <h3>{t('byMethod')} <DemoTag /></h3>
              {data.by_method.length === 0 && <div className="cart-empty">{t('noResults')}</div>}
              {data.by_method.filter(m => m.amount > 0).length > 1 && (
                <Donut
                  data={data.by_method.filter(m => m.amount > 0).map(m => ({ label: t(m.method.replace('refund_', '')), value: m.amount }))}
                  fmtVal={(v) => fmtMoney(v)}
                />
              )}
              {(() => {
                const netTotal = data.by_method.reduce((s, m) => s + m.amount, 0);
                return data.by_method.map(m => (
                  <div className="bar-row" key={m.method}>
                    <span className="bar-label">{methodName(m.method)}</span>
                    <span className="bar-track"><span className="bar-fill" style={{ width: `${(Math.max(m.amount, 0) / Math.max(...data.by_method.map(x => x.amount), 1)) * 100}%` }} /></span>
                    <span className="bar-val">
                      {fmtMoney(m.amount)} ({m.count})
                      <span className="bar-sub">
                        {netTotal > 0 ? `${Math.round((m.amount / netTotal) * 100)}%` : ''}{m.count > 0 ? ` · ${t('avgBasket')} ${fmtMoney(m.amount / m.count)}` : ''}
                      </span>
                    </span>
                  </div>
                ));
              })()}
              {data.returns_by_reason && data.returns_by_reason.length > 0 && (
                <>
                  <h3 style={{ marginTop: 20 }}>{t('byReturnReason')}</h3>
                  {data.returns_by_reason.map(r => (
                    <div className="bar-row" key={r.reason}>
                      <span className="bar-label">{r.reason}</span>
                      <span className="bar-track"><span className="bar-fill" style={{ width: `${(r.amount / Math.max(...data.returns_by_reason.map(x => x.amount), 1)) * 100}%`, background: 'var(--danger)' }} /></span>
                      <span className="bar-val">{fmtMoney(r.amount)} ({r.count})</span>
                    </div>
                  ))}
                </>
              )}
              {data.expenses_by_category && data.expenses_by_category.length > 0 && (
                <>
                  <h3 style={{ marginTop: 20 }}>{t('expensesByCat')}</h3>
                  {data.expenses_by_category.map(r => (
                    <div className="bar-row" key={r.category}>
                      <span className="bar-label">{r.category}</span>
                      <span className="bar-track"><span className="bar-fill" style={{ width: `${(r.total / Math.max(...data.expenses_by_category.map(x => x.total), 1)) * 100}%`, background: 'var(--danger)' }} /></span>
                      <span className="bar-val">{fmtMoney(r.total)} ({r.count})</span>
                    </div>
                  ))}
                </>
              )}
              {data.waste && data.waste.length > 0 && (
                <>
                  <h3 style={{ marginTop: 20 }}>{t('wasteReport')}</h3>
                  {data.waste.map(r => (
                    <div className="bar-row" key={r.reason}>
                      <span className="bar-label">{t('mv_' + r.reason)}</span>
                      <span className="bar-track"><span className="bar-fill" style={{ width: `${(r.cost_value / Math.max(...data.waste.map(x => x.cost_value), 1)) * 100}%`, background: 'var(--danger)' }} /></span>
                      <span className="bar-val">{fmtMoney(r.cost_value)} ({r.qty})</span>
                    </div>
                  ))}
                  <div className="bar-row">
                    <span className="bar-label" style={{ fontWeight: 700 }}>{t('wasteTotal')}</span>
                    <span className="bar-track" />
                    <span className="bar-val" style={{ fontWeight: 800 }}>{fmtMoney(data.waste.reduce((a, r) => a + r.cost_value, 0))}</span>
                  </div>
                </>
              )}
              <h3 style={{ marginTop: 20 }}>{t('byType')} <DemoTag /></h3>
              {data.by_type.filter(x => x.total > 0).length > 0 && (
                <Donut
                  data={data.by_type.filter(x => x.total > 0).map(x => ({ label: `${typeName[x.order_type] || x.order_type} (${x.count})`, value: x.total }))}
                  fmtVal={(v) => fmtMoney(v)}
                />
              )}
            </div>
          </div>
        </>
      )}
        {eng && (
          <div className="card" style={{ marginTop: 14 }}>
            <div className="sec-head"><h3>{t('menuEngineering')} ({t('estLabel')}) <DemoTag /></h3></div>
            {eng.items.length > 0 && (
              <div className="quad-tiles">
                {['star', 'plowhorse', 'puzzle', 'dog'].map(q => {
                  const n = eng.items.filter(p => p.quadrant === q).length;
                  return (
                    <div className={`quad-tile quad-${q}`} key={q}>
                      <div className="quad-n">{n}</div>
                      <div className="quad-l">{t('q_' + q)}</div>
                    </div>
                  );
                })}
              </div>
            )}
            {eng.items.length === 0 ? <div className="sp-muted">{t('noDataYet')}</div> : (
              <table className="sp-table">
                <thead><tr><th>{t('product')}</th><th>{t('qty')}</th><th>{t('total')}</th><th>{t('abcClass')}</th><th>{t('classification')}</th><th>{t('suggestion')}</th></tr></thead>
                <tbody>
                  {eng.items.slice(0, 15).map(p => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td>{p.qty} {p.unit}</td>
                      <td className="sp-num">{fmtMoney(p.revenue)}</td>
                      <td>{p.abc || '—'}</td>
                      <td>{t('q_' + p.quadrant)}</td>
                      <td className="sp-muted">{t('adv_' + p.quadrant)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="sp-muted" style={{ marginTop: 6, fontSize: 'var(--fh-fs-13)' }}>
              {lang === 'ar'
                ? `إزاي اتحسبت: الشعبية = حصة الصنف من الكميات ≥ ${(eng.inputs.popThresholdShare * 100).toFixed(1)}% (70% ÷ ${eng.inputs.nItems} صنف)، والربحية = هامش الصنف للوحدة ≥ متوسط الهامش الموزون ${fmtMoney(eng.inputs.avgMarginPerUnit)} — ABC: أول 80% من الإيراد = أ، التالي 15% = ب، الباقي = ج.`
                : `How: popularity = qty share ≥ ${(eng.inputs.popThresholdShare * 100).toFixed(1)}% (70% ÷ ${eng.inputs.nItems} items), profitability = unit margin ≥ weighted avg ${fmtMoney(eng.inputs.avgMarginPerUnit)} — ABC: first 80% of revenue = A, next 15% = B, rest = C.`}
            </div>
          </div>
        )}
        {priceLog && priceLog.rows && priceLog.rows.length > 0 && (
          <div className="card" style={{ marginTop: 14 }}>
            <div className="sec-head"><h3>{t('priceLog')} ({priceLog.days} {lang === 'ar' ? 'يوم' : 'days'})</h3></div>
            <table className="sp-table">
              <thead><tr><th>{t('product')}</th><th>{t('priceFrom')}</th><th>{t('priceTo')}</th><th>{t('priceBy')}</th><th>{t('priceWhen')}</th><th>{t('priceReason')}</th></tr></thead>
              <tbody>
                {priceLog.rows.slice(0, 40).map(r => (
                  <tr key={r.id}>
                    <td>{r.product_name}</td>
                    <td>{fmtMoney(r.old_value)}</td>
                    <td>{fmtMoney(r.new_value)}</td>
                    <td>{r.user_name || '—'}</td>
                    <td>{r.created_at}</td>
                    <td>{r.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="sp-muted" style={{ marginTop: 6, fontSize: 'var(--fh-fs-13)' }}>{t('priceLogHint')}</div>
          </div>
        )}
        {forecast && forecast.items.length > 0 && (
          <div className="card" style={{ marginTop: 14 }}>
            <div className="sec-head"><h3>{t('fishForecast')} ({t('estLabel')})</h3></div>
            <table className="sp-table">
              <thead><tr><th>{t('product')}</th><th>{t('avgSameDay')}</th><th>{t('readings')}</th><th>{t('confidence')}</th></tr></thead>
              <tbody>
                {forecast.items.slice(0, 12).map(p => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>{p.forecast_kg === null ? '—' : `${p.forecast_kg} ${t('kg')}`}</td>
                    <td>{p.points}</td>
                    <td>{p.low_confidence ? <span className="warn-text">{t('confidenceLow')}</span> : t('confidenceOk')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="sp-muted" style={{ marginTop: 6, fontSize: 'var(--fh-fs-13)' }}>{t('forecastHow')}</div>
          </div>
        )}
    </div>
  );
}

function ReportPrint({ data, settings, rangeLabel, onDone }) {
  const { t, lang, fmtMoney } = useLang();
  useEffect(() => {
    const id = setTimeout(() => window.print(), 150);
    const after = () => onDone();
    window.addEventListener('afterprint', after);
    return () => { clearTimeout(id); window.removeEventListener('afterprint', after); };
  }, []);
  const storeName = lang === 'ar' ? settings?.store_name_ar : (settings?.store_name_en || settings?.store_name_ar);
  const now = new Date().toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
  const netTotal = data.by_method.reduce((s, m) => s + m.amount, 0);
  return (
    <PrintPortal>
      <div className="stmt-print" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="sp-head">
          <div className="sp-store">{storeName}</div>
          <div className="sp-title">{t('reports')} · {rangeLabel}</div>
          <div className="sp-meta">{t('printedAt')}: {now}</div>
        </div>
        <div className="sp-totals" style={{ borderTop: 'none', paddingTop: 0, marginBottom: '4mm' }}>
          <div className="sp-trow"><span>{t('todaySales')}</span><span>{fmtMoney(data.sales)}</span></div>
          <div className="sp-trow"><span>{t('ordersCount')}</span><span>{data.orders}</span></div>
          <div className="sp-trow"><span>{t('avgBasket')}</span><span>{fmtMoney(data.avg_basket)}</span></div>
          <div className="sp-trow"><span>{t('discount')}</span><span>{fmtMoney(data.discounts)}</span></div>
          {data.vat > 0 && <div className="sp-trow"><span>{t('vat')}</span><span>{fmtMoney(data.vat)}</span></div>}
          <div className="sp-trow"><span>{t('refunds')}</span><span>{fmtMoney(data.refunds)}</span></div>
          <div className="sp-trow"><span>{t('grossProfit')}{data.no_cost_rows > 0 ? ` (${t('exclCost')})` : ''}</span><span>{fmtMoney(data.gross_profit)} · {data.sales > 0 ? `${Math.round((data.gross_profit / data.sales) * 100)}%` : '—'}</span></div>
          {data.no_cost_rows > 0 && <div style={{ fontSize: 'var(--fh-fs-11)', color: 'var(--danger)', marginTop: 2 }}>{t('noCostNote').replace('{n}', data.no_cost_rows)}</div>}
          {(data.expenses || 0) > 0 && <div className="sp-trow"><span>{t('expensesRange')}</span><span>{fmtMoney(data.expenses)}</span></div>}
          {(data.expenses || 0) > 0 && <div className="sp-trow sp-due"><span>{t('netProfit')}</span><span>{fmtMoney(data.gross_profit - data.expenses)}</span></div>}
        </div>
        <table className="sp-table">
          <thead><tr><th>{t('byMethod')}</th><th>{t('ordersCount')}</th><th>%</th><th>{t('total')}</th></tr></thead>
          <tbody>
            {data.by_method.map(m => (
              <tr key={m.method}><td><PaymentMethodLabel method={m.method} /></td><td>{m.count}</td><td>{netTotal > 0 ? `${Math.round((m.amount / netTotal) * 100)}%` : '—'}</td><td className="sp-num">{fmtMoney(m.amount)}</td></tr>
            ))}
          </tbody>
        </table>
        {data.returns_by_reason?.length > 0 && (
          <table className="sp-table">
            <thead><tr><th>{t('byReturnReason')}</th><th>{t('ordersCount')}</th><th>{t('total')}</th></tr></thead>
            <tbody>
              {data.returns_by_reason.map(r => (
                <tr key={r.reason} className="sp-settle"><td>{r.reason}</td><td>{r.count}</td><td className="sp-num">{fmtMoney(r.amount)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <table className="sp-table">
          <thead><tr><th>{t('topProducts')}</th><th>{t('qty')}</th><th>{t('total')}</th></tr></thead>
          <tbody>
            {data.top_products.slice(0, 10).map(p => (
              <tr key={p.name}><td>{p.name}</td><td>{p.qty}</td><td className="sp-num">{fmtMoney(p.revenue)}</td></tr>
            ))}
          </tbody>
        </table>
        {demoOn() && <div className="sp-demo">{t('demoBanner')}</div>}
      </div>
    </PrintPortal>
  );
}
