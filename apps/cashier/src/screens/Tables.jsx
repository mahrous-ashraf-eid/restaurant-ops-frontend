import React, { useEffect, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Modal, ReceiptPaper, ManagerPinModal } from '../components.jsx';
import Icon from '../Icon.jsx';
import EmptyArt from '../EmptyArt.jsx';

export default function Tables() {
  const { t, fmtMoney } = useLang();
  const { showToast, isManager, setScreen, perms, user, logout } = useApp();
  const canMove = !!user && (user.role === 'owner' || !!(perms && perms.tables_move && perms.tables_move.approve));
  const canEditTables = !!user && (user.role === 'owner' || !!(perms && perms.tables && perms.tables.edit));
  const [pinFor, setPinFor] = useState(null);
  const [wasteOrders, setWasteOrders] = useState(null);
  const [wasteOpen, setWasteOpen] = useState(false);
  const [wasteReason, setWasteReason] = useState({});
  const loadWaste = () => { if (canMove) api.get('/waste-table').then(setWasteOrders).catch(() => setWasteOrders([])); };
  useEffect(loadWaste, [canMove]);
  const [tables, setTables] = useState([]);
  const [floorsList, setFloorsList] = useState([]);
  const [floor, setFloor] = useState(0);
  const [captains, setCaptains] = useState([]);
  const [capTable, setCapTable] = useState(null);
  const [viewOrder, setViewOrder] = useState(null);
  const [settings, setSettings] = useState({});
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSeats, setNewSeats] = useState(4);
  const [newFloor, setNewFloor] = useState(1);
  const [moving, setMoving] = useState(false);
  // split a check by item: which quantity of each line moves to a second check
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitSel, setSplitSel] = useState({});
  const [busySplit, setBusySplit] = useState(false);
  const [managing, setManaging] = useState(false);
  const [statusFilter, setStatusFilter] = useState(null); // null | 'free' | 'occupied' | 'bill'
  const [searchQ, setSearchQ] = useState('');
  const [confirmOut, setConfirmOut] = useState(false);

  const load = async () => setTables(await api.get('/tables'));
  // الوقت على الكارت بيتحسب مدة من لحظة ما الطاولة اتشغلت، وبيتحدّث لوحده كل ٣٠ ثانية
  const [nowTs, setNowTs] = useState(Date.now());
  useEffect(() => { const iv = setInterval(() => setNowTs(Date.now()), 30000); return () => clearInterval(iv); }, []);
  useEffect(() => { api.get('/captains').then(setCaptains).catch(() => {}); }, []);
  useEffect(() => {
    load();
    api.get('/settings').then(setSettings);
    api.get('/floors?all=1').then(setFloorsList).catch(() => {});
    const iv = setInterval(load, 10000);
    return () => clearInterval(iv);
  }, []);

  // floors come from the floors catalog (Settings); fall back to the floors
  // already used by tables if the catalog has not loaded yet.
  // A cashier bound to specific floors (Settings → users) only sees those floors.
  const allowedFloors = Array.isArray(user?.allowed_floors) && user.allowed_floors.length ? user.allowed_floors.map(Number) : null;
  const floorsAll = floorsList.length
    ? floorsList.filter(fl => fl.active).map(fl => ({ id: fl.id, name: fl.name }))
    : [...new Set(tables.map(tb => tb.floor || 1))].sort((a, b) => a - b).map(id => ({ id, name: `${t('floor')} ${id}` }));
  const floors = allowedFloors ? floorsAll.filter(fl => allowedFloors.includes(fl.id)) : floorsAll;
  const activeFloorIds = floors.map(fl => fl.id);
  const floorNameOf = (id) => (floors.find(fl => fl.id === (id || 1)) || {}).name || `${t('floor')} ${id || 1}`;
  const effFloor = floor === 0 ? 0 : (activeFloorIds.includes(floor) ? floor : (activeFloorIds[0] || 1));
  const nameColl = new Intl.Collator('ar', { numeric: true });
  const byName = (a, b) => nameColl.compare(String(a.name), String(b.name));
  const floorTablesAll = (effFloor === 0 ? tables.slice() : tables.filter(tb => (tb.floor || 1) === effFloor)).sort(byName);
  const q = searchQ.trim();
  const matchFilter = (tb) => {
    if (!statusFilter) return true;
    if (statusFilter === 'busy') return tb.status !== 'free';
    if (statusFilter === 'ready') return tb.current_order_id && tb.kitchen_status === 'done';
    return tb.status === statusFilter;
  };
  const floorTables = floorTablesAll
    .filter(matchFilter)
    .filter(tb => !q || String(tb.name).includes(q));
  const cnt = (st) => floorTablesAll.filter(tb => tb.status === st).length;
  const busyCount = cnt('occupied') + cnt('bill');
  // كل أرقام سطر الإحصائيات من نفس المصدر: مقاعد الطاولات نفسها
  const totalSeats = floorTablesAll.reduce((a, tb) => a + (tb.seats || 0), 0);
  const busySeats = floorTablesAll.filter(tb => tb.status !== 'free').reduce((a, tb) => a + (tb.seats || 0), 0);
  const occupancyPct = totalSeats ? Math.round((busySeats / totalSeats) * 100) : 0;
  const avgSeats = busyCount ? Math.round((busySeats / busyCount) * 10) / 10 : 0;
  const floorCount = (fid) => { const l = tables.filter(tb => (tb.floor || 1) === fid); return `${l.filter(tb => tb.status !== 'free').length}/${l.length}`; };
  // alerts tied to real order state: occupied but check never printed; kitchen done but not settled
  const notPrinted = tables.filter(tb => tb.status === 'occupied').length;
  const busyCountAll = tables.filter(tb => tb.status !== 'free').length;
  const readyToServe = tables.filter(tb => tb.current_order_id && tb.kitchen_status === 'done').length;

  const openTable = async (tb) => {
    if (tb.current_order_id) {
      const order = await api.get(`/orders/${tb.current_order_id}`);
      setViewOrder(order);
    } else if (captains.length) {
      // free table: pick the captain first, then the order opens in the POS screen
      setCapTable(tb);
    } else {
      try { sessionStorage.setItem('fh-open-table', String(tb.id)); } catch (e) { /* ignore */ }
      setScreen('tpos');
    }
  };

  const openWithCaptain = (cp) => {
    try {
      sessionStorage.setItem('fh-open-table', String(capTable.id));
      sessionStorage.setItem('fh-open-captain', String(cp.id));
    } catch (e) { /* ignore */ }
    setCapTable(null);
    setScreen('tpos');
  };

  // settle: hand the table's held order to the POS cart, where the cashier can
  // add more items and pay with the full payment modal (cash / wallet / split)
  const settleTable = () => {
    if (!viewOrder) return;
    try { sessionStorage.setItem('fh-resume-order', String(viewOrder.id)); } catch (e) { /* ignore */ }
    setViewOrder(null);
    setScreen('tpos');
  };

  const doSplit = async () => {
    const items = Object.entries(splitSel).filter(([, q]) => Number(q) > 0).map(([id, q]) => ({ order_item_id: Number(id), qty: Number(q) }));
    if (!items.length) return showToast(t('splitCheckPick'), true);
    setBusySplit(true);
    try {
      const r = await api.post(`/orders/${viewOrder.id}/split`, { items });
      setSplitSel({}); setSplitOpen(false);
      showToast(`${t('splitCheckDone')} · ${r.to.receipt_no}`);
      setViewOrder(r.from);
      load();
    } catch (e) { showToast(e.message, true); } finally { setBusySplit(false); }
  };

  const reprint = async () => {
    if (!viewOrder) return;
    try {
      const r = await api.post(`/orders/${viewOrder.id}/reprint`, {});
      showToast(r.jobs?.length ? t('reprintSent') : t('noPrintersConfigured'));
    } catch (e) { showToast(e.message, true); }
  };

  const addTable = async () => {
    if (!newName.trim()) return;
    try {
      await api.post('/tables', { name: newName.trim(), seats: Number(newSeats) || 4, floor: Number(newFloor) || 1 });
      setAdding(false); setNewName('');
      load();
    } catch (e) { showToast(e.message, true); }
  };

  return (
    <div className="page">
      <div className="tables-topbar">
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>{t('tables')}</h1>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-ghost btn-sm icon-btn" title={t('refresh')} onClick={() => { load(); loadWaste(); }}><Icon name="sync" size={17} /></button>
          <button className="btn btn-ghost btn-sm icon-btn" title={t('logout')} onClick={() => setConfirmOut(true)}><Icon name="logout" size={17} /></button>
        </div>
      </div>

      <div className="tables-alerts">
        <button className={`ta-chip ta-amber${statusFilter === 'occupied' ? ' active' : ''}`} onClick={() => setStatusFilter(statusFilter === 'occupied' ? null : 'occupied')}>
          <Icon name="printer" size={14} /> {t('alertNotPrinted')}: {notPrinted}
        </button>
        <button className={`ta-chip ta-blue${statusFilter === 'busy' ? ' active' : ''}`} onClick={() => setStatusFilter(statusFilter === 'busy' ? null : 'busy')}>
          <Icon name="receipt" size={14} /> {t('alertTableOrders')}: {busyCountAll}
        </button>
        <button className={`ta-chip ta-red${readyToServe > 0 ? ' ta-live' : ''}${statusFilter === 'ready' ? ' active' : ''}`} onClick={() => setStatusFilter(statusFilter === 'ready' ? null : 'ready')}>
          <Icon name="check" size={14} /> {t('alertReadyToServe')}: {readyToServe}
        </button>
      </div>

      <div className="status-strip">
        {[[null, 'tablesAll', floorTablesAll.length], ['free', 'free', cnt('free')], ['occupied', 'occupied', cnt('occupied')], ['bill', 'statusBill', cnt('bill')]].map(([st, key, n]) => (
          <button key={key} className={`status-oval st-${st || 'all'}${statusFilter === st ? ' active' : ''}`}
            onClick={() => setStatusFilter(statusFilter === st ? null : st)}>
            {t(key)} <strong>{n}</strong>
          </button>
        ))}
        <span className="tables-stats">
          {t('occupancy')} {occupancyPct}% · {t('seatsBusy')} {busySeats} · {t('avgPerTable')} {avgSeats} · {t('captainsCount')} {captains.length}
        </span>
      </div>

      <div className="toolbar" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="floor-tabs" style={{ display: 'flex', gap: 6 }}>
          <button className={`cat-chip${effFloor === 0 ? ' active' : ''}`} onClick={() => { setFloor(0); setStatusFilter(null); }}>
            {t('tablesAll')} <span style={{ opacity: .65, fontSize: 'var(--fh-fs-13)' }}>{tables.filter(tb => tb.status !== 'free').length}/{tables.length}</span>
          </button>
          {floors.map(fl => (
            <button key={fl.id} className={`cat-chip${effFloor === fl.id ? ' active' : ''}`} onClick={() => { setFloor(fl.id); setStatusFilter(null); }}>
              {fl.name} <span style={{ opacity: .65, fontSize: 'var(--fh-fs-13)' }}>{floorCount(fl.id)}</span>
            </button>
          ))}
        </div>
        <span className="table-search">
          <Icon name="search" size={14} />
          <input value={searchQ} onChange={e => setSearchQ(e.target.value)} placeholder={t('searchTable')} />
        </span>
        {canEditTables && <>
          <button className="btn btn-dark btn-sm" onClick={() => { setNewFloor(effFloor || (activeFloorIds[0] || 1)); setAdding(true); }}>+ {t('table')}</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setManaging(true)}>{t('manageTables')}</button>
        </>}
      </div>
      <div className="tables-section-head">
        {(effFloor === 0 ? t('tablesAll') : (floors.find(fl => fl.id === effFloor) || {}).name) || ''} — {t('occupied')} {busyCount} {t('of')} {floorTablesAll.length}
      </div>
      <div className="tables-grid">
        {floorTables.map((tb, i) => (
          <button key={tb.id} className={`table-card ${tb.status}`} style={{ animationDelay: `${Math.min(i, 14) * 45}ms` }} onClick={() => openTable(tb)}>
            <span className="t-icon"><Icon name="table" size={24} /></span>
            <span className="t-name">{tb.name}</span>
            <span className="t-status">{t(tb.status === 'bill' ? 'statusBill' : tb.status)}</span>
            <span className="t-meta"><Icon name="user" size={13} /> {tb.seats}</span>
            <span className="t-extra">
              {tb.captain_name && <span className="t-captain">{tb.captain_name}</span>}
              {tb.open_total != null && <span className="t-total">{fmtMoney(tb.open_total)}</span>}
              {tb.open_since && (() => {
                const mins = Math.max(0, Math.round((nowTs - new Date(tb.open_since.replace(' ', 'T'))) / 60000));
                const age = mins < 60 ? `${mins}${t('minutesShort')}` : `${Math.floor(mins / 60)}${t('hoursShort')} ${mins % 60}${t('minutesShort')}`;
                const tone = mins < 30 ? 'var(--ok-ink)' : mins < 90 ? '#b45309' : 'var(--danger)';
                return <span className="t-meta" style={{ color: tone }}><Icon name="clock" size={13} /> {age}</span>;
              })()}
            </span>
          </button>
        ))}
        {floorTables.length === 0 && <div className="cart-empty"><EmptyArt kind="shrimp" caption={t('noResults')} /></div>}
        {canMove && (
          <button className="table-card waste-card" onClick={() => { loadWaste(); setWasteOpen(true); }}>
            <span className="t-icon"><Icon name="trash" size={24} /></span>
            <span className="t-name" style={{ fontSize: 'var(--fh-fs-15)' }}>{t('wasteTable')}</span>
            <span className="t-status">{(wasteOrders || []).length ? ((wasteOrders || []).length === 1 ? t('oneOrder') : `${(wasteOrders || []).length} ${t('ordersCount')}`) : t('empty')}</span>
            <span className="t-extra" aria-hidden="true"></span>
          </button>
        )}
      </div>

      {adding && (
        <Modal title={`+ ${t('table')}`} onClose={() => setAdding(false)}>
          <div className="field"><label>{t('name')}</label><input value={newName} onChange={e => setNewName(e.target.value)} autoFocus /></div>
          <div className="field"><label>{t('seats')}</label><input type="number" min="1" value={newSeats} onChange={e => setNewSeats(e.target.value)} /></div>
          <div className="field"><label>{t('floor')}</label>
            <select value={newFloor} onChange={e => setNewFloor(Number(e.target.value))} style={{ padding: '10px 14px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)', width: '100%' }}>
              {floors.map(fl => <option key={fl.id} value={fl.id}>{fl.name}</option>)}
            </select>
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={addTable}>{t('add')}</button>
        </Modal>
      )}

      {managing && <ManageTablesModal tables={tables} floors={floors} onClose={() => setManaging(false)} onDone={() => { setManaging(false); load(); }} />}

      {viewOrder && (
        <Modal title={`${viewOrder.table_name || ''} · ${viewOrder.receipt_no}`} onClose={() => setViewOrder(null)}>
          <ReceiptPaper order={viewOrder} settings={settings} />
          <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" style={{ flex: 1, minWidth: 180 }} onClick={settleTable}>
              {t('settleTable')} · {fmtMoney(viewOrder.total)}
            </button>
            <button className="btn btn-ghost" onClick={reprint}><Icon name="receipt" size={16} /> {t('reprint')}</button>
            {viewOrder.status === 'held' && (
              <button className="btn btn-ghost" onClick={() => { setSplitSel({}); setSplitOpen(v => !v); }}>{t('splitCheck')}</button>
            )}
            <button className="btn btn-ghost" onClick={() => setMoving(true)}>{t('moveTable')}{!canMove ? ` (${t('managerPinTitle')})` : ''}</button>
            <button className="btn btn-danger" onClick={async () => {
              try { await api.post(`/orders/${viewOrder.id}/void`); setViewOrder(null); load(); } catch (e) { showToast(e.message, true); }
            }}>{t('voidOrder')}</button>
          </div>
          {splitOpen && viewOrder.status === 'held' && (
            <div style={{ marginTop: 14, padding: 10, border: '1.5px dashed var(--line)', borderRadius: 'var(--fh-r-btn)' }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>{t('splitCheck')}</div>
              {(viewOrder.items || []).map(it => (
                <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                  <span style={{ flex: 1, fontSize: 'var(--fh-fs-15)' }}>{it.name} × {it.qty}</span>
                  <input type="number" min="0" max={it.qty} step={it.unit === 'كجم' ? 0.5 : 1}
                    value={splitSel[it.id] || ''} placeholder="0"
                    onChange={e => setSplitSel(sv => ({ ...sv, [it.id]: Math.min(Number(e.target.value) || 0, it.qty) }))}
                    style={{ width: 84, padding: '6px 8px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)' }} />
                </div>
              ))}
              <div style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)', margin: '6px 0 10px' }}>{t('splitCheckHint')}</div>
              <button className="btn btn-primary btn-sm" disabled={busySplit} onClick={doSplit}>{t('splitCheckGo')}</button>
            </div>
          )}
        </Modal>
      )}

      {wasteOpen && (
        <Modal title={t('wasteTable')} onClose={() => setWasteOpen(false)}>
          {(wasteOrders || []).length === 0 && <p style={{ color: 'var(--muted)', textAlign: 'center' }}>{t('wasteTableEmpty')}</p>}
          {(wasteOrders || []).map(o => (
            <div key={o.id} className="card" style={{ padding: 12, marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                <span>{o.receipt_no}</span><span>{fmtMoney(o.total)}</span>
              </div>
              <div style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)', margin: '4px 0 10px' }}>
                {(o.items || []).map(it => `${it.name}×${it.qty}`).join('، ')}
              </div>
              <div className="field">
                <input value={wasteReason[o.id] || ''} onChange={e => setWasteReason({ ...wasteReason, [o.id]: e.target.value })} placeholder={t('wasteReasonHint')} />
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary btn-sm" onClick={async () => {
                  try { await api.post(`/orders/${o.id}/waste-decision`, { decision: 'restock' }); loadWaste(); load(); showToast(t('wasteRestocked')); }
                  catch (e) { showToast(e.message, true); }
                }}>{t('wasteRestock')}</button>
                <button className="btn btn-danger btn-sm" onClick={async () => {
                  try { await api.post(`/orders/${o.id}/waste-decision`, { decision: 'waste', reason: wasteReason[o.id] }); loadWaste(); load(); showToast(t('wasteRecorded')); }
                  catch (e) { showToast(e.message, true); }
                }}>{t('wasteRecord')}</button>
                <button className="btn btn-ghost btn-sm" onClick={() => { setWasteOpen(false); setViewOrder(o); setMoving(true); }}>{t('moveTable')}</button>
              </div>
            </div>
          ))}
        </Modal>
      )}

      {confirmOut && (
        <Modal title={t('logout')} onClose={() => setConfirmOut(false)}>
          <p style={{ margin: '0 0 14px' }}>{t('confirmLogout')}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-danger" style={{ flex: 1 }} onClick={() => { setConfirmOut(false); logout(); }}>{t('logout')}</button>
            <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setConfirmOut(false)}>{t('cancel')}</button>
          </div>
        </Modal>
      )}

      {pinFor && (
        <ManagerPinModal
          onClose={() => setPinFor(null)}
          onApproved={(a) => { const f = pinFor; setPinFor(null); f.run(a); }} />
      )}

      {moving && viewOrder && (
        <Modal title={t('moveTable')} onClose={() => setMoving(false)}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 10 }}>
            {tables.filter(tb => tb.status === 'free').sort(byName).map(tb => (
              <button key={tb.id} className="btn btn-ghost" style={{ padding: '14px 8px' }} onClick={async () => {
                const doMove = async (headers) => {
                  try {
                    await api.post(`/orders/${viewOrder.id}/move-table`, { table_id: tb.id }, headers);
                    setMoving(false); setViewOrder(null); load();
                    showToast(`${t('moveTable')} ✓ ${tb.name}`);
                  } catch (e) { showToast(e.message, true); }
                };
                if (canMove) return doMove();
                setMoving(false);
                setPinFor({ tb, run: (a) => doMove({ 'X-Manager-Approval': a.token }) });
              }}>{tb.name} · {floorNameOf(tb.floor)}</button>
            ))}
          </div>
          {tables.filter(tb => tb.status === 'free').length === 0 && <p style={{ color: 'var(--muted)', textAlign: 'center' }}>{t('noResults')}</p>}
          {canMove && !viewOrder.on_waste_table && (
            <button className="btn btn-danger btn-sm" style={{ width: '100%', marginTop: 10 }} onClick={async () => {
              try {
                await api.post(`/orders/${viewOrder.id}/waste-table`, {});
                setMoving(false); setViewOrder(null); load(); loadWaste();
                showToast(t('movedToWaste'));
              } catch (e) { showToast(e.message, true); }
            }}>{t('toWasteTable')}</button>
          )}
        </Modal>
      )}
          {capTable && (
        <Modal title={`${t('selectCaptain')} — ${capTable.name}`} onClose={() => setCapTable(null)}>
          <div className="cats-strip" style={{ flexWrap: 'wrap', overflowX: 'visible' }}>
            {captains.map(cp => (
              <button key={cp.id} className="cat-chip" onClick={() => openWithCaptain(cp)}>{cp.name}</button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

function ManageTablesModal({ tables, floors = [], onClose, onDone }) {
  const { t } = useLang();
  const { showToast } = useApp();
  const [sel, setSel] = useState(tables[0]?.id || null);
  const tb = tables.find(x => x.id === sel);
  const [name, setName] = useState(tb?.name || '');
  const [seats, setSeats] = useState(tb?.seats || 4);
  const [floor, setFloor] = useState(tb?.floor || 1);
  useEffect(() => { const cur = tables.find(x => x.id === sel); setName(cur?.name || ''); setSeats(cur?.seats || 4); setFloor(cur?.floor || 1); }, [sel]);
  const save = async () => {
    try { await api.put(`/tables/${sel}`, { name, seats: Number(seats), floor: Number(floor) }); showToast(t('save')); onDone(); }
    catch (e) { showToast(e.message, true); }
  };
  const del = async () => {
    if (!confirm(t('confirmDeleteTable'))) return;
    try { await api.del(`/tables/${sel}`); showToast(t('del')); onDone(); }
    catch (e) { showToast(e.message, true); }
  };
  return (
    <Modal title={t('manageTables')} onClose={onClose}>
      <div className="field"><label>{t('table')}</label>
        <select value={sel || ''} onChange={e => setSel(Number(e.target.value))}>
          {tables.map(x => <option key={x.id} value={x.id}>{x.name} · {(floors.find(fl => fl.id === (x.floor || 1)) || {}).name || `${t('floor')} ${x.floor || 1}`} · {t(x.status === 'bill' ? 'bill' : x.status)}</option>)}
        </select>
      </div>
      <div className="field"><label>{t('name')}</label><input value={name} onChange={e => setName(e.target.value)} /></div>
      <div className="field"><label>{t('seats')}</label><input type="number" min="1" max="100" value={seats} onChange={e => setSeats(e.target.value)} /></div>
      <div className="field"><label>{t('floor')}</label>
        <select value={floor} onChange={e => setFloor(Number(e.target.value))} style={{ padding: '10px 14px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)', width: '100%' }}>
          {(floors.length ? floors : [{ id: floor, name: `${t('floor')} ${floor}` }]).map(fl => <option key={fl.id} value={fl.id}>{fl.name}</option>)}
        </select>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-primary" style={{ flex: 1 }} onClick={save}>{t('save')}</button>
        <button className="btn btn-danger" onClick={del} disabled={tb?.status !== 'free'}>{t('del')}</button>
      </div>
      {tb?.status !== 'free' && <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginTop: 8 }}>{t('tableDeleteBusyHint')}</p>}
    </Modal>
  );
}
