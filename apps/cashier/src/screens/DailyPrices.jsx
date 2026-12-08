import React, { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';

export default function DailyPrices() {
  const { t, fmtMoney } = useLang();
  const { showToast } = useApp();
  const [products, setProducts] = useState([]);
  const [prices, setPrices] = useState({});
  const [savedPrices, setSavedPrices] = useState({}); // last server-saved values, for dirty tracking
  const [busyId, setBusyId] = useState(null);
  const [busyAll, setBusyAll] = useState(false);
  const inputsRef = useRef({});

  const [others, setOthers] = useState([]);
  const load = async () => {
    try {
      const all = await api.get('/products');
      setProducts(all.filter(p => p.daily_price));
      setOthers(all.filter(p => !p.daily_price));
      const init = {};
      for (const p of all.filter(p => p.daily_price)) init[p.id] = p.price > 0 ? String(p.price) : '';
      setPrices(init); setSavedPrices(init);
    } catch (e) { showToast(e.message, true); }
  };

  const toggleSoldOut = async (p) => {
    setBusyId(p.id);
    try {
      await api.post(`/products/${p.id}/sold-out`, { sold_out: !p.sold_out });
      showToast(`${p.name_ar}: ${!p.sold_out ? t('soldOutToday') : t('backOnSale')}`);
      await load();
    } catch (e) { showToast(e.message, true); }
    setBusyId(null);
  };
  useEffect(() => { load(); }, []);

  const save = async (p) => {
    const price = Number(prices[p.id]);
    if (!(price > 0)) return showToast(t('enterPrice'), true);
    setBusyId(p.id);
    try {
      await api.put(`/products/${p.id}`, { price });
      showToast(`${p.name_ar}: ${fmtMoney(price)}`);
      await load();
    } catch (e) { showToast(e.message, true); }
    setBusyId(null);
  };

  const dirtyIds = products.filter(p => (prices[p.id] ?? '') !== (savedPrices[p.id] ?? '') && Number(prices[p.id]) > 0).map(p => p.id);

  const saveAll = async () => {
    if (!dirtyIds.length) return;
    setBusyAll(true);
    try {
      const r = await api.put('/products/daily-prices', { prices: dirtyIds.map(id => ({ id, price: Number(prices[id]) })) });
      showToast(`${t('saveAllDone')}: ${r.updated}`);
      await load();
    } catch (e) { showToast(e.message, true); }
    setBusyAll(false);
  };

  // Enter moves to the next fish; on the last row it saves everything
  const onEnter = (idx) => {
    const next = products[idx + 1];
    if (next && inputsRef.current[next.id]) inputsRef.current[next.id].focus();
    else saveAll();
  };

  return (
    <div className="page">
      <h1 className="page-title">{t('dailyPrices')}</h1>
      <p className="page-sub">{t('dailyPrice')} · {t('pricePerKg')}</p>
      <div className="dp-bar">
        <button className="btn btn-primary dp-saveall" disabled={busyAll || dirtyIds.length === 0} onClick={saveAll}>
          {busyAll ? t('loading') : dirtyIds.length ? `${t('saveAll')} (${dirtyIds.length})` : t('saveAll')}
        </button>
        <span className="dp-hint">{dirtyIds.length === 0 ? '' : t('saveAllHint')}</span>
      </div>
      <div className="dp-list">
        {products.map(p => (
          <div key={p.id} className={`dp-row${p.sold_out ? ' sold' : ''}`}>
            <div className="dp-name"><b>{p.name_ar}</b><small>{p.unit}</small></div>
            <input className="dp-price" type="number" min="0" step="0.25" inputMode="decimal" value={prices[p.id] ?? ''} placeholder={t('enterPrice')} aria-label={`${t('price')} ${p.name_ar}`}
              ref={el => { inputsRef.current[p.id] = el; }}
              onChange={e => setPrices({ ...prices, [p.id]: e.target.value })}
              onKeyDown={e => e.key === 'Enter' && onEnter(products.findIndex(x => x.id === p.id))} />
            <div className="dp-acts">
              <button className="btn btn-dark btn-sm" onClick={() => save(p)} disabled={busyId === p.id}>{t('save')}</button>
              <button className={`btn btn-sm ${p.sold_out ? 'btn-danger' : 'btn-ghost'}`} onClick={() => toggleSoldOut(p)} disabled={busyId === p.id}>
                {p.sold_out ? t('backOnSale') : t('soldOutToday')}
              </button>
            </div>
          </div>
        ))}
        {products.length === 0 && <div className="card" style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>{t('noResults')}</div>}
      </div>

      <h2 className="page-sub" style={{ marginTop: 22 }}>{t('otherItems')}</h2>
      <table className="data-table">
        <thead>
          <tr><th>{t('name')}</th><th>{t('price')}</th><th>{t('status')}</th><th></th></tr>
        </thead>
        <tbody>
          {others.map(p => (
            <tr key={p.id} style={p.sold_out ? { opacity: 0.55 } : {}}>
              <td style={{ fontWeight: 700 }}>{p.name_ar}</td>
              <td>{fmtMoney(p.price)}</td>
              <td>{p.sold_out ? <span className="cc-blocked">{t('soldOutToday')}</span> : <span style={{ color: 'var(--ok)' }}>{t('activeUser')}</span>}</td>
              <td>
                <button className={`btn btn-sm ${p.sold_out ? 'btn-danger' : 'btn-ghost'}`} onClick={() => toggleSoldOut(p)} disabled={busyId === p.id}>
                  {p.sold_out ? t('backOnSale') : t('soldOutToday')}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
