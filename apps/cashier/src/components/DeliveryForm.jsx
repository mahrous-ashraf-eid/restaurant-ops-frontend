import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from '../Icon.jsx';

// Phone-first delivery form: live lookup from 6+ digits, Enter picks the first match.
// Found customers get a card (tag, stats, last orders, address chips). New ones get the short form.
export default function DeliveryForm({ t, fmtMoney, phone, setPhone, address, setAddress, fee, setFee, dlv, setDlv, onReorder, onFavorite }) {
  const [zones, setZones] = useState([]);
  const [cands, setCands] = useState([]);
  const timer = useRef(null);

  useEffect(() => { api.get('/zones').then(setZones).catch(() => {}); }, []);

  const set = (k, v) => setDlv(d => ({ ...d, [k]: v }));

  const lookup = async (value) => {
    const digits = value.replace(/\D/g, '');
    if (digits.length < 6) { set('customer', null); setCands([]); return; }
    try {
      const r = await api.get('/customers/lookup?phone=' + encodeURIComponent(value));
      if (r && r.customer) {
        set('customer', r);
        setCands([]);
        if (!dlv.name) set('name', r.customer.name);
        const def = r.addresses.find(a => a.is_default) || r.addresses[0];
        if (def) pickAddress(def, r.customer.name);
      } else {
        set('customer', null);
        setCands(r?.candidates || []);
      }
    } catch (e) { /* offline: keep typing */ }
  };

  const onPhone = (v) => {
    setPhone(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => lookup(v), 250);
  };

  const pickAddress = (a, custName) => {
    setDlv(d => ({
      ...d,
      area: a.area || '', street: a.street || '', building: a.building || '',
      floor: a.floor || '', flat: a.flat || '', landmark: a.landmark || ''
    }));
    setAddress([a.area, a.street && (t('addrStreetShort') + ' ' + a.street), a.building && (t('addrBuildingShort') + ' ' + a.building),
      a.floor && (t('addrFloorShort') + ' ' + a.floor), a.flat && (t('addrFlatShort') + ' ' + a.flat), a.landmark].filter(Boolean).join(' · '));
    const z = zones.find(z => z.name === a.area);
    if (z) pickZone(z.name, zones);
  };

  const pickZone = (name, zs = zones) => {
    set('zone', name);
    const z = zs.find(z => z.name === name);
    if (z) { setFee(String(z.fee)); set('eta', String(z.eta_minutes)); }
  };

  const cust = dlv.customer?.customer;
  const tagCls = { new: 'tag-new', repeat: 'tag-repeat', vip: 'tag-vip', blocked: 'tag-blocked' };

  return (
    <div className="dlv-form">
      <div className="dlv-row">
        <div className="dlv-phone-wrap">
          <input value={phone} onChange={e => onPhone(e.target.value)} placeholder={`${t('deliveryPhone')} *`} autoFocus inputMode="tel"
            onKeyDown={e => { if (e.key === 'Enter' && cands.length) { e.preventDefault(); setPhone(cands[0].phone); lookup(cands[0].phone); } }}
            style={{ maxWidth: 170, ...(!phone.trim() ? { borderColor: '#dc2626' } : {}) }} />
          {cands.length > 0 && !cust && (
            <div className="dlv-cands">
              {cands.map(c => (
                <button key={c.id} type="button" onClick={() => { setPhone(c.phone); lookup(c.phone); }}>
                  <strong style={{ fontFamily: 'monospace' }}>{c.phone}</strong> · {c.name}
                  {c.order_count > 0 && <span className="dlv-cand-meta"> · {c.order_count} {t('ordersShort')}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        <input value={dlv.name} onChange={e => set('name', e.target.value)} placeholder={`${t('customerName')} *`} style={{ maxWidth: 170 }} />
        <select value={dlv.zone} onChange={e => pickZone(e.target.value)} className="dlv-zone">
          <option value="">{t('pickZone')} *</option>
          {zones.map(z => <option key={z.id} value={z.name}>{z.name} · {fmtMoney(z.fee)}</option>)}
        </select>
        <input type="number" min="0" step="1" value={fee} onChange={e => setFee(e.target.value)} placeholder={t('deliveryFee')} style={{ maxWidth: 100 }} />
        <button type="button" className={`cat-chip${dlv.cod ? ' active' : ''}`} onClick={() => set('cod', !dlv.cod)}>{t('cod')}</button>
        <input type="number" min="5" step="5" value={dlv.eta} onChange={e => set('eta', e.target.value)} placeholder={t('etaMin')} style={{ maxWidth: 80 }} title={t('etaMin')} />
        <select value={dlv.source} onChange={e => set('source', e.target.value)} style={{ maxWidth: 110 }} title={t('orderSource')}>
          <option value="pos">{t('srcPos')}</option>
          <option value="phone">{t('srcPhone')}</option>
          <option value="online">{t('srcOnline')}</option>
        </select>
      </div>

      {cust && (
        <div className={`cust-card${cust.blocked ? ' blocked' : ''}`}>
          <div className="cc-head">
            <strong>{cust.name}</strong>
            <span className={`cust-tag ${tagCls[cust.tag] || ''}`}>{t('tag_' + cust.tag)}</span>
            <span className="cc-stats">
              {dlv.customer.orders_count} {t('ordersShort')} · {fmtMoney(dlv.customer.total_spent)} · {t('avgOrder')} {fmtMoney(dlv.customer.avg_order)}
            </span>
            {cust.blocked ? <span className="cc-blocked"><Icon name="warn" size={13} /> {t('customerBlocked')}: {cust.blocked_reason || '—'}</span> : null}
          </div>
          {dlv.customer.addresses.length > 0 && (
            <div className="cc-addrs">
              {dlv.customer.addresses.map(a => (
                <button key={a.id} type="button" className="cat-chip" onClick={() => pickAddress(a)}>
                  <Icon name="map-pin" size={12} /> {a.label ? a.label + ' · ' : ''}{a.area || ''}{a.street ? ' ' + a.street : ''}
                </button>
              ))}
            </div>
          )}
          {onFavorite && dlv.customer.favorite_items?.filter(f => f.product).length > 0 && (
            <div className="cc-favs">
              {t('favItems')}:
              {dlv.customer.favorite_items.filter(f => f.product).map(f => (
                <button key={f.name} type="button" className="btn btn-ghost btn-sm cc-reorder" disabled={f.product.sold_out_date === new Date().toLocaleDateString('en-CA')}
                  onClick={() => onFavorite(f)}>{f.name} ×{f.q}</button>
              ))}
            </div>
          )}
          {dlv.customer.last_orders.length > 0 && (
            <div className="cc-last">
              {t('lastOrders')}: {dlv.customer.last_orders.map(o => (
                <span key={o.id} className="cc-order">
                  {o.receipt_no} ({fmtMoney(o.total)})
                  {onReorder && o.items?.length > 0 && (
                    <button type="button" className="btn btn-ghost btn-sm cc-reorder" onClick={() => onReorder(o)}>{t('reorder')}</button>
                  )}
                </span>
              ))}
            </div>
          )}
          {cust.notes && <div className="cc-notes"><Icon name="info" size={12} /> {cust.notes}</div>}
        </div>
      )}

      <div className="dlv-row dlv-addr">
        <input value={dlv.area} onChange={e => set('area', e.target.value)} placeholder={t('addrArea')} style={{ maxWidth: 130 }} />
        <input value={dlv.street} onChange={e => set('street', e.target.value)} placeholder={t('addrStreet')} style={{ maxWidth: 110 }} />
        <input value={dlv.building} onChange={e => set('building', e.target.value)} placeholder={t('addrBuilding')} style={{ maxWidth: 80 }} />
        <input value={dlv.floor} onChange={e => set('floor', e.target.value)} placeholder={t('addrFloor')} style={{ maxWidth: 70 }} />
        <input value={dlv.flat} onChange={e => set('flat', e.target.value)} placeholder={t('addrFlat')} style={{ maxWidth: 70 }} />
        <input value={dlv.landmark} onChange={e => set('landmark', e.target.value)} placeholder={t('addrLandmark')} style={{ maxWidth: 160 }} />
        <label className="dlv-save"><input type="checkbox" checked={dlv.saveAddr} onChange={e => set('saveAddr', e.target.checked)} /> {t('saveAddress')}</label>
      </div>
    </div>
  );
}
