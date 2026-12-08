import React, { useEffect, useState } from 'react';
import { useLang, demoOn } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Modal, Confirm, Badge, useCardify } from '../components.jsx';

import { ROLES } from '../roles.js';
import PrintersPanel from './PrintersPanel.jsx';
import ChargesPanel from '../components/ChargesPanel.jsx';
import OpsPanel from '../components/OpsPanel.jsx';
import FeaturesPanel from '../components/FeaturesPanel.jsx';

export default function Settings() {
  const { t, lang } = useLang();
  const { settings, refreshSettings, showToast, user, perms } = useApp();
  const canEditCaptains = !!user && (user.role === 'owner' || !!(perms && perms.captains && perms.captains.edit));
  const usersCardRef = useCardify();
  const canEditModifiers = !!user && (user.role === 'owner' || !!(perms && perms.modifiers && perms.modifiers.edit));
  const canEditFloors = !!user && (user.role === 'owner' || !!(perms && perms.floors && perms.floors.edit));
  const [f, setF] = useState({ ...settings });
  const [printerEdit, setPrinterEdit] = useState({}); // العناوين مخفية ورا «تعديل العنوان» — المستخدم مش محتاج يشوف أرقام IP في الشاشة
  const isManager = !!user && user.role !== 'cashier';
  const [users, setUsers] = useState([]);
  const [captains, setCaptains] = useState([]);
  const [cookMethods, setCookMethods] = useState([]);
  const [newMethodName, setNewMethodName] = useState('');
  const [newMethodCode, setNewMethodCode] = useState('');
  const [newCaptain, setNewCaptain] = useState('');
  const [floorsList, setFloorsList] = useState([]);
  const [newFloorName, setNewFloorName] = useState('');
  const [renamingFloor, setRenamingFloor] = useState(null);
  const [categories, setCategories] = useState([]);
  const [methodCats, setMethodCats] = useState([]);
  const [addingUser, setAddingUser] = useState(false);
  const [pinUser, setPinUser] = useState(null);
  const [uf, setUf] = useState({ name: '', role: 'cashier', pin: '', username: '', password: '', branches: [], code: '' });
  const [pwdUser, setPwdUser] = useState(null);
  const [printJobs, setPrintJobs] = useState([]);
  // v2.20: الوصول المؤقت بين الفروع (بييجي من طاقم) + كود الموظف
  const [tempGrants, setTempGrants] = useState([]);
  const [tempNow, setTempNow] = useState('');
  const [empUser, setEmpUser] = useState(null);

  const loadPrintJobs = async () => { try { setPrintJobs(await api.get('/print/jobs')); } catch (e) { /* no settings_edit perm */ } };
  useEffect(() => { if (isManager) loadPrintJobs(); }, []);
  const testPrint = async (station) => {
    try { await api.post(`/print/test/${station}`, {}); showToast(t('testPrint') + ' ✓'); loadPrintJobs(); }
    catch (e) { showToast(e.message, true); }
  };
  const retryJob = async (id) => {
    try { await api.post(`/print/jobs/${id}/retry`, {}); loadPrintJobs(); } catch (e) { showToast(e.message, true); }
  };
  const loadUsers = async () => { try { setUsers(await api.get('/users')); } catch (e) { /* cashier: no access */ } };
  const loadTempGrants = async () => { try { const d = await api.get('/temp-access'); setTempGrants(d.grants || []); setTempNow(d.now || ''); } catch (e) { /* top management only */ } };
  const saveEmployeeCode = async () => {
    try { await api.put(`/users/${empUser.id}`, { employee_code: empUser.code.trim() }); setEmpUser(null); loadUsers(); loadTempGrants(); showToast(t('save')); }
    catch (e) { showToast(e.message, true); }
  };
  const loadCaptains = async () => { try { setCaptains(await api.get('/captains?all=1')); } catch (e) { /* no access */ } };
  const loadCookMethods = async () => { try { setCookMethods(await api.get('/cook-methods?all=1')); } catch (e) { /* no access */ } };
  useEffect(() => {
    if (isManager) {
      loadUsers();
      loadTempGrants();
      api.get('/categories').then(setCategories).catch(() => {});
      api.get('/cook-method-cats').then(d => setMethodCats(d.category_ids || [])).catch(() => {});
    }
    if (isManager || canEditCaptains) loadCaptains();
    if (isManager || canEditModifiers) loadCookMethods();
    if (isManager || canEditFloors) loadFloors();
  }, []);
  const loadFloors = async () => { try { setFloorsList(await api.get('/floors?all=1')); } catch (e) { /* no access */ } };
  const [branchesList, setBranchesList] = useState([]);
  useEffect(() => { api.get('/branches').then(setBranchesList).catch(() => {}); }, []);
  const branchName = (code) => (branchesList.find(b => b.code === code) || {}).name_ar || code;
  const grantState = (g) => (g.status === 'cancelled' ? 'cancelled' : (String(g.ends_at) >= String(tempNow) ? 'active' : 'ended'));
  const activeTempByCode = {};
  for (const g of tempGrants) if (grantState(g) === 'active') activeTempByCode[g.employee_code] = branchName(g.branch);
  // readable names instead of raw codes/ids in the users table
  const branchNamesOf = (raw) => { try { return (JSON.parse(raw || '[]')).map(c => (branchesList.find(b => b.code === c) || {}).name_ar || c).join('، '); } catch { return ''; } };
  const floorNamesOf = (raw) => { try { return (JSON.parse(raw || '[]')).map(id => (floorsList.find(f => f.id === Number(id)) || {}).name || id).join('، '); } catch { return ''; } };
  const addFloor = async () => {
    if (!newFloorName.trim()) return;
    try { await api.post('/floors', { name: newFloorName.trim() }); setNewFloorName(''); loadFloors(); showToast(t('floorAdded')); }
    catch (e) { showToast(e.message, true); }
  };
  const toggleFloor = async (fl) => {
    try { await api.put(`/floors/${fl.id}`, { active: !fl.active }); loadFloors(); }
    catch (e) { showToast(e.message, true); }
  };
  const renameFloor = async () => {
    if (!renamingFloor || !String(renamingFloor.name).trim()) return;
    try { await api.put(`/floors/${renamingFloor.id}`, { name: renamingFloor.name.trim() }); setRenamingFloor(null); loadFloors(); showToast(t('floorUpdated')); }
    catch (e) { showToast(e.message, true); }
  };
  const addCaptain = async () => {
    if (!newCaptain.trim()) return;
    try { await api.post('/captains', { name: newCaptain.trim() }); setNewCaptain(''); loadCaptains(); showToast(t('save')); }
    catch (e) { showToast(e.message, true); }
  };
  const toggleCaptain = async (cp) => {
    try { await api.put(`/captains/${cp.id}`, { active: !cp.active }); loadCaptains(); }
    catch (e) { showToast(e.message, true); }
  };
  const addCookMethod = async () => {
    if (!newMethodName.trim() || !newMethodCode.trim()) return;
    try { await api.post('/cook-methods', { code: newMethodCode.trim(), name_ar: newMethodName.trim() }); setNewMethodName(''); setNewMethodCode(''); loadCookMethods(); showToast(t('methodAdded')); }
    catch (e) { showToast(e.message, true); }
  };
  const toggleCookMethod = async (m) => {
    try { await api.put(`/cook-methods/${m.code}`, { active: !m.active }); loadCookMethods(); }
    catch (e) { showToast(e.message, true); }
  };
  const toggleMethodCat = async (id) => {
    const next = methodCats.includes(id) ? methodCats.filter(x => x !== id) : [...methodCats, id];
    setMethodCats(next);
    try { await api.put('/cook-method-cats', { category_ids: next }); }
    catch (e) { showToast(e.message, true); }
  };

  const addUser = async () => {
    try {
      const body = { name: uf.name, role: uf.role };
      if (uf.pin) body.pin = uf.pin;
      if (uf.username.trim()) body.username = uf.username.trim();
      if (uf.password) body.password = uf.password;
      if (!['owner', 'admin', 'general_manager'].includes(uf.role)) body.allowed_branches = uf.branches;
      if (uf.code && uf.code.trim()) body.employee_code = uf.code.trim();
      await api.post('/users', body);
      setAddingUser(false); setUf({ name: '', role: 'cashier', pin: '', username: '', password: '', branches: [], code: '' });
      loadUsers(); showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };
  const resetPin = async () => {
    try {
      await api.put(`/users/${pinUser.id}`, { pin: pinUser.pin });
      setPinUser(null); showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };
  const resetPassword = async () => {
    try {
      await api.put(`/users/${pwdUser.id}`, { password: pwdUser.password });
      setPwdUser(null); loadUsers(); showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };
  const [branchUser, setBranchUser] = useState(null);
  const saveBranches = async () => {
    try {
      await api.put(`/users/${branchUser.id}`, { allowed_branches: branchUser.list });
      setBranchUser(null); loadUsers(); showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };
  const [floorUser, setFloorUser] = useState(null);
  const saveFloors = async () => {
    try {
      await api.put(`/users/${floorUser.id}`, { allowed_floors: floorUser.list });
      setFloorUser(null); loadUsers(); showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };
  const toggleUser = async (u) => {
    try { await api.put(`/users/${u.id}`, { is_active: u.is_active ? 0 : 1 }); loadUsers(); } catch (e) { showToast(e.message, true); }
  };
  // v2.63: أنواع الطلب المسموحة لكل مستخدم — ضغطة على النوع تسمح/تمنع، والكل مسموح = فاضي (نفس القديم)
  const ORDER_TYPE_LABEL = { dine_in: 'صالة', takeaway: 'تيك أواي', delivery: 'دليفري' };
  const toggleOrderType = async (u, k) => {
    const cur = u.order_types ? String(u.order_types).split(',').filter(Boolean) : ['dine_in', 'takeaway', 'delivery'];
    const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    if (!next.length) { showToast('لازم نوع طلب واحد على الأقل', true); return; }
    try { await api.put(`/users/${u.id}`, { order_types: next.length === 3 ? null : next }); loadUsers(); showToast(t('save')); }
    catch (e) { showToast(e.message, true); }
  };

  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target.checked ? '1' : '0') : e.target.value });

  const save = async () => {
    try {
      const { vat_rate, vat_enabled, ...rest } = f; // tax is edited in its own panel; never resend the old copy
      await api.put('/settings', rest);
      await refreshSettings();
      showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };

  return (
    <div className="page" style={{ maxWidth: 1000 }}>
      <h1 className="page-title">{t('settingsTitle')}</h1>
      {demoOn() && <p className="page-sub">{t('demoBanner')}</p>}

      <div className="set-grid">
        <section className="card set-card">
          <h3>{lang === 'ar' ? 'بيانات المحل' : 'Shop details'}</h3>
      <div className="field"><label>{t('storeName')}</label><input value={f.store_name_ar || ''} onChange={set('store_name_ar')} /></div>
      <div className="field"><label>{t('storeName')} {lang === 'ar' ? 'بالإنجليزي' : '(English)'}</label><input value={f.store_name_en || ''} onChange={set('store_name_en')} dir="ltr" placeholder="Nour El Bahr" style={{ textAlign: 'end' }} /></div>
      <div className="field">
        <label>{t('businessType')}</label>
        <select value={f.business_type || 'mixed'} onChange={set('business_type')}>
          <option value="supermarket">{t('supermarket')}</option>
          <option value="restaurant">{t('restaurant')}</option>
          <option value="shop">{t('shop')}</option>
          <option value="mixed">{t('mixed')}</option>
        </select>
      </div>
      <div className="field-row">
        <div className="field"><label>{t('taxRegNo')}</label><input value={f.tax_reg_no || ''} onChange={set('tax_reg_no')} /></div>
      </div>
      <div className="field"><label>{t('hotLine')}</label><input value={f.hotline || ''} onChange={set('hotline')} placeholder="17878" dir="ltr" style={{ textAlign: 'end' }} /></div>

        </section>
        <section className="card set-card">
          <h3>{lang === 'ar' ? 'الإيصال' : 'Receipt'}</h3>
      <div className="field"><label>{t('receiptFooter')}</label><input value={f.receipt_footer_ar || ''} onChange={set('receipt_footer_ar')} /></div>
      <div className="field"><label>{t('receiptFooter')} {lang === 'ar' ? 'بالإنجليزي' : '(English)'}</label><input value={f.receipt_footer_en || ''} onChange={set('receipt_footer_en')} dir="ltr" style={{ textAlign: 'end' }} /></div>

          <div className="eta-note">⚠️ {t('etaNote')}</div>
        </section>
        <section className="card set-card">
          <h3>{lang === 'ar' ? 'البيع والدفع' : 'Sales and payment'}</h3>
      <div className="field"><label>{t('defaultDeliveryFee')}</label><input type="number" min="0" step="1" value={f.default_delivery_fee || ''} onChange={set('default_delivery_fee')} placeholder="0" /></div>
      <div className="field"><label>{t('defaultPaymentMethod')}</label>
        <select value={f.default_payment_method || 'cash'} onChange={set('default_payment_method')}
          style={{ padding: '10px 14px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)', width: '100%' }}>
          <option value="cash">{t('cash')}</option>
          <option value="vodafone_cash">{t('vodafone_cash')}</option>
        </select>
      </div>
      <div className="field"><label>{t('dailySalesTarget')}</label><input type="number" min="0" step="100" value={f.daily_sales_target || ''} onChange={set('daily_sales_target')} placeholder="0" /></div>
      {!!user && (user.role === 'owner' || user.role === 'admin') && (
        <label className="set-switch" htmlFor="deferred_on">
          <input type="checkbox" id="deferred_on" checked={f.deferred_enabled === '1'} onChange={set('deferred_enabled')} />
          <span><strong>البيع بالآجل</strong><small>مقفول افتراضيًا. الإدارة العليا بس تفعّله.</small></span>
        </label>
      )}
      <div className="field"><label>{t('deferredLimit')}</label><input type="number" min="0" step="50" value={f.deferred_limit || ''} onChange={set('deferred_limit')} placeholder="0" /></div>
      <div style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)', marginTop: -6, marginBottom: 10 }}>{t('deferredLimitHint')}</div>

        </section>
      </div>

      <ChargesPanel />
      <OpsPanel />
      <FeaturesPanel />
      {isManager && (
        <div className="card set-card" style={{ marginTop: 14 }}>
          <h3 style={{ margin: '0 0 4px', fontWeight: 800 }}>{t('thresholdsTitle')}</h3>
          <p className="page-sub" style={{ marginBottom: 10 }}>{t('thresholdsHint')}</p>
          <div className="field-row">
            <div className="field"><label>{t('thVoidsMin')}</label><input type="number" min="1" max="100" value={f.fraud_voids_min ?? 3} onChange={set('fraud_voids_min')} /></div>
            <div className="field"><label>{t('thDiscountMin')}</label><input type="number" min="1" max="500" value={f.fraud_discount_min ?? 10} onChange={set('fraud_discount_min')} /></div>
            <div className="field"><label>{t('thWindowDays')}</label><input type="number" min="1" max="90" value={f.fraud_window_days ?? 7} onChange={set('fraud_window_days')} /></div>
          </div>
          <div className="field-row">
            <div className="field"><label>{t('thAfterCloseHours')}</label><input type="number" min="1" max="24" value={f.fraud_after_close_hours ?? 2} onChange={set('fraud_after_close_hours')} /></div>
            <div className="field"><label>{t('thCancelMin')}</label><input type="number" min="1" max="100" value={f.fraud_cancel_min ?? 3} onChange={set('fraud_cancel_min')} /></div>
            <div className="field"><label>{t('thCancelDays')}</label><input type="number" min="1" max="365" value={f.fraud_cancel_days ?? 30} onChange={set('fraud_cancel_days')} /></div>
          </div>
          <div className="field-row">
            <div className="field"><label>{t('thLowStockDefault')}</label><input type="number" min="0" value={f.low_stock_default ?? 5} onChange={set('low_stock_default')} /></div>
          </div>
          <p className="page-sub">{t('thresholdsLowHint')}</p>
        </div>
      )}

      <div className="set-bar"><span>{lang === 'ar' ? 'بيانات المحل والإيصال والبيع وحدود المراجعة' : 'Shop, receipt, sales and review limits'}</span><button className="btn btn-primary" onClick={save}>{t('save')}</button></div>

      {user?.role === 'owner' && <DemoClear showToast={showToast} />}

      {isManager && (
        <>
          <h3 style={{ margin: '26px 0 8px', fontWeight: 800 }}>{t('users')}</h3>
          <table ref={usersCardRef} className="data-table cardify" style={{ marginBottom: 10 }}>
            <thead><tr><th>{t('name')}</th><th>{t('role')}</th><th>{t('employeeCode')}</th><th>{t('status')}</th><th>{t('allowedBranches')}</th><th>{t('allowedFloors')}</th><th>أنواع الطلب</th><th></th></tr></thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong></td>
                  <td><Badge tone={u.role === 'owner' || u.role === 'general_manager' ? 'gold' : u.role === 'manager' ? 'amber' : 'gray'}>{t(u.role)}</Badge></td>
                  <td style={{ fontSize: 'var(--fh-fs-13)' }}>
                    {u.employee_code ? <code dir="ltr">{u.employee_code}</code> : <span style={{ color: 'var(--muted)' }}>—</span>}
                    {u.employee_code && activeTempByCode[u.employee_code] && (
                      <div style={{ marginTop: 3 }}><Badge tone="amber">{t('onTempBranch')}: {activeTempByCode[u.employee_code]}</Badge></div>
                    )}
                    {['owner', 'admin'].includes(user?.role) && (
                      <button className="btn btn-ghost btn-sm" style={{ marginInlineStart: 6 }} onClick={() => setEmpUser({ id: u.id, name: u.name, code: u.employee_code || '' })}>{t('edit')}</button>
                    )}
                  </td>
                  <td><Badge tone={u.is_active ? 'green' : 'red'}>{u.is_active ? t('activeUser') : t('inactiveUser')}</Badge></td>
                  <td style={{ fontSize: 'var(--fh-fs-13)' }}>
                    {u.role === 'owner' || u.role === 'general_manager' || u.role === 'admin' || !u.allowed_branches
                      ? <span style={{ color: 'var(--muted)' }}>{t('allBranches')}</span>
                      : branchNamesOf(u.allowed_branches)}
                    {user?.role === 'owner' && u.role !== 'owner' && u.role !== 'general_manager' && u.role !== 'admin' && (
                      <button className="btn btn-ghost btn-sm" style={{ marginInlineStart: 6 }} onClick={() => setBranchUser({ id: u.id, name: u.name, list: u.allowed_branches ? JSON.parse(u.allowed_branches) : [] })}>{t('edit')}</button>
                    )}
                  </td>
                  <td style={{ fontSize: 'var(--fh-fs-13)' }}>
                    {u.role === 'owner' || u.role === 'manager' || u.role === 'admin' || !u.allowed_floors
                      ? <span style={{ color: 'var(--muted)' }}>{t('allFloors')}</span>
                      : floorNamesOf(u.allowed_floors)}
                    {['owner', 'general_manager', 'manager', 'admin'].includes(user?.role) && u.role !== 'owner' && u.role !== 'manager' && u.role !== 'admin' && u.role !== 'general_manager' && (
                      <button className="btn btn-ghost btn-sm" style={{ marginInlineStart: 6 }} onClick={() => setFloorUser({ id: u.id, name: u.name, list: u.allowed_floors ? JSON.parse(u.allowed_floors) : [] })}>{t('edit')}</button>
                    )}
                  </td>
                  <td style={{ fontSize: 'var(--fh-fs-13)', whiteSpace: 'nowrap' }}>
                    {['owner', 'general_manager', 'admin'].includes(u.role) ? <span style={{ color: 'var(--muted)' }}>كل الأنواع</span> : (
                      <span>
                        {['dine_in', 'takeaway', 'delivery'].map((k) => {
                          const on = !u.order_types || String(u.order_types).split(',').includes(k);
                          return <button key={k} className="btn btn-ghost btn-sm" style={{ marginInlineStart: 4, opacity: on ? 1 : 0.45, textDecoration: on ? 'none' : 'line-through' }} onClick={() => toggleOrderType(u, k)} title={on ? 'مسموح — اضغط تمنعه' : 'ممنوع — اضغط تسمحه'}>{ORDER_TYPE_LABEL[k]}</button>;
                        })}
                      </span>
                    )}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => setPinUser({ id: u.id, name: u.name, pin: '' })}>{t('resetPin')}</button>{' '}
                    <button className="btn btn-ghost btn-sm" onClick={() => setPwdUser({ id: u.id, name: u.name, password: '' })}>{t('resetPassword')}</button>{' '}
                    <button className="btn btn-ghost btn-sm" onClick={() => toggleUser(u)}>{u.is_active ? t('deactivate') : t('activate')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn btn-dark btn-sm" style={{ width: '100%' }} onClick={() => setAddingUser(true)}>+ {t('addUser')}</button>

          {['owner', 'admin', 'general_manager'].includes(user?.role) && (
            <div style={{ marginTop: 24 }}>
              <h3 style={{ margin: '0 0 6px', fontWeight: 800 }}>{t('tempAccessTitle')}</h3>
              <p className="page-sub" style={{ marginTop: 0 }}>{t('tempAccessHint')}</p>
              {tempGrants.length ? (
                <table className="data-table cardify">
                  <thead><tr><th>{t('employeeCode')}</th><th>{t('name')}</th><th>{t('tempBranch')}</th><th>{t('tempFrom')}</th><th>{t('tempTo')}</th><th>{t('status')}</th><th>{t('loanRef')}</th></tr></thead>
                  <tbody>
                    {tempGrants.map(g => (
                      <tr key={g.event_id}>
                        <td dir="ltr" style={{ fontSize: 'var(--fh-fs-13)' }}>{g.employee_code}</td>
                        <td>{g.user_name || '—'}</td>
                        <td>{branchName(g.branch)}</td>
                        <td dir="ltr" style={{ fontSize: 'var(--fh-fs-13)' }}>{String(g.starts_at).slice(0, 16)}</td>
                        <td dir="ltr" style={{ fontSize: 'var(--fh-fs-13)' }}>{String(g.ends_at).slice(0, 16)}</td>
                        <td><Badge tone={grantState(g) === 'active' ? 'green' : grantState(g) === 'cancelled' ? 'red' : 'gray'}>{t(grantState(g) === 'active' ? 'tempGrantActive' : grantState(g) === 'cancelled' ? 'tempGrantCancelled' : 'tempGrantEnded')}</Badge></td>
                        <td dir="ltr" style={{ fontSize: 'var(--fh-fs-13)' }}>{g.loan_id || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p style={{ color: 'var(--muted)' }}>{t('tempAccessEmpty')}</p>}
            </div>
          )}
        </>
      )}

      {empUser && (
        <Modal title={`${t('employeeCode')} — ${empUser.name}`} onClose={() => setEmpUser(null)}>
          <div className="field"><label>{t('employeeCode')}</label><input dir="ltr" autoComplete="off" value={empUser.code} onChange={e => setEmpUser({ ...empUser, code: e.target.value })} placeholder="E-001" /></div>
          <p className="hint">{t('employeeCodeHint')}</p>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={saveEmployeeCode}>{t('save')}</button>
        </Modal>
      )}

      {(isManager || canEditCaptains) && (
        <>
          <h3 style={{ margin: '26px 0 8px', fontWeight: 800 }}>{t('captains')}</h3>
          <table className="data-table" style={{ marginBottom: 10 }}>
            <thead><tr><th>{t('name')}</th><th>{t('status')}</th><th></th></tr></thead>
            <tbody>
              {captains.map(cp => (
                <tr key={cp.id}>
                  <td><strong>{cp.name}</strong></td>
                  <td><Badge tone={cp.active ? 'green' : 'gray'}>{cp.active ? t('active') : t('inactive')}</Badge></td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => toggleCaptain(cp)}>{cp.active ? t('deactivate') : t('activate')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={newCaptain} onChange={e => setNewCaptain(e.target.value)} placeholder={t('captainNamePh')} style={{ flex: 1 }} />
            <button className="btn btn-dark btn-sm" onClick={addCaptain}>+ {t('addCaptain')}</button>
          </div>
        </>
      )}

      {(isManager || canEditFloors) && (
        <>
          <h3 style={{ margin: '26px 0 4px', fontWeight: 800 }}>{t('floorsList')}</h3>
          <p className="page-sub" style={{ marginBottom: 10 }}>{t('floorsHint')}</p>
          <table className="data-table" style={{ marginBottom: 10 }}>
            <thead><tr><th>{t('name')}</th><th>{t('status')}</th><th></th></tr></thead>
            <tbody>
              {floorsList.map(fl => (
                <tr key={fl.id}>
                  <td><strong>{fl.name}</strong></td>
                  <td><Badge tone={fl.active ? 'green' : 'gray'}>{fl.active ? t('active') : t('inactive')}</Badge></td>
                  <td style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => setRenamingFloor({ id: fl.id, name: fl.name })}>{t('edit')}</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => toggleFloor(fl)}>{fl.active ? t('deactivate') : t('activate')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={newFloorName} onChange={e => setNewFloorName(e.target.value)} placeholder={t('floorNamePh')} style={{ flex: 1 }} />
            <button className="btn btn-dark btn-sm" onClick={addFloor}>+ {t('addFloor')}</button>
          </div>
        </>
      )}

      {renamingFloor && (
        <Modal title={t('editFloor')} onClose={() => setRenamingFloor(null)}>
          <div className="field"><label>{t('name')}</label><input value={renamingFloor.name} onChange={e => setRenamingFloor({ ...renamingFloor, name: e.target.value })} autoFocus /></div>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={renameFloor}>{t('save')}</button>
        </Modal>
      )}

      {(isManager || canEditModifiers) && (
        <>
          <h3 style={{ margin: '26px 0 4px', fontWeight: 800 }}>{t('methodsList')}</h3>
          <p className="page-sub" style={{ marginBottom: 10 }}>{t('methodsListHint')}</p>
          <table className="data-table" style={{ marginBottom: 10 }}>
            <thead><tr><th>{t('name')}</th><th>{t('methodCode')}</th><th>{t('status')}</th><th></th></tr></thead>
            <tbody>
              {cookMethods.map(m => (
                <tr key={m.code}>
                  <td><strong>{m.name_ar}</strong></td>
                  <td dir="ltr" style={{ textAlign: 'end', color: 'var(--muted)' }}>{m.code}</td>
                  <td><Badge tone={m.active ? 'green' : 'gray'}>{m.active ? t('active') : t('inactive')}</Badge></td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => toggleCookMethod(m)} disabled={m.code === 'special'}>{m.active ? t('deactivate') : t('activate')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input value={newMethodName} onChange={e => setNewMethodName(e.target.value)} placeholder={t('methodNamePh')} style={{ flex: 1, minWidth: 140 }} />
            <input value={newMethodCode} onChange={e => setNewMethodCode(e.target.value)} placeholder={t('methodCodePh')} dir="ltr" style={{ width: 160, textAlign: 'end' }} />
            <button className="btn btn-dark btn-sm" onClick={addCookMethod}>+ {t('addMethod')}</button>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginTop: 6 }}>{t('methodCodeHint')}</p>
        </>
      )}

      {isManager && (
        <>
          <h3 style={{ margin: '26px 0 4px', fontWeight: 800 }}>{t('methodCats')}</h3>
          <p className="page-sub" style={{ marginBottom: 10 }}>{t('methodCatsHint')}</p>
          <div className="cats-strip" style={{ flexWrap: 'wrap', overflowX: 'visible' }}>
            {categories.map(c => (
              <button key={c.id} className={`cat-chip${methodCats.includes(c.id) ? ' active' : ''}`} onClick={() => toggleMethodCat(c.id)}>{c.name_ar}</button>
            ))}
          </div>
        </>
      )}

      {user?.role === 'owner' && <BranchesManager />}
      {(user?.role === 'owner' || user?.role === 'general_manager') && <RolesMatrix />}

      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '4px 0 0' }}>{t('allowedBranchesHint')}</p>

      {branchUser && (
        <Modal title={`${t('allowedBranches')} — ${branchUser.name}`} onClose={() => setBranchUser(null)}>
          <BranchCheckboxes selected={branchUser.list} onChange={list => setBranchUser({ ...branchUser, list })} />
          <button className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} onClick={saveBranches}>{t('save')}</button>
        </Modal>
      )}

      {floorUser && (
        <Modal title={`${t('allowedFloors')} — ${floorUser.name}`} onClose={() => setFloorUser(null)}>
          <FloorCheckboxes selected={floorUser.list} onChange={list => setFloorUser({ ...floorUser, list })} />
          <button className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} onClick={saveFloors}>{t('save')}</button>
        </Modal>
      )}

      {addingUser && (
        <Modal title={t('addUser')} onClose={() => setAddingUser(false)}>
          <div className="field"><label>{t('name')}</label><input value={uf.name} onChange={e => setUf({ ...uf, name: e.target.value })} /></div>
          <div className="field"><label>{t('role')}</label>
            <select value={uf.role} onChange={e => setUf({ ...uf, role: e.target.value })}
              style={{ padding: '10px 14px', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)', width: '100%' }}>
              {ROLES.filter(r => (r !== 'owner' && r !== 'general_manager' && r !== 'admin') || user?.role === 'owner').map(r => (
                <option key={r} value={r}>{t(r)}</option>
              ))}
            </select>
          </div>
          {!['owner', 'admin', 'general_manager'].includes(uf.role) && (
            <div className="field"><label>{t('allowedBranches')}</label><BranchCheckboxes selected={uf.branches} onChange={list => setUf({ ...uf, branches: list })} /></div>
          )}
          <div className="field"><label>{t('employeeCode')}</label><input dir="ltr" value={uf.code} onChange={e => setUf({ ...uf, code: e.target.value })} placeholder="E-001" /><p className="hint">{t('employeeCodeHint')}</p></div>
          <div className="field"><label>{t('pin')}</label><input inputMode="numeric" maxLength={8} value={uf.pin} onChange={e => setUf({ ...uf, pin: e.target.value.replace(/\D/g, '') })} placeholder="4-8" /></div>
          <div className="field"><label>{t('username')}</label><input dir="ltr" autoComplete="off" value={uf.username} onChange={e => setUf({ ...uf, username: e.target.value })} placeholder="name.name" /></div>
          <div className="field"><label>{t('passwordOptional')}</label><input type="password" autoComplete="new-password" value={uf.password} onChange={e => setUf({ ...uf, password: e.target.value })} placeholder="6+" /></div>
          <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{t('mustChangeMsg')}</p>
          <button className="btn btn-primary" style={{ width: '100%' }}
            disabled={!uf.name.trim() || (uf.pin.length < 4 && !(uf.username.trim().length >= 3 && uf.password.length >= 6))}
            onClick={addUser}>{t('save')}</button>
        </Modal>
      )}
      {pwdUser && (
        <Modal title={`${t('resetPassword')} · ${pwdUser.name}`} onClose={() => setPwdUser(null)}>
          <div className="field"><label>{t('newPassword')}</label><input type="password" autoComplete="new-password" value={pwdUser.password} onChange={e => setPwdUser({ ...pwdUser, password: e.target.value })} placeholder="6+" /></div>
          <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{t('mustChangeMsg')}</p>
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={pwdUser.password.length < 6} onClick={resetPassword}>{t('save')}</button>
        </Modal>
      )}
      {pinUser && (
        <Modal title={`${t('resetPin')} · ${pinUser.name}`} onClose={() => setPinUser(null)}>
          <div className="field"><label>{t('pin')}</label><input inputMode="numeric" maxLength={8} value={pinUser.pin} onChange={e => setPinUser({ ...pinUser, pin: e.target.value.replace(/\D/g, '') })} placeholder="4-8" /></div>
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={pinUser.pin.length < 4} onClick={resetPin}>{t('save')}</button>
        </Modal>
      )}



      {isManager && (
        <>
          <h3 style={{ margin: '26px 0 8px', fontWeight: 800 }}>{t('printers')}</h3>
          <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginBottom: 10 }}>{t('printerHostHint')}</p>
          {[['printer_receipt_host', 'printerReceipt', 'receipt'], ['printer_captain_host', 'printerCaptain', 'captain'], ['printer_kitchen_host', 'printerKitchen', 'kitchen'], ['printer_bar_host', 'printerBar', 'bar']].map(([key, label, station]) => (
            <div className="field" key={key} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
              <div style={{ flex: 1 }}>
                <label>{t(label)}</label>
                {!printerEdit[key] ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`shift-dot ${(f[key] || '').trim() ? 'on' : 'off'}`} />
                    <span style={{ fontSize: 'var(--fh-fs-15)' }}>{(f[key] || '').trim() ? t('printerConnected') : t('printerNotSet')}</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPrinterEdit({ ...printerEdit, [key]: true })}>{t('printerEdit')}</button>
                  </div>
                ) : (
                  <input value={f[key] || ''} onChange={set(key)} placeholder={t('printerAddress')} dir="ltr" style={{ textAlign: 'left' }} autoFocus />
                )}
              </div>
              <button className="btn btn-ghost btn-sm" disabled={!(f[key] || '').trim()} onClick={() => testPrint(station)}>{t('testPrint')}</button>
            </div>
          ))}
          <button className="btn btn-dark" style={{ width: '100%', marginBottom: 10 }} onClick={save}>{t('save')}</button>
          <PrintersPanel />
          <h4 style={{ margin: '14px 0 8px', fontWeight: 800 }}>{t('printJobs')}</h4>
          {printJobs.length === 0 ? <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{t('noPrintJobs')}</p> : (
            <table className="data-table" style={{ marginBottom: 10 }}>
              <thead><tr><th>#</th><th>{t('station')}</th><th>{t('type')}</th><th>{t('status')}</th><th></th></tr></thead>
              <tbody>
                {printJobs.slice(0, 10).map(j => (
                  <tr key={j.id}>
                    <td>{j.id}</td>
                    <td>{j.station}</td>
                    <td>{j.receipt_no || j.kind}</td>
                    <td><Badge tone={j.status === 'sent' ? 'green' : j.status === 'failed' ? 'red' : 'gray'}>{j.status}</Badge>{j.last_error ? <div style={{ fontSize: 'var(--fh-fs-11)', color: 'var(--danger)' }}>{j.last_error}</div> : null}</td>
                    <td>{j.status === 'failed' && <button className="btn btn-ghost btn-sm" onClick={() => retryJob(j.id)}>{t('retry')}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      <h3 style={{ margin: '26px 0 8px', fontWeight: 800 }}>{t('backup')}</h3>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-15)', marginBottom: 10 }}>{t('backupHint')}</p>
      <a className="btn btn-dark" style={{ width: '100%', textAlign: 'center', display: 'block' }} href="/api/backup" download>{t('downloadBackup')}</a>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginTop: 8, textAlign: 'center' }}>
        {f.last_backup ? `${t('lastBackup')}: ${f.last_backup}` : t('noBackupYet')}
      </p>
      {user?.role === 'owner' && <RestoreBackup onDone={() => { refreshSettings(); }} />}
      {isManager && <FeedbackList />}
      {user?.role === 'owner' && <GoLiveChecklist />}
    </div>
  );
}

// owner-only branch registry (coordinator decision b: cashier is the master; archive = visible 0, never delete)
function BranchesManager() {
  const { t } = useLang();
  const { showToast } = useApp();
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null);
  const [add, setAdd] = useState(null);
  const load = () => api.get('/branches/all').then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  if (!rows) return null;
  const save = async () => {
    try {
      await api.put('/branches/' + edit.code, edit);
      setEdit(null); load(); showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };
  const create = async () => {
    try {
      await api.post('/branches', add);
      setAdd(null); load(); showToast(t('save'));
    } catch (e) { showToast(e.message, true); }
  };
  const toggleVisible = async (b) => {
    try { await api.put('/branches/' + b.code, { visible: b.visible ? 0 : 1 }); load(); }
    catch (e) { showToast(e.message, true); }
  };
  const stLabel = { open: t('stOpen'), busy: t('stBusy'), closed: t('stClosed') };
  return (
    <div style={{ marginTop: 30 }}>
      <h3 style={{ margin: '0 0 8px', fontWeight: 800 }}>{t('branchesManage')}</h3>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{t('branchesMasterNote')}</p>
      <table className="sp-table">
        <thead><tr><th>{t('branchCode')}</th><th>{t('name')}</th><th>{t('workingHours')}</th><th>{t('acceptingOrders')}</th><th>{t('status')}</th><th></th></tr></thead>
        <tbody>
          {rows.map(b => (
            <tr key={b.code} style={b.visible ? {} : { opacity: 0.5 }}>
              <td>{b.code}</td>
              <td>{b.name_ar}</td>
              <td>{b.hours_open} – {b.hours_close}</td>
              <td><Badge tone={b.accepting_orders === 'open' ? 'green' : b.accepting_orders === 'busy' ? 'amber' : 'red'}>{stLabel[b.accepting_orders] || b.accepting_orders}</Badge></td>
              <td>{b.visible ? t('active') : t('archived')}</td>
              <td>
                <button className="btn btn-ghost btn-sm" onClick={() => setEdit({ ...b })}>{t('edit')}</button>{' '}
                <button className="btn btn-ghost btn-sm" onClick={() => toggleVisible(b)}>{b.visible ? t('archive') : t('unarchive')}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn btn-dark btn-sm" style={{ marginTop: 8 }} onClick={() => setAdd({ code: '', name_ar: '', name_en: '', currency: 'EGP' })}>+ {t('addBranch')}</button>
      {edit && (
        <Modal title={`${t('edit')} · ${edit.code}`} onClose={() => setEdit(null)}>
          <div className="field"><label>{t('name')} (عربي)</label><input value={edit.name_ar} onChange={e => setEdit({ ...edit, name_ar: e.target.value })} /></div>
          <div className="field"><label>{t('name')} (EN)</label><input value={edit.name_en} onChange={e => setEdit({ ...edit, name_en: e.target.value })} /></div>
          <div className="field"><label>{t('workingHours')}</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input value={edit.hours_open || ''} onChange={e => setEdit({ ...edit, hours_open: e.target.value })} placeholder="10:00" style={{ width: 90 }} />
              <span>–</span>
              <input value={edit.hours_close || ''} onChange={e => setEdit({ ...edit, hours_close: e.target.value })} placeholder="02:00" style={{ width: 90 }} />
            </div>
          </div>
          <div className="field"><label>{t('acceptingOrders')}</label>
            <select value={edit.accepting_orders || 'open'} onChange={e => setEdit({ ...edit, accepting_orders: e.target.value })}>
              <option value="open">{t('stOpen')}</option>
              <option value="busy">{t('stBusy')}</option>
              <option value="closed">{t('stClosed')}</option>
            </select>
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={save}>{t('save')}</button>
        </Modal>
      )}
      {add && (
        <Modal title={t('addBranch')} onClose={() => setAdd(null)}>
          <div className="field"><label>{t('branchCode')}</label><input value={add.code} onChange={e => setAdd({ ...add, code: e.target.value })} placeholder="heliopolis" autoFocus />
            <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginTop: 4 }}>{t('branchCodeHint')}</div></div>
          <div className="field"><label>{t('name')} (عربي)</label><input value={add.name_ar} onChange={e => setAdd({ ...add, name_ar: e.target.value })} /></div>
          <div className="field"><label>{t('name')} (EN)</label><input value={add.name_en} onChange={e => setAdd({ ...add, name_en: e.target.value })} /></div>
          <div className="field"><label>{t('currency')}</label><input value={add.currency} onChange={e => setAdd({ ...add, currency: e.target.value })} placeholder="EGP" /></div>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={create}>{t('addBranch')}</button>
        </Modal>
      )}
    </div>
  );
}

// owner-only role x (feature x action) permission matrix editor; every toggle PUTs immediately and is audit-logged
function RolesMatrix() {
  const { t } = useLang();
  const { showToast } = useApp();
  const [data, setData] = useState(null);
  const [role, setRole] = useState('manager');
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState(null);
  const load = () => api.get('/permissions').then(d => { setData(d); setErr(''); }).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (err) return <p style={{ color: 'var(--muted)', marginTop: 24 }}>{err}</p>;
  if (!data) return null;
  const allowed = {};
  for (const r of data.rows) { (allowed[r.role] = allowed[r.role] || {})[r.feature + '.' + r.action] = !!r.allowed; }
  const ACTIONS = ['view', 'create', 'edit', 'delete', 'export', 'approve', 'close', 'reopen'];
  const features = Object.keys(data.features || {});
  const toggle = async (feature, action) => {
    const cur = !!((allowed[role] || {})[feature + '.' + action]);
    try { await api.put('/permissions', { role, feature, action, allowed: !cur }); load(); }
    catch (e) { if (e.code === 'confirm_required' || /confirmation required/.test(e.message)) setAsk({ feature, action, warning: (data.sensitive || {})[feature + '.' + action] || '' }); else showToast(e.message, true); }
  };
  return (
    <div style={{ marginTop: 30 }}>
      <h3 style={{ margin: '0 0 8px', fontWeight: 800 }}>{t('rolesPerms')}</h3>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{t('ownerMatrixNote')}</p>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {(data.roles || []).filter(r => r !== 'owner').map(r => (
          <button key={r} className={`pay-method${role === r ? ' active' : ''}`} style={{ padding: '6px 12px', fontSize: 'var(--fh-fs-13)' }}
            onClick={() => setRole(r)}>{t(r)}</button>
        ))}
      </div>
      {ask && <Modal title={t('sensConfirmTitle')} onClose={() => setAsk(null)}>
        <div className="dc-block" role="alert">انت بتدّي دور «{t(role)}» صلاحية حساسة: {t('feat_' + ask.feature)} · {t('act_' + ask.action)}.<br />{ask.warning}. العملية دي بتتسجل في سجل المراجعة باسمك.</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button className="btn btn-primary" onClick={async () => { try { await api.put('/permissions', { role, feature: ask.feature, action: ask.action, allowed: true, confirm: true }); setAsk(null); load(); } catch (e) { showToast(e.message, true); } }}>{t('sensConfirmBtn')}</button>
          <button className="btn btn-ghost" onClick={() => setAsk(null)}>{t('sensCancel')}</button>
        </div>
      </Modal>}
      <table className="data-table" style={{ fontSize: 'var(--fh-fs-13)' }}>
        <thead>
          <tr><th></th>{ACTIONS.map(a => <th key={a} style={{ textAlign: 'center' }}>{t('act_' + a)}</th>)}</tr>
        </thead>
        <tbody>
          {features.map(f => (
            <tr key={f}>
              <td><strong>{t('feat_' + f)}</strong></td>
              {ACTIONS.map(a => (
                <td key={a} style={{ textAlign: 'center' }}>
                  {(data.features[f] || []).includes(a) ? (
                    <input type="checkbox" style={{ width: 17, height: 17 }}
                      checked={!!((allowed[role] || {})[f + '.' + a])}
                      onChange={() => toggle(f, a)} />
                  ) : <span style={{ color: 'var(--muted)' }}>—</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// owner-only restore: uploads a .db backup. The server validates it, takes a safety copy
// of the current data first, and replaces everything in one transaction (failure = no change).
function RestoreBackup({ onDone }) {
  const { t } = useLang();
  const { showToast } = useApp();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);
  const restore = async () => {
    if (!file || busy) return;
    setBusy(true);
    try {
      // v2.59: الأول الأرقام (dry_run) وتأكيد بيها، والنسخة الأقدم محتاجة موافقة صريحة تانية
      const pd = await api.postRaw('/backup/restore?dry_run=1', file);
      if (!confirm(`${pd.message}\n\n${t('restoreConfirm')}`)) { setBusy(false); return; }
      if (pd.older && !confirm('تحذير: النسخة دي أقدم من القاعدة الحالية وهتمسح طلبات أحدث منها. متأكد إنك عايز ترجّع نسخة أقدم؟ (هتتاخد نسخة أمان قبلها)')) { setBusy(false); return; }
      const res = await api.postRaw('/backup/restore' + (pd.older ? '?allow_older=yes' : ''), file);
      showToast(`${t('restoreDone')} (${res.restored_tables}) — ${t('restoreSafety')}: ${res.safety_backup}`);
      setFile(null);
      onDone && onDone();
    } catch (e) {
      showToast(e.message, true);
    } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ padding: 12, marginTop: 12 }}>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '0 0 8px' }}>{t('restoreHint')}</p>
      <div className="field">
        <label className="btn btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: busy ? 'default' : 'pointer', margin: 0 }}>
          <span>{t('chooseFile')}</span>
          <input type="file" accept=".db,application/octet-stream" onChange={e => setFile(e.target.files?.[0] || null)} disabled={busy}
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} />
        </label>
        <span style={{ marginInlineStart: 10, color: file ? 'inherit' : 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{file ? file.name : t('noFileChosen')}</span>
      </div>
      <button className="btn btn-ghost" style={{ width: '100%' }} disabled={!file || busy} onClick={restore}>{t('restoreBackup')}</button>
    </div>
  );
}

// owner-only go-live readiness: live status of the pre-real-use checklist (coordinator).
function GoLiveChecklist() {
  const { t } = useLang();
  const [data, setData] = useState(null);
  useEffect(() => { api.get('/go-live').then(setData).catch(() => {}); }, []);
  if (!data) return null;
  return (
    <div className="card" style={{ padding: 14, marginTop: 22 }}>
      <h3 style={{ margin: '0 0 4px', fontWeight: 800 }}>{t('goLiveTitle')}</h3>
      <p className="page-sub" style={{ marginBottom: 10 }}>{t('goLiveHint')}</p>
      {data.items.map(it => (
        <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
          <Badge tone={it.ok ? 'green' : 'red'}>{it.ok ? '✓' : '✗'}</Badge>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 'var(--fh-fs-15)' }}>{t('gl_' + it.id)}</div>
            <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{it.detail}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

// manager view of problem reports (report-a-problem); resolve marks them handled.
function FeedbackList() {
  const { t } = useLang();
  const [rows, setRows] = useState(null);
  const load = () => api.get('/feedback').then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  if (!rows) return null;
  const mark = async (id) => { try { await api.post(`/feedback/${id}/resolve`, {}); load(); } catch (e) { /* toast-free */ } };
  return (
    <div className="card" style={{ padding: 14, marginTop: 22 }}>
      <h3 style={{ margin: '0 0 8px', fontWeight: 800 }}>{t('feedbackList')}</h3>
      {rows.length === 0 && <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-15)' }}>{t('feedbackEmpty')}</p>}
      {rows.map(r => (
        <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
          <Badge tone={r.status === 'resolved' ? 'green' : 'amber'}>{r.status === 'resolved' ? t('feedbackResolved') : t('feedbackNew')}</Badge>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 'var(--fh-fs-15)' }}>{r.message}</div>
            <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{r.user_name} · {r.branch} · {r.screen} · {r.created_at}{r.app_version ? ` · v${r.app_version}` : ''}</div>
          </div>
          {r.status !== 'resolved' && <button className="btn btn-ghost btn-sm" onClick={() => mark(r.id)}>{t('resolve')}</button>}
        </div>
      ))}
    </div>
  );
}

// branch binding picker: no selection = unrestricted (all branches)
function FloorCheckboxes({ selected, onChange }) {
  const { t } = useLang();
  const [floors, setFloors] = useState([]);
  useEffect(() => { api.get('/floors?all=1').then(setFloors).catch(() => {}); }, []);
  const toggle = (id) => onChange(selected.includes(id) ? selected.filter(f => f !== id) : [...selected, id]);
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '0 0 4px' }}>{t('allowedFloorsHint')}</p>
      {(floors || []).map(fl => (
        <label key={fl.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 'var(--fh-fs-15)', opacity: fl.active ? 1 : 0.5 }}>
          <input type="checkbox" style={{ width: 17, height: 17 }} checked={selected.includes(fl.id)} onChange={() => toggle(fl.id)} />
          {fl.name}
        </label>
      ))}
      <div style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)' }}>{selected.length === 0 ? `→ ${t('allFloors')}` : ''}</div>
    </div>
  );
}

function BranchCheckboxes({ selected, onChange }) {
  const { t } = useLang();
  const [branches, setBranches] = useState([]);
  useEffect(() => { api.get('/branches/all').then(setBranches).catch(() => api.get('/branches').then(setBranches).catch(() => {})); }, []);
  const toggle = (code) => onChange(selected.includes(code) ? selected.filter(c => c !== code) : [...selected, code]);
  return (
    <div className="field">
      <p className="hint" style={{ marginBottom: 8 }}>{t('allowedBranchesHint')}</p>
      <div className="br-chips" role="group" aria-label={t('allowedBranches')} data-testid="branch-chips">
        <button type="button" className="br-chip" aria-pressed={selected.length === 0} onClick={() => onChange([])}>{t('allBranches')}</button>
        {(branches || []).map(b => (
          <button type="button" key={b.code} className="br-chip" aria-pressed={selected.includes(b.code)}
            disabled={b.visible === 0} title={b.visible === 0 ? 'فرع مقفول' : b.code} onClick={() => toggle(b.code)}>{b.name_ar}</button>
        ))}
      </div>
    </div>
  );
}

function DemoClear({ showToast }) {
  const [st, setSt] = useState(null);
  const [txt, setTxt] = useState('');
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false); // v3.81: تأكيد جوه التطبيق قبل المسح، بالأرقام
  const load = () => api.get('/demo/status').then(setSt).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!st) return null;
  const total = Object.values(st.counts || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const go = async () => {
    setAsk(false); setBusy(true);
    try {
      const r = await api.post('/demo/clear', { confirm: txt });
      // v3.81: النتيجة بالأرقام من رد السيرفر — مش «تم» من غير دليل
      const rm = (r && r.removed) || {};
      const sum = Object.values(rm).reduce((a, b) => a + (Number(b) || 0), 0);
      const parts = Object.entries(rm).map(([k, v]) => `${k} ${v}`).join(' · ');
      showToast(`اتشال ${sum} سجل${parts ? ' (' + parts + ')' : ''}${r && r.partial ? ' — والباقي حقيقي اتساب' : ''}`);
      setTxt(''); load(); return r;
    }
    catch (e) { showToast(e.message || 'تعذّر المسح', true); }
    finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ padding: 14, marginTop: 22, borderColor: '#d9b8b0' }}>
      <h3 style={{ margin: '0 0 6px' }}>مسح البيانات التجريبية</h3>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '0 0 8px' }}>بيمسح الفواتير والورديات والعملاء التجريبيين. بيفضل: {st.keeps}. بياخد نسخة احتياطية قبل المسح.</p>
      {st.blocked ? <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{st.blocked_reason}</p> : (
        <>
          <p style={{ fontSize: 'var(--fh-fs-13)', margin: '0 0 6px' }}>عدد السجلات التجريبية الحالية: <b>{total}</b></p>
          <div className="field"><label>اكتب: {st.phrase}</label><input value={txt} onChange={e => setTxt(e.target.value)} /></div>
          <button className="btn btn-danger" style={{ width: '100%' }} data-testid="demo-clear-open" disabled={busy || txt.trim() !== st.phrase} onClick={() => setAsk(true)}>مسح</button>
          {ask && <Confirm testid="demo-clear-confirm" title="مسح بيانات العرض" tone="danger" busy={busy}
            message={`هيتشال ${total} سجل عرض من القاعدة (${Object.entries(st.counts || {}).map(([k, v]) => k + ' ' + v).join(' · ') || '—'}).

هيفضل: ${st.keeps}.
هيتاخد نسخة احتياطية قبل المسح، والمسح نفسه بيحصل على السيرفر مش في الواجهة.`}
            confirmLabel="أيوه، امسح" onConfirm={go} onCancel={() => setAsk(false)} />}
        </>
      )}
    </div>
  );
}
