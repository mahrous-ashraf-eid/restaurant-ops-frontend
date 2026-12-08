import React, { useEffect, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Modal, RowMenu, useCardify } from '../components.jsx';
import Icon from '../Icon.jsx';


// rider suggestion hint (coordinator item #11): ranks by fewest open orders then zone on-time
// rate, and shows the zone ETA from the last 20 deliveries. Suggestion only.
function RiderHint({ order }) {
  const { t } = useLang();
  const [s, setS] = useState(null);
  useEffect(() => {
    api.get(`/delivery/suggest-rider?zone=${encodeURIComponent(order.zone || '')}`).then(setS).catch(() => { });
  }, [order.zone]);
  if (!s || !s.suggested) return null;
  return (
    <div style={{ fontSize: 'var(--fh-fs-11)', color: 'var(--muted)', marginTop: 3 }}>
      {t('suggestedRider')}: <strong>{s.suggested.name}</strong>
      {` · ${s.suggested.open_orders} ${t('openOrders')}`}
      {s.suggested.ontime_rate != null ? ` · ${s.suggested.ontime_rate}% ${t('onTime')}` : ` · ${t('noDataYet')}`}
      {s.zone_eta ? ` · ~${s.zone_eta.minutes} ${t('minutesShort')}${s.zone_eta.low_confidence ? ` (${t('lowConfidence')})` : ''}` : ''}
    </div>
  );
}

const STAGES = ['new', 'preparing', 'ready', 'assigned', 'out', 'delivered'];

export default function Delivery() {
  const { t, fmtMoney } = useLang();
  const { showToast, isManager } = useApp();
  const [tab, setTab] = useState('board');
  const [board, setBoard] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [zones, setZones] = useState([]);
  const [stats, setStats] = useState([]);
  const [zoneStats, setZoneStats] = useState([]);
  const cardRef1 = useCardify(), cardRef2 = useCardify(), cardRef3 = useCardify(), cardRef4 = useCardify(), cardRef5 = useCardify();
  const [period, setPeriod] = useState('day');
  const [reasonModal, setReasonModal] = useState(null); // { order, status }
  const [reason, setReason] = useState('');
  const [settleModal, setSettleModal] = useState(null); // stats row
  const [counted, setCounted] = useState('');
  const [driverForm, setDriverForm] = useState(null);
  const [zoneForm, setZoneForm] = useState(null);

  const loadBoard = () => api.get('/delivery/board').then(setBoard).catch(() => {});
  const loadDrivers = () => api.get('/drivers').then(setDrivers).catch(() => {});
  const loadZones = () => api.get('/zones').then(setZones).catch(() => {});
  const loadStats = (p = period) => { api.get('/drivers/stats?period=' + p).then(setStats).catch(() => {}); api.get('/delivery/zone-stats?period=' + p).then(setZoneStats).catch(() => {}); };

  useEffect(() => {
    loadBoard(); loadDrivers(); loadZones();
    const id = setInterval(loadBoard, 15000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { if (tab === 'report' || tab === 'settle') loadStats(); }, [tab, period]);

  const move = async (order, status) => {
    if (status === 'failed' || status === 'returned') { setReason(''); setReasonModal({ order, status }); return; }
    try { await api.post(`/orders/${order.id}/delivery-status`, { status }); loadBoard(); }
    catch (e) { showToast(e.message, true); }
  };

  const confirmReason = async () => {
    try {
      await api.post(`/orders/${reasonModal.order.id}/delivery-status`, { status: reasonModal.status, reason });
      setReasonModal(null); loadBoard();
    } catch (e) { showToast(e.message, true); }
  };

  const assign = async (order, driverId) => {
    try { await api.post(`/orders/${order.id}/assign-driver`, { driver_id: driverId || null }); loadBoard(); }
    catch (e) { showToast(e.message, true); }
  };

  const settle = async () => {
    try {
      const r = await api.post(`/drivers/${settleModal.driver.id}/settle`, { counted: Number(counted) || 0 });
      showToast(`${settleModal.driver.name}: ${r.variance >= 0 ? '+' : ''}${fmtMoney(r.variance)}`);
      setSettleModal(null); setCounted(''); loadStats(); loadBoard();
    } catch (e) { showToast(e.message, true); }
  };

  const saveDriver = async () => {
    try {
      if (driverForm.id) await api.put('/drivers/' + driverForm.id, driverForm);
      else await api.post('/drivers', driverForm);
      setDriverForm(null); loadDrivers();
    } catch (e) { showToast(e.message, true); }
  };

  const saveZone = async () => {
    try {
      if (zoneForm.id) await api.put('/zones/' + zoneForm.id, zoneForm);
      else await api.post('/zones', zoneForm);
      setZoneForm(null); loadZones();
    } catch (e) { showToast(e.message, true); }
  };

  // v2.49: قاعدة ترتيب واحدة لكل عمود — الأقدم فوق (اللي مستني أطول)، ولو الوقتين متساويين برقم الأوردر
  const byOldest = (a, b) => {
    const ta = String(a.created_at || a.paid_at || '');
    const tb = String(b.created_at || b.paid_at || '');
    if (ta !== tb) return ta < tb ? -1 : 1;
    return String(a.receipt_no || '').localeCompare(String(b.receipt_no || ''), 'en');
  };
  const groups = {
    new: board.filter(o => !o.delivery_status),
    preparing: board.filter(o => o.delivery_status === 'preparing'),
    ready: board.filter(o => o.delivery_status === 'ready'),
    assigned: board.filter(o => o.delivery_status === 'assigned'),
    out: board.filter(o => o.delivery_status === 'out'),
    delivered: board.filter(o => o.delivery_status === 'delivered'),
    problems: board.filter(o => ['failed', 'returned', 'cancelled'].includes(o.delivery_status)),
  };

  return (
    <div className="page">
      <h1 className="page-title">{t('deliveryBoard')}</h1>
      <div className="toolbar">
        {[['board', 'board'], ['riders', 'riders'], ['zones', 'zones'], ['report', 'riderReport'], ['settle', 'riderSettle']].map(([id, key]) => (
          <button key={id} className={`cat-chip${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>{t(key)}</button>
        ))}
      </div>

      {tab === 'board' && (
        <div className="dlv-board">
          {/* v2.48: عمود «تم التوصيل» اتشال من اللوحة — الطلبات المتوصلة مكانها التقارير، وبكده الستة أعمدة بتعدّي من غير قص */}
          {[...STAGES.filter(s => s !== 'delivered').map(s => [s, [...groups[s]].sort(byOldest)]), ...(groups.problems.length ? [['problems', [...groups.problems].sort(byOldest)]] : [])].map(([stage, orders]) => (
            <div key={stage} className={`dlv-col${stage === 'problems' ? ' problems' : ''}`} data-stage={stage}>
              <div className="dlv-col-head">{stage !== 'problems' && <span className="dlv-step">{(STAGES.indexOf(stage) + 1)}</span>}{t('dlv_' + stage)} <span className="dlv-count">{orders.length}</span>
                {stage === 'ready' && orders.length > 0 && (
                  <button className="btn btn-ghost btn-sm" style={{ marginInlineStart: 'auto' }} onClick={async () => { try { const r = await api.post('/delivery/auto-assign', {}); showToast(t('autoAssigned') + ': ' + r.assigned.map(a => a.receipt_no + '→' + a.driver_name).join(' · ')); loadBoard(); } catch (e) { showToast(e.message, true); } }}>{t('autoAssignAll')}</button>
                )}
              </div>
              {orders.map(o => {
                const late = o.eta_minutes && o.elapsed_min > o.eta_minutes && !['delivered', 'failed', 'returned', 'cancelled'].includes(o.delivery_status);
                const st = o.delivery_status || 'new';
                const canAssign = !['delivered', 'failed', 'returned', 'cancelled'].includes(st);
                const autoOne = async () => { try { const r = await api.post('/delivery/auto-assign', { order_id: o.id }); showToast(`${o.receipt_no} → ${r.assigned[0]?.driver_name}`); loadBoard(); } catch (e) { showToast(e.message, true); } };
                const primary = st === 'new' ? { label: t('dlv_preparing'), cls: 'btn-primary', onClick: () => move(o, 'preparing') }
                  : st === 'preparing' ? { label: t('dlv_ready'), cls: 'btn-primary', onClick: () => move(o, 'ready') }
                    : st === 'ready' ? { label: t('autoAssign'), cls: 'btn-primary', onClick: autoOne }
                      : st === 'assigned' ? { label: t('markOut'), cls: 'btn-primary', onClick: () => move(o, 'out') }
                        : st === 'out' ? { label: t('markDelivered'), cls: 'btn-primary', onClick: () => move(o, 'delivered') }
                          : null;
                return (
                  <div key={o.id} className={`dlv-c${late ? ' late' : ''}`}>
                    <div className="dlv-c-top">
                      <strong className="dlv-c-no">{o.receipt_no}</strong>
                      <span className={`dc-elapsed${late ? ' late' : ''}`} title={t('minutesShort')}>{o.elapsed_min}′{late ? ' · ' + t('late') : ''}</span>
                    </div>
                    <div className="dlv-c-name">{o.delivery_name || '—'}</div>
                    <div className="dlv-c-addr"><Icon name="map-pin" size={12} /><span>{o.zone || ''}{o.delivery_address ? (o.zone ? ' · ' : '') + o.delivery_address : ''}</span></div>
                    <div className="dlv-c-money">
                      <strong>{fmtMoney(o.total)}</strong>
                      {o.delivery_fee > 0 && <span className="dlv-c-fee" title={t('feeShort')}>+{fmtMoney(o.delivery_fee)}</span>}
                      <span className={`dlv-c-chip${o.cod ? ' cod' : ''}`} title={o.cod ? t('cod') : t('prepaid')}>{o.cod ? t('codShort') : t('prepaidShort')}</span>
                    </div>
                    {o.driver_name && <div className="dc-driver"><Icon name="bike" size={12} /> {o.driver_name}</div>}
                    {o.failed_reason && <div className="dc-reason"><Icon name="warn" size={12} /> {o.failed_reason}</div>}
                    {/* v2.49: التفاصيل الزيادة (تليفون + اقتراح الطيار) اتنقلت للـ«⋯» — الكارت بقى 7 عناصر بس */}
                    {canAssign && !o.driver_id && (
                      <select className="dlv-c-sel" value={o.driver_id || ''} onChange={e => assign(o, e.target.value ? Number(e.target.value) : null)}>
                        <option value="">{t('assignRider')}</option>
                        {drivers.filter(d => d.is_active).map(d => <option key={d.id} value={d.id}>{d.name}{d.active_runs > 0 ? ` (${d.active_runs})` : ''}</option>)}
                      </select>
                    )}
                    {(primary || canAssign) && (
                      <div className="dlv-c-actions">
                        {primary && <button className={`btn ${primary.cls} btn-sm dlv-c-main`} onClick={primary.onClick}>{primary.label}</button>}
                        <RowMenu items={[
                          st === 'ready' && { label: t('markOut'), onClick: () => move(o, 'out') },
                          st === 'assigned' && { label: t('autoAssign'), onClick: autoOne },
                          o.delivery_phone && { label: `${t('call')} ${o.delivery_phone}`, onClick: () => { window.location.href = 'tel:' + o.delivery_phone; } },
                          ['assigned', 'out'].includes(st) && { label: t('dlv_failed'), onClick: () => move(o, 'failed') },
                          ['assigned', 'out'].includes(st) && { label: t('dlv_returned'), onClick: () => move(o, 'returned') },
                        ]} />
                      </div>
                    )}
                  </div>
                );
              })}
              {orders.length === 0 && <div className="dlv-empty">—</div>}
            </div>
          ))}
        </div>
      )}

      {tab === 'riders' && (
        <div>
          <div className="toolbar"><button className="btn btn-dark btn-sm" onClick={() => setDriverForm({ name: '', phone: '' })}>+ {t('addRider')}</button></div>
          <table ref={cardRef1} className="data-table cardify">
            <thead><tr><th>{t('name')}</th><th>{t('phone')}</th><th>{t('activeRuns')}</th><th>{t('status')}</th><th></th></tr></thead>
            <tbody>
              {drivers.map(d => (
                <tr key={d.id}>
                  <td><strong>{d.name}</strong></td>
                  <td style={{ fontFamily: 'monospace' }}>{d.phone || '—'}</td>
                  <td>{d.active_runs || 0}</td>
                  <td>{d.is_active ? t('active') : t('inactive')}</td>
                  <td className="cell-actions">
                    <button className="btn btn-ghost btn-sm" onClick={() => setDriverForm({ id: d.id, name: d.name, phone: d.phone || '' })}>{t('edit')}</button>
                    <button className="btn btn-ghost btn-sm" onClick={async () => { await api.put('/drivers/' + d.id, { is_active: !d.is_active }); loadDrivers(); }}>{d.is_active ? t('deactivate') : t('activate')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'zones' && (
        <div>
          <div className="toolbar"><button className="btn btn-dark btn-sm" onClick={() => setZoneForm({ name: '', fee: 0, min_order: 0, free_over: 0, eta_minutes: 45 })}>+ {t('addZone')}</button></div>
          <table ref={cardRef2} className="data-table cardify">
            <thead><tr><th>{t('zoneName')}</th><th>{t('deliveryFee')}</th><th>{t('minOrder')}</th><th>{t('freeOver')}</th><th>{t('etaMin')}</th><th></th></tr></thead>
            <tbody>
              {zones.map(z => (
                <tr key={z.id}>
                  <td><strong>{z.name}</strong></td>
                  <td>{fmtMoney(z.fee)}</td>
                  <td>{z.min_order > 0 ? fmtMoney(z.min_order) : '—'}</td>
                  <td>{z.free_over > 0 ? fmtMoney(z.free_over) : '—'}</td>
                  <td>{z.eta_minutes} {t('minShort')}</td>
                  <td className="cell-actions"><button className="btn btn-ghost btn-sm" onClick={() => setZoneForm({ ...z })}>{t('edit')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'report' && (
        <div>
          <div className="toolbar">
            {[['day', 'today'], ['week', 'thisWeek'], ['month', 'thisMonth']].map(([p, key]) => (
              <button key={p} className={`cat-chip${period === p ? ' active' : ''}`} onClick={() => setPeriod(p)}>{t(key)}</button>
            ))}
          </div>
          <table ref={cardRef3} className="data-table cardify">
            <thead><tr>
              <th>{t('rider')}</th><th>{t('deliveredCount')}</th><th>{t('failedCount')}</th><th>{t('totalValue')}</th>
              <th>{t('fees')}</th><th>{t('avgDeliveryMin')}</th><th>{t('onTimePct')}</th><th>{t('codCollected')}</th><th>{t('handedIn')}</th><th>{t('balanceWithRider')}</th>
            </tr></thead>
            <tbody>
              {stats.map(r => (
                <tr key={r.driver.id}>
                  <td><strong>{r.driver.name}</strong></td>
                  <td>{r.delivered}</td>
                  <td style={r.failed > 0 ? { color: 'var(--danger)', fontWeight: 700 } : {}}>{r.failed}</td>
                  <td>{fmtMoney(r.total_value)}</td>
                  <td>{fmtMoney(r.fees)}</td>
                  <td>{r.avg_delivery_min != null ? r.avg_delivery_min + ' ' + t('minShort') : '—'}</td>
                  <td>{r.on_time_pct != null ? r.on_time_pct + '%' : '—'}</td>
                  <td>{fmtMoney(r.cod_collected)}</td>
                  <td>{fmtMoney(r.handed_in)}</td>
                  <td style={r.balance_with_rider > 0 ? { fontWeight: 800 } : {}}>{fmtMoney(r.balance_with_rider)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {zoneStats.length > 0 && (
            <>
              <h2 className="page-sub" style={{ marginTop: 18 }}>{t('byZone')}</h2>
              <table ref={cardRef4} className="data-table cardify">
                <thead><tr><th>{t('zoneName')}</th><th>{t('ordersShort')}</th><th>{t('deliveredCount')}</th><th>{t('failedCount')}</th><th>{t('fees')}</th><th>{t('avgDeliveryMin')}</th><th>{t('onTimePct')}</th></tr></thead>
                <tbody>
                  {zoneStats.map(z => (
                    <tr key={z.zone || '-'}>
                      <td><strong>{z.zone || '—'}</strong></td>
                      <td>{z.orders}</td>
                      <td>{z.delivered}</td>
                      <td style={z.failed > 0 ? { color: 'var(--danger)', fontWeight: 700 } : {}}>{z.failed}</td>
                      <td>{fmtMoney(z.fees)}</td>
                      <td>{z.avg_min != null ? Math.round(z.avg_min) + ' ' + t('minShort') : '—'}</td>
                      <td>{z.delivered > 0 ? Math.round((z.on_time / z.delivered) * 100) + '%' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}

      {tab === 'settle' && (
        <div>
          <p className="page-sub">{t('settleHint')}</p>
          <table ref={cardRef5} className="data-table cardify">
            <thead><tr><th>{t('rider')}</th><th>{t('balanceWithRider')}</th><th></th></tr></thead>
            <tbody>
              {stats.filter(r => r.driver.is_active).map(r => (
                <tr key={r.driver.id}>
                  <td><strong>{r.driver.name}</strong></td>
                  <td style={r.balance_with_rider > 0 ? { fontWeight: 800 } : {}}>{fmtMoney(r.balance_with_rider)}</td>
                  <td className="cell-actions"><button className="btn btn-dark btn-sm" disabled={r.balance_with_rider <= 0} onClick={() => { setCounted(String(r.balance_with_rider)); setSettleModal(r); }}>{t('settleNow')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {reasonModal && (
        <Modal title={t('dlv_' + reasonModal.status)} onClose={() => setReasonModal(null)}>
          <div className="field"><label>{t('reasonRequired')}</label>
            <input value={reason} onChange={e => setReason(e.target.value)} autoFocus
              onKeyDown={e => { if (e.key === 'Enter' && reason.trim()) confirmReason(); }} />
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={!reason.trim()} onClick={confirmReason}>{t('confirm')}</button>
        </Modal>
      )}

      {settleModal && (
        <Modal title={`${t('riderSettle')} — ${settleModal.driver.name}`} onClose={() => setSettleModal(null)}>
          <div className="t-row" style={{ padding: '6px 0' }}><span>{t('expectedCod')}</span><strong>{fmtMoney(settleModal.balance_with_rider)}</strong></div>
          <div className="field"><label>{t('countedCash')}</label>
            <input type="number" min="0" step="0.25" value={counted} onChange={e => setCounted(e.target.value)} autoFocus />
          </div>
          {counted !== '' && (
            <div className="t-row" style={{ padding: '6px 0' }}>
              <span>{t('variance')}</span>
              <strong style={{ color: Math.abs((Number(counted) || 0) - settleModal.balance_with_rider) < 0.01 ? 'var(--ok, #15803d)' : 'var(--danger)' }}>
                {((Number(counted) || 0) - settleModal.balance_with_rider) >= 0 ? '+' : ''}{fmtMoney((Number(counted) || 0) - settleModal.balance_with_rider)}
              </strong>
            </div>
          )}
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={counted === ''} onClick={settle}>{t('confirm')}</button>
        </Modal>
      )}

      {driverForm && (
        <Modal title={driverForm.id ? t('editRider') : t('addRider')} onClose={() => setDriverForm(null)}>
          <div className="field"><label>{t('name')}</label><input value={driverForm.name} onChange={e => setDriverForm({ ...driverForm, name: e.target.value })} autoFocus /></div>
          <div className="field"><label>{t('phone')}</label><input value={driverForm.phone} onChange={e => setDriverForm({ ...driverForm, phone: e.target.value })} /></div>
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={!driverForm.name.trim()} onClick={saveDriver}>{t('save')}</button>
        </Modal>
      )}

      {zoneForm && (
        <Modal title={zoneForm.id ? t('editZone') : t('addZone')} onClose={() => setZoneForm(null)}>
          <div className="field"><label>{t('zoneName')}</label><input value={zoneForm.name} onChange={e => setZoneForm({ ...zoneForm, name: e.target.value })} autoFocus /></div>
          <div className="field"><label>{t('deliveryFee')}</label><input type="number" min="0" value={zoneForm.fee} onChange={e => setZoneForm({ ...zoneForm, fee: e.target.value })} /></div>
          <div className="field"><label>{t('minOrder')}</label><input type="number" min="0" value={zoneForm.min_order} onChange={e => setZoneForm({ ...zoneForm, min_order: e.target.value })} /></div>
          <div className="field"><label>{t('freeOver')}</label><input type="number" min="0" value={zoneForm.free_over} onChange={e => setZoneForm({ ...zoneForm, free_over: e.target.value })} /></div>
          <div className="field"><label>{t('etaMin')}</label><input type="number" min="5" step="5" value={zoneForm.eta_minutes} onChange={e => setZoneForm({ ...zoneForm, eta_minutes: e.target.value })} /></div>
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={!zoneForm.name.trim()} onClick={saveZone}>{t('save')}</button>
        </Modal>
      )}
    </div>
  );
}
