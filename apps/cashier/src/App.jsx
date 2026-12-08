import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useLang } from './i18n.jsx';
import { api, getOutbox, syncOutbox } from './api.js';
import { Modal } from './components.jsx';
import Icon from './Icon.jsx';
import CallBell from './CallBell.jsx';
import TableQr from './screens/TableQr.jsx';
import POS from './screens/POS.jsx';
import Bills from './screens/Bills.jsx';
import Purchases from './screens/Purchases.jsx';
import Tables from './screens/Tables.jsx';
import Kitchen from './screens/Kitchen.jsx';
import Inventory from './screens/Inventory.jsx';
import Customers from './screens/Customers.jsx';
import Delivery from './screens/Delivery.jsx';
import Reports from './screens/Reports.jsx';
import Shifts from './screens/Shifts.jsx';
import Settings from './screens/Settings.jsx';
import Guide from './screens/Guide.jsx';
import Audit from './screens/Audit.jsx';
import Vault from './screens/Vault.jsx';
import SyncEvents from './screens/SyncEvents.jsx';
import DailyPrices from './screens/DailyPrices.jsx';
import Home from './screens/Home.jsx';
import Assistant from './components/Assistant.jsx';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

function Logo() {
  const st = { borderRadius: 'var(--fh-r-btn)', objectFit: 'cover' };
  return <>
    <img className="brand-logo logo-day" src="/logo.png" alt="نور البحر" style={st} />
    <img className="brand-logo logo-night" src="/logo-night.png" alt="نور البحر" style={st} />
  </>;
}

const THEME_TITLE = { light: 'Light | فاتح', medium: 'Medium | متوسط', dark: 'Dark | داكن' }; // three modes: light, medium (dark-green), dark
const FLAG_AR = `<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="#fff"/><rect width="40" height="13.3" fill="#CE1126"/><rect y="13.3" width="40" height="13.4" fill="#fff"/><rect y="26.7" width="40" height="13.3" fill="#000"/><circle cx="20" cy="20" r="4.2" fill="#C9A227"/></svg>`;
const FLAG_EN = `<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="#012169"/><path d="M0 0l40 40M40 0L0 40" stroke="#fff" stroke-width="8"/><path d="M0 0l40 40M40 0L0 40" stroke="#C8102E" stroke-width="4"/><path d="M20 0v40M0 20h40" stroke="#fff" stroke-width="13"/><path d="M20 0v40M0 20h40" stroke="#C8102E" stroke-width="8"/></svg>`;

export default function App() {
  const { t, lang, setLang } = useLang();
  const [screen, setScreen] = useState('home');
  const [drawer, setDrawer] = useState(false); // phones: ☰ opens a side drawer with every screen
  const [settings, setSettings] = useState({});
  const [shift, setShift] = useState(null);
  const [lowStock, setLowStock] = useState([]);
  const [navIntent, setNavIntent] = useState(null);
  const [toast, setToast] = useState(null);
  const [shiftModal, setShiftModal] = useState(false);
  const [outboxCount, setOutboxCount] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('fh-theme') || (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    } catch { return 'dark'; }
  });
  useEffect(() => {
    // v2.41: اللافتة ظاهرة طول ما فيه بيانات عرض فعلية في القاعدة، وبتتشال أول ما المسح يتم
    const demoNow = settings.demo_mode !== '0' || Number(settings.demo_data || 0) > 0;
    document.documentElement.dataset.demo = demoNow ? 'on' : 'off';
  }, [settings.demo_mode, settings.demo_data]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('fh-theme', theme); } catch {}
  }, [theme]);
  const [user, setUser] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('fh-user')); } catch { return null; }
  });
  const [features, setFeatures] = useState(null); // key -> enabled, from /features (null while loading = everything on)
  const refreshFeatures = useCallback(() => api.get('/features').then(d => setFeatures(Object.fromEntries((d.features || []).map(f => [f.key, f.enabled])))).catch(() => {}), []);
  const featOn = (k) => !features || features[k] !== false;
  const [perms, setPerms] = useState(null); // feature -> {action:1} from /permissions/me
  const [needsSetup, setNeedsSetup] = useState(null); // null = لسه بنسأل السيرفر
  useEffect(() => {
    // v3.71: شاشة «أول تشغيل» للمالك بس — أي حساب تاني يتوجّه لرسالة «كلّم المالك»
    api.get('/setup/status').then(d => {
      let role = '';
      try { role = JSON.parse(sessionStorage.getItem('fh-user') || '{}').role || ''; } catch (e) { role = ''; }
      setNeedsSetup(!!d.needs_setup && (!role || role === 'owner'));
    }).catch(() => setNeedsSetup(false));
  }, []);
  const [profileOpen, setProfileOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // v2.51: لو داخل من الهب (جلسة موحّدة) بندخل على طول من غير ما يكتب يوزر وباسورد تاني
  useEffect(() => {
    if (user) return;
    let gone = false;
    api.post('/auth/sso', {}).then((u) => { if (!gone && u && u.token) login(u); }).catch(() => {});
    return () => { gone = true; };
  }, [user]);

  const login = (u) => { sessionStorage.setItem('fh-user', JSON.stringify(u)); setUser(u); };
  const logout = () => { api.post('/auth/logout', {}).catch(() => { }); sessionStorage.removeItem('fh-user'); setUser(null); };

  const showToast = useCallback((msg, isError = false) => {
    const id = Date.now();
    setToast({ msg, isError, id });
    // v3.73: الخطأ بيفضل على الشاشة لحد ما المستخدم يقفله — رسالة بتختفي في ثانيتين
    // معناها إن اللي مشافهاش مابقاش يعرف ليه العملية اترفضت. النجاح بيفضل زي ما هو.
    if (!isError) setTimeout(() => setToast((cur) => (cur && cur.id === id ? null : cur)), 2600);
  }, []);

  const refreshSettings = useCallback(async () => {
    try { setSettings(await api.get('/settings')); } catch (e) { /* offline tolerance: keep old */ }
  }, []);

  const refreshShift = useCallback(async () => {
    try { setShift(await api.get('/shifts/current')); } catch (e) { }
  }, []);

  // set after canView is defined below; lets the stock poll skip roles without inventory access
  const canViewRef = useRef(null);
  const refreshLowStock = useCallback(async () => {
    if (canViewRef.current && !canViewRef.current('inventory')) { setLowStock([]); return; }
    try { setLowStock(await api.get('/inventory/low-stock')); } catch (e) { }
  }, []);

  const refreshOutbox = useCallback(() => setOutboxCount(getOutbox().length), []);

  useEffect(() => {
    if (!user) return;
    refreshSettings(); refreshShift(); refreshLowStock(); refreshOutbox();
    setPerms(null); refreshFeatures();
    api.get('/permissions/me').then(d => { setPerms(d.perms || {}); window.__fhOrderTypes = Array.isArray(d.order_types) && d.order_types.length ? d.order_types : null; }).catch(() => { setPerms({}); window.__fhOrderTypes = null; });
    const iv = setInterval(refreshLowStock, 60000);
    const goOnline = async () => {
      setOnline(true);
      const res = await syncOutbox();
      refreshOutbox();
      if (res.synced > 0) showToast(`${res.synced} ${t('syncedBills')}`);
    };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    if (navigator.onLine && getOutbox().length > 0) goOnline();
    return () => { clearInterval(iv); window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline); };
  }, [user]);



  const businessType = settings.business_type || 'mixed';
  const showRestaurant = businessType === 'restaurant' || businessType === 'mixed';
  const isManager = !!user && user.role !== 'cashier';

  // nav gating: every screen maps to a feature; view permission comes from the
  // owner-editable role matrix (/permissions/me). While it loads, fall back to the old manager gate.
  const canView = (feat) => {
    if (!user) return false;
    if (feat === 'guide') return true; // the guide is documentation; every role may read it
    if (user.role === 'owner') return true;
    if (!perms) return isManager;
    return !!(perms[feat] && perms[feat].view);
  };
  canViewRef.current = canView;
  const allNav = [
    { id: 'home', icon: 'store', label: t('home'), feat: 'pos' },
    { id: 'pos', icon: 'receipt', label: t('pos'), feat: 'pos' },
    { id: 'bills', icon: 'note', label: t('bills'), feat: 'bills' },
    ...(showRestaurant ? [
      { id: 'tables', icon: 'table', label: t('tables'), feat: 'tables' },
      { id: 'kitchen', icon: 'kitchen', label: t('kitchen'), feat: 'kitchen' },
      ...(isManager ? [{ id: 'tableqr', icon: 'grid', label: lang === 'ar' ? 'كود الطاولة' : 'Table QR', feat: 'tables' }] : [])
    ] : []),
    { id: 'delivery', icon: 'truck', label: t('deliveryBoard'), feat: 'delivery' },
    { id: 'vault', icon: 'wallet', label: t('vault'), feat: 'vault' },
    { id: 'dailyprices', icon: 'tag', label: t('dailyPrices'), feat: 'dailyprices' },
    { id: 'customers', icon: 'users', label: t('customers'), feat: 'customers' },
    { id: 'reports', icon: 'chart', label: t('reports'), feat: 'reports' },
    { id: 'shifts', icon: 'clock', label: t('shifts'), feat: 'shifts' },
    { id: 'sync', icon: 'sync', label: t('syncEvents'), feat: 'sync' },
    { id: 'audit', icon: 'note', label: t('auditLog'), feat: 'audit' },
    { id: 'settings', icon: 'gear', label: t('settings'), feat: 'settings' },
    { id: 'guide', icon: 'note', label: t('guideTitle'), feat: 'guide' }
  ];
  const crowded = screen === 'pos' || screen === 'tpos' || screen === 'tables'; // these headers have no free corner: toggles stay in the rail
  const NAV_FEATURE = { delivery: 'delivery', tables: 'tables', tableqr: 'tables', kitchen: 'kitchen', vault: 'vault', dailyprices: 'daily_prices' };
  const NAV_GROUP = {home: lang === 'ar' ? 'الوردية' : 'Shift', shifts: lang === 'ar' ? 'الوردية' : 'Shift', vault: lang === 'ar' ? 'الوردية' : 'Shift',
    pos: lang === 'ar' ? 'البيع' : 'Selling', bills: lang === 'ar' ? 'البيع' : 'Selling', tables: lang === 'ar' ? 'البيع' : 'Selling', tableqr: lang === 'ar' ? 'البيع' : 'Selling', delivery: lang === 'ar' ? 'البيع' : 'Selling',
    kitchen: lang === 'ar' ? 'البيع' : 'Selling',
    reports: lang === 'ar' ? 'الإدارة' : 'Manage', customers: lang === 'ar' ? 'الإدارة' : 'Manage', dailyprices: lang === 'ar' ? 'الإدارة' : 'Manage', audit: lang === 'ar' ? 'الإدارة' : 'Manage', sync: lang === 'ar' ? 'الإدارة' : 'Manage', settings: lang === 'ar' ? 'الإدارة' : 'Manage', guide: lang === 'ar' ? 'الإدارة' : 'Manage'};
  // v3.47: شاشة التحصيلات تظهر للكاشير بصلاحية collections:view (ورديته بس)
  const navItems = allNav.filter(i => (i.id === 'vault' ? (canView('vault') || canView('collections')) : canView(i.feat)) && featOn(NAV_FEATURE[i.id] || 'pos'));
  const __gk = {home:0, shifts:0, vault:0, pos:1, bills:1, tables:1, tableqr:1, delivery:1, kitchen:1, reports:3, customers:3, dailyprices:3, audit:3, sync:3, settings:3, guide:3};
  navItems.sort((a, b) => (__gk[a.id] === undefined ? 9 : __gk[a.id]) - (__gk[b.id] === undefined ? 9 : __gk[b.id]));
  const shiftHours = shift ? Math.max(0, (Date.now() - new Date((shift.opened_at || '').replace(' ', 'T'))) / 3600000) : 0;
  const ctx = { settings, refreshSettings, shift, refreshShift, lowStock, refreshLowStock, navIntent, setNavIntent, showToast, businessType, outboxCount, refreshOutbox, online, user, isManager, canView, perms, featOn, refreshFeatures, setScreen, logout, openShiftModal: () => setShiftModal(true) };

  if (needsSetup) return <Setup onDone={() => setNeedsSetup(false)} />;
  if (!user) return <Login onLogin={login} />;

  return (
    <AppCtx.Provider value={ctx}>
      <div className="shell">
        <button className="m-burger" aria-label={lang === 'ar' ? 'القائمة' : 'Menu'} aria-expanded={drawer} onClick={() => setDrawer(true)}><span /><span /><span /></button>
        {drawer && <div className="drawer-backdrop" onClick={() => setDrawer(false)} />}
        <aside className={`sidebar${drawer ? ' drawer-open' : ''}`}>
          <button className="drawer-close" aria-label={lang === 'ar' ? 'قفل' : 'Close'} onClick={() => setDrawer(false)}>✕</button>
          <div className="brand"><Logo /><span className="brand-name">{t('appName')}</span></div>
          <div className="brand-tag">{t('appTag')}</div>
          <nav className="nav">
            {navItems.map((item, __i) => {
              const __g = NAV_GROUP[item.id] || '';
              const __p = __i > 0 ? (NAV_GROUP[navItems[__i - 1].id] || '') : '';
              return (<React.Fragment key={item.id}>
              {__g && __g !== __p ? <div className="nav-grp">{__g}</div> : null}
              <button
                title={item.label} aria-label={item.label}
                className={`nav-btn${screen === item.id || (item.id === 'tables' && screen === 'tpos') ? ' active' : ''}`}
                onClick={() => { setScreen(item.id); setDrawer(false); }}>
                <span className="nav-icon"><Icon name={item.icon} size={19} /></span>
                <span className="nav-label">{item.label}</span>
                {item.badge ? <span className="nav-badge" title={t('lowOnly')} onClick={(e) => { e.stopPropagation(); setScreen(item.id); setNavIntent('lowOnly'); }}>{item.badge}</span> : null}
              </button>
            </React.Fragment>); })}
          </nav>
          <div className="sidebar-foot">
            {(!online || outboxCount > 0) && (
              <div className="shift-pill" style={{ background: 'rgba(217,119,6,.18)' }}>
                <Icon name="warn" size={15} className="pill-ic" style={{ color: 'var(--accent)' }} />
                <span className="shift-text">{!online ? t('offline') : ''} {outboxCount > 0 ? `${outboxCount} ${t('pendingSync')}` : ''}</span>
              </div>
            )}
            <div className="shift-pill" title={shift ? `${t('shiftOpen')} · ${shift.cashier_name}` : t('noShift')} onClick={() => setScreen('shifts')} style={{ cursor: 'pointer', ...(shift && shiftHours >= 12 ? { background: 'rgba(217,119,6,.18)' } : {}) }}>
              <Icon name="clock" size={15} className="pill-ic" style={{ color: shift ? 'var(--shift-on)' : 'var(--accent)' }} />
              <span className="shift-text">{shift ? `${t('shiftOpen')} · ${shift.cashier_name}${shiftHours >= 12 ? ` · ${Math.floor(shiftHours)}${t('hoursShort')}` : ''}` : t('noShift')}</span>
            </div>
            <div className="shift-pill" title={`${t('branch')}: ${user.branch_name || user.branch}`} style={{ background: 'rgba(232,180,41,.14)' }}>
              <Icon name="store" size={15} className="pill-ic" style={{ color: '#E8B429' }} />
              <span className="shift-text">{t('branch')}: {user.branch_name || user.branch}</span>
            </div>
            <div className="shift-pill foot-user" title={`${user.name} · ${t(user.role)}`} style={{ justifyContent: 'space-between' }}>
              <span className="shift-text" style={{ cursor: 'pointer', textDecoration: 'underline' }} title={t('myProfile')} onClick={() => setProfileOpen(true)}>{user.name} · {t(user.role)}</span>
              <button style={{ color: 'currentColor', opacity: .75, fontSize: 'var(--fh-fs-13)', textDecoration: 'underline' }} onClick={logout}>{t('logout')}</button>
            </div>
            <button className="lang-toggle rail-only" title={`${t('myProfile')}: ${user.name}`} onClick={() => setProfileOpen(true)}><Icon name="user" size={17} /><span className="ft-label">{t('myProfile')}</span></button>
            <button className="lang-toggle rail-only" title={t('logout')} onClick={logout}><Icon name="logout" size={17} /><span className="ft-label">{t('logout')}</span></button>
            <button className="lang-toggle foot-btn" title={t('reportProblem')} onClick={() => setFeedbackOpen(true)}><Icon name="warn" size={16} /><span className="ft-label">{t('reportProblem')}</span></button>
          </div>
        </aside>
        <main className={`main${crowded ? " crowded" : ""}`}>
          {/* v3.92: ترويسة واحدة ثابتة — اللوجو + اسم المنظومة + اسم المستخدم في سطر واحد (shared/fh-tokens.css) */}
          <header className="fh-head">
            <img className="fh-head-logo" src="/logo.png" alt="" />
            <span className="fh-head-suite">نور البحر</span>
            <div id="app-user-line" className="app-user-line fh-identity-chip" data-app-name={t('appName')}>{'كاشير'} — {user.name}</div>
            <div className="top-tools fh-corner-c">
{showRestaurant ? <CallBell className="tt-btn" showToast={showToast} /> : <button className="lang-toggle tt-btn bell-btn" title={t('lowOnly')} aria-label={t('lowOnly')} onClick={() => setScreen('home')}><svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6z" /><path d="M10 19a2 2 0 0 0 4 0" /></svg>{lowStock.length > 0 && <span className="bell-badge">{lowStock.length}</span>}</button>}
<span className="top-branch" title={`${t('branch')}: ${user.branch_name || user.branch}`}><Icon name="store" size={20} /><span>{user.branch_name || user.branch}</span></span>
{featOn('assistant') && <button className="lang-toggle tt-btn" data-fh-assist="1" title="المساعد الذكي" aria-label="المساعد الذكي" onClick={() => { try { window.dispatchEvent(new Event('fh-assist')); } catch (e) {} }}>
              <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 3l1.6 4.1 4.1 1.6-4.1 1.6L11 14.4 9.4 10.3 5.3 8.7l4.1-1.6z" /><path d="M17.5 14l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" /></svg>
            </button>}
<button className="lang-toggle theme-toggle tt-btn" title={THEME_TITLE[theme]} aria-label={THEME_TITLE[theme]} onClick={() => { const nx = theme === 'light' ? 'medium' : theme === 'medium' ? 'dark' : 'light'; setTheme(nx); try { window.FHUI && window.FHUI.setMode(nx); } catch {} }}>
              {theme === 'medium'
                ? <svg viewBox="0 0 24 24" width={17} height={17} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 18a6 6 0 0 0 0-12v12z" /></svg>
                : <Icon name={theme === 'dark' ? 'moon' : 'sun'} size={17} />}
            </button>
<button className="lang-toggle tt-btn flag-btn" title={t('language')} aria-label={t('language')} onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'AR' : 'EN'}</button>
            </div>
          </header>
          {!navItems.some(n => n.id === screen) && !(screen === 'tpos' && navItems.some(n => n.id === 'tables')) && <Home />}
          {screen === 'home' && <Home />}
          {screen === 'pos' && <POS />}
          {screen === 'tpos' && showRestaurant && <POS hall />}
          {screen === 'bills' && <Bills />}
          {screen === 'tables' && showRestaurant && <Tables />}
          {screen === 'tableqr' && showRestaurant && isManager && <TableQr />}
          {screen === 'kitchen' && showRestaurant && <Kitchen />}
          {screen === 'vault' && <Vault />}
          {screen === 'dailyprices' && isManager && <DailyPrices />}
          {screen === 'sync' && isManager && <SyncEvents />}
          {screen === 'customers' && <Customers />}
          {screen === 'delivery' && <Delivery />}
          {screen === 'reports' && <Reports />}
      {(screen === 'inventory' || screen === 'purchases') && (
        <div className="page" style={{ maxWidth: 480 }}>
          <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--muted)', fontSize: 'var(--fh-fs-15)' }}>{t('stockInCostApp')}</div>
        </div>
      )}
          {screen === 'shifts' && <Shifts onOpenShift={() => setShiftModal(true)} />}
          {screen === 'audit' && <Audit />}
          {screen === 'settings' && <Settings />}
          {screen === 'guide' && <Guide />}
        </main>
      </div>

      {featOn('assistant') && <Assistant />}
      {shiftModal && <ShiftModal onClose={() => setShiftModal(false)} />}
      {profileOpen && <ProfileModal onClose={() => setProfileOpen(false)} />}
      {feedbackOpen && <FeedbackModal screen={screen} onClose={() => setFeedbackOpen(false)} />}
      {toast && <div className={`toast${toast.isError ? ' error toast-sticky' : ''}`} key={toast.id} role={toast.isError ? 'alert' : undefined}>{toast.msg}{toast.isError && <button className="toast-x" onClick={() => setToast(null)} aria-label="قفل الرسالة">×</button>}</div>}
    </AppCtx.Provider>
  );
}


function ProfileModal({ onClose }) {
  const { t } = useLang();
  const { user, showToast } = useApp();
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const [nw2, setNw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async () => {
    if (nw !== nw2) { setErr(t('passwordsNoMatch')); return; }
    setBusy(true); setErr('');
    try {
      await api.post('/auth/change-password', { current: cur, next: nw });
      showToast(t('passwordChanged'));
      onClose();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <Modal title={t('myProfile')} onClose={onClose}>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginTop: 0 }}>{user.name} · {t(user.role)}{user.username ? ` · @${user.username}` : ''}</p>
      {user.username ? (
        <>
          <div className="field"><label>{t('currentPassword')}</label>
            <input type="password" autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} /></div>
          <div className="field"><label>{t('newPassword')}</label>
            <input type="password" autoComplete="new-password" value={nw} onChange={e => setNw(e.target.value)} /></div>
          <div className="field"><label>{t('confirmPassword')}</label>
            <input type="password" autoComplete="new-password" value={nw2} onChange={e => setNw2(e.target.value)} /></div>
          {err && <div style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 10, fontSize: 'var(--fh-fs-15)' }}>{err}</div>}
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !cur || nw.length < 6 || !nw2} onClick={submit}>{t('changePassword')}</button>
        </>
      ) : (
        <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{t('loginWithPin')}</p>
      )}
    </Modal>
  );
}

function Login({ onLogin }) {
  const { t } = useLang();
  const [mode, setMode] = useState('pin');
  const [branches, setBranches] = useState([]);
  const [branch, setBranch] = useState(() => { try { return localStorage.getItem('fh-branch') || ''; } catch (e) { return ''; } });
  const [pinUser, setPinUser] = useState('');
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pending, setPending] = useState(null);

  // No public staff list (Nov 29): the person types a username. The server refuses a branch the account is not bound to.
  const visibleBranches = branches;
  useEffect(() => {
    api.get('/branches').then(bs => {
      setBranches(bs);
      if (!bs.some(b => b.code === branch)) setBranch(bs[0]?.code || '');
    }).catch(() => { });
  }, []);

  const finish = (u) => {
    if (u.must_change_password) { setPending(u); return; }
    try { localStorage.setItem('fh-branch', branch); } catch (e) { }
    onLogin(u);
  };

  const submit = async (pinVal) => {
    try {
      const u = await api.post('/auth/login', { username: pinUser.trim(), pin: pinVal, branch });
      finish(u);
    } catch (e) {
      setErr(e.message || t('wrongPin'));
      setPin('');
      setTimeout(() => setErr(''), 2000);
    }
  };

  const press = (d) => {
    if (!pinUser.trim()) { setErr(t('username')); setTimeout(() => setErr(''), 2000); return; }
    const next = (pin + d).slice(0, 4);
    setPin(next);
    if (next.length === 4) submit(next);
  };

  const userLogin = async () => {
    setBusy(true); setErr('');
    try { finish(await api.post('/auth/login', { username: username.trim(), password, branch })); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };

  if (pending) return <ForceChangePassword pending={pending} onDone={onLogin} />;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)' }}>
      <div style={{ background: 'var(--surface)', borderRadius: 'var(--fh-r-card)', boxShadow: 'var(--fh-shadow)', border: '1.5px solid var(--line)', padding: 32, width: 380, textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Logo /></div>
        <h1 style={{ fontSize: 'var(--fh-fs-20)', fontWeight: 800 }}>{t('appName')}</h1>
        <p style={{ color: 'var(--muted)', marginBottom: 14, fontSize: 'var(--fh-fs-15)' }}>{t('login')}</p>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button className={`pay-method${mode === 'pin' ? ' active' : ''}`} style={{ flex: 1, fontSize: 'var(--fh-fs-13)' }} onClick={() => { setMode('pin'); setErr(''); }}>{t('loginWithPin')}</button>
          <button className={`pay-method${mode === 'user' ? ' active' : ''}`} style={{ flex: 1, fontSize: 'var(--fh-fs-13)' }} onClick={() => { setMode('user'); setErr(''); }}>{t('loginWithUser')}</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14, minHeight: 96 }}>{/* reserved so late branch data does not shift the card (CLS fix) */}
          {visibleBranches.map(b => (
            <button key={b.code} className={`pay-method${branch === b.code ? ' active' : ''}`} style={{ padding: '10px 6px', fontSize: 'var(--fh-fs-15)' }}
              onClick={() => setBranch(b.code)}>
              {b.name_ar}
            </button>
          ))}
        </div>
        {mode === 'pin' ? (
          <>
            <div className="field" style={{ textAlign: 'start' }}><label>{t('username')}</label>
              <input aria-label={t('username')} autoComplete="username" autoCapitalize="none" value={pinUser} onChange={e => setPinUser(e.target.value)} /></div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginBottom: 16 }}>
              {[0, 1, 2, 3].map(i => (
                <span key={i} style={{ width: 16, height: 16, borderRadius: 'var(--fh-r-card)', border: '2px solid ' + (err ? 'var(--danger)' : 'var(--primary)'), background: pin.length > i ? (err ? 'var(--danger)' : 'var(--primary)') : 'transparent', transition: 'all .12s' }} />
              ))}
            </div>
            {err && <div style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 10, fontSize: 'var(--fh-fs-15)' }}>{err}</div>}
            <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginBottom: 12 }}>{t('forgotPinHint')}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((d, i) => (
                d === '' ? <span key={i} /> :
                  <button key={i} aria-label={d === '⌫' ? 'backspace' : d}
                    style={{ padding: '14px 0', background: 'var(--bg)', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)', fontWeight: 800, fontSize: 'var(--fh-fs-20)' }}
                    onClick={() => d === '⌫' ? setPin(p => p.slice(0, -1)) : press(d)}>
                    {d === '⌫' ? <Icon name="backspace" size={20} /> : d}
                  </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="field" style={{ textAlign: 'start' }}><label>{t('username')}</label>
              <input aria-label={t('username')} autoComplete="username" value={username} onChange={e => setUsername(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && userLogin()} /></div>
            <div className="field" style={{ textAlign: 'start' }}><label>{t('password')}</label>
              <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && userLogin()} /></div>
            {err && <div style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 10, fontSize: 'var(--fh-fs-15)' }}>{err}</div>}
            <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !username.trim() || !password}
              onClick={userLogin}>{busy ? t('loading') : t('login')}</button>
          </>
        )}
      </div>
    </div>
  );
}

function ForceChangePassword({ pending, onDone }) {
  const { t } = useLang();
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const [nw2, setNw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async () => {
    if (nw !== nw2) { setErr(t('passwordsNoMatch')); return; }
    setBusy(true); setErr('');
    try {
      // the pending login already holds a valid token; park it so the change call authenticates
      sessionStorage.setItem('fh-user', JSON.stringify(pending));
      await api.post('/auth/change-password', { current: cur, next: nw });
      onDone({ ...pending, must_change_password: false });
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)' }}>
      <div style={{ background: 'var(--surface)', borderRadius: 'var(--fh-r-card)', boxShadow: 'var(--fh-shadow)', border: '1.5px solid var(--line)', padding: 32, width: 380, textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Logo /></div>
        <h1 style={{ fontSize: 'var(--fh-fs-20)', fontWeight: 800 }}>{t('changePassword')}</h1>
        <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginBottom: 14 }}>{t('mustChangeMsg')}</p>
        <div className="field" style={{ textAlign: 'start' }}><label>{t('currentPassword')}</label>
          <input type="password" autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} /></div>
        <div className="field" style={{ textAlign: 'start' }}><label>{t('newPassword')}</label>
          <input type="password" autoComplete="new-password" value={nw} onChange={e => setNw(e.target.value)} /></div>
        <div className="field" style={{ textAlign: 'start' }}><label>{t('confirmPassword')}</label>
          <input type="password" autoComplete="new-password" value={nw2} onChange={e => setNw2(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && submit()} /></div>
        {err && <div style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 10, fontSize: 'var(--fh-fs-15)' }}>{err}</div>}
        <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !cur || nw.length < 6 || !nw2}
          onClick={submit}>{busy ? t('loading') : t('save')}</button>
      </div>
    </div>
  );
}

export function ShiftModal({ onClose }) {
  const { t, fmtMoney } = useLang();
  const { shift, refreshShift, showToast } = useApp();
  const { user } = useApp();
  const [cashier, setCashier] = useState(user?.name || '');
  const [opening, setOpening] = useState('');
  const [closing, setClosing] = useState('');
  const [noCount, setNoCount] = useState(false); // v3.72: «مفيش عدّ» بتأكيد صريح — غير كده القفل معطّل
  const [counts, setCounts] = useState({});
  const [suggested, setSuggested] = useState(null);
  const DENOMS = [200, 100, 50, 20, 10, 5, 1, 0.5, 0.25];
  const countedTotal = DENOMS.reduce((sum, d) => sum + d * (Number(counts[d]) || 0), 0);

  useEffect(() => {
    if (shift) return;
    api.get('/shifts/suggested-opening').then(r => {
      if (r && r.suggested_opening != null) {
        setSuggested(r.suggested_opening);
        setOpening(prev => prev === '' ? String(r.suggested_opening) : prev);
      }
    }).catch(() => {});
  }, [shift]);

  const open = async () => {
    if (!cashier.trim()) return showToast(t('cashierName'), true);
    try {
      await api.post('/shifts/open', { cashier_name: cashier.trim(), opening_cash: Number(opening) || 0 });
      await refreshShift();
      showToast(t('shiftOpen'));
      onClose();
    } catch (e) { showToast(e.message, true); }
  };

  const closeShift = async () => {
    try {
      const s = await api.post('/shifts/close', { closing_cash: closing === '' ? null : Number(closing), no_count: noCount });
      await refreshShift();
      showToast(`${t('expectedCash')}: ${fmtMoney(s.expected_cash)} · ${t('difference')}: ${fmtMoney(s.difference ?? 0)}`);
      onClose();
    } catch (e) { showToast(e.message, true); }
  };

  return (
    <Modal title={shift ? t('closeShift') : t('openShift')} onClose={onClose}>
      {!shift ? (
        <>
          <div className="field">
            <label>{t('cashierName')}</label>
            <input value={cashier} onChange={e => setCashier(e.target.value)} autoFocus placeholder={t('cashierName')} />
          </div>
          {suggested != null && <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginBottom: 6 }}>{t('lastCloseHint')}: {fmtMoney(suggested)}</div>}
          <div className="denom-box">
            <div className="denom-title">{t('cashCounter')}</div>
            <div className="denom-grid">
              {DENOMS.map(d => (
                <div className="denom-row" key={d}>
                  <span className="denom-val">{d}</span>
                  <span className="denom-x">×</span>
                  <input type="number" min="0" step="1" value={counts[d] || ''} placeholder="0"
                    onChange={e => setCounts({ ...counts, [d]: e.target.value })} />
                  <span className="denom-sub">{fmtMoney(d * (Number(counts[d]) || 0))}</span>
                </div>
              ))}
            </div>
            {countedTotal > 0 && (
              <button className="btn btn-dark btn-sm" style={{ width: '100%', marginTop: 8 }}
                onClick={() => setOpening(String(Math.round(countedTotal * 100) / 100))}>
                {t('applyCounted')}: {fmtMoney(countedTotal)}
              </button>
            )}
          </div>
          <div className="field">
            <label>{t('openingCash')}</label>
            <input type="number" min="0" value={opening} onChange={e => setOpening(e.target.value)} placeholder="0" />
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={open}>{t('openShiftNow')}</button>
        </>
      ) : (
        <>
          <div className="denom-box">
            <div className="denom-title">{t('cashCounter')}</div>
            <div className="denom-grid">
              {DENOMS.map(d => (
                <div className="denom-row" key={d}>
                  <span className="denom-val">{d}</span>
                  <span className="denom-x">×</span>
                  <input type="number" min="0" step="1" value={counts[d] || ''} placeholder="0"
                    onChange={e => setCounts({ ...counts, [d]: e.target.value })} />
                  <span className="denom-sub">{fmtMoney(d * (Number(counts[d]) || 0))}</span>
                </div>
              ))}
            </div>
            {countedTotal > 0 && (
              <button className="btn btn-dark btn-sm" style={{ width: '100%', marginTop: 8 }}
                onClick={() => setClosing(String(Math.round(countedTotal * 100) / 100))}>
                {t('applyCounted')}: {fmtMoney(countedTotal)}
              </button>
            )}
          </div>
          <div className="field">
            <label>{t('closingCash')}</label>
            <input type="number" min="0" className="big-input" value={closing} onChange={e => setClosing(e.target.value)} autoFocus />
          </div>
          {/* v3.72: قاعدة 5 — الزرار معطّل وبيقول ليه، مش يستنى رفض السيرفر */}
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 'var(--fh-fs-13)', color: 'var(--muted)', margin: '2px 0 8px' }}>
            <input type="checkbox" checked={noCount} onChange={e => { setNoCount(e.target.checked); if (e.target.checked) setClosing(''); }} />
            مفيش عدّ للخزنة (هتتسجل «لم يُعدّ» والفرق يفضل فاضي)
          </label>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={closeShift} disabled={closing === '' && !noCount}
            title={closing === '' && !noCount ? 'عدّ الخزنة واعتمد المبلغ الأول — القفل محتاج مبلغ معدود' : undefined}>
            {t('closeShift')}
          </button>
          {closing === '' && !noCount && (
            <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', marginTop: 6, textAlign: 'center' }}>
              عدّ الخزنة واضغط «اعتماد المبلغ المعدود» الأول — أو علّم «مفيش عدّ» لو الخزنة مش هتتعدّ.
            </p>
          )}
        </>
      )}
    </Modal>
  );
}

// report-a-problem: stored locally for the owner/manager to review; nothing is sent out.
function FeedbackModal({ screen, onClose }) {
  const { t } = useLang();
  const { showToast } = useApp();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!msg.trim() || busy) return;
    setBusy(true);
    try {
      await api.post('/feedback', { message: msg.trim(), screen, app_version: '0.9.0' });
      showToast(t('feedbackThanks'));
      onClose();
    } catch (e) { showToast(e.message, true); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={t('reportProblem')} onClose={onClose}>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '0 0 10px' }}>{t('feedbackHint')}</p>
      <div className="field">
        <textarea rows={4} style={{ width: '100%', padding: 10, borderRadius: 'var(--fh-r-btn)', border: '1.5px solid var(--line)', fontFamily: 'inherit' }}
          placeholder={t('feedbackPlaceholder')} value={msg} onChange={e => setMsg(e.target.value)} />
      </div>
      <button className="btn btn-primary" style={{ width: '100%' }} disabled={!msg.trim() || busy} onClick={send}>{t('feedbackSend')}</button>
    </Modal>
  );
}

// أول تشغيل (v2.41): المالك يكتب اسم مطعمه ويحدد حسابه بنفسه. مفيش أي بيانات دخول مطبوعة على الشاشة.
function Setup({ onDone }) {
  const [f, setF] = useState({ store_name: '', username: '', password: '', confirm: '', pin: '', keep_demo: false });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    setErr('');
    if (f.password !== f.confirm) { setErr('كلمتا السر مش متطابقتين'); return; }
    setBusy(true);
    try {
      await api.post('/setup', { store_name: f.store_name, username: f.username, password: f.password, pin: f.pin, keep_demo: !!f.keep_demo });
      onDone();
    } catch (e) {
      setErr(e.message || 'مش قادر أكمل الإعداد');
    } finally { setBusy(false); }
  };
  return (
    <div className="login-wrap" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="card" style={{ maxWidth: 460, width: '100%', padding: 24 }}>
        <div style={{ textAlign: 'center', marginBottom: 14 }}><Logo /></div>
        <h2 style={{ textAlign: 'center', marginBottom: 4 }}>أول تشغيل — إعداد المطعم</h2>
        <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', textAlign: 'center', marginBottom: 16 }}>
          اكتب اسم مطعمك وحدد حساب المالك. البيانات دي هي اللي هتظهر على الفواتير، ومن بعدها مفيش أي حسابات تجريبية.
        </p>
        <div className="field"><label>اسم المطعم</label><input value={f.store_name} onChange={set('store_name')} placeholder="نور البحر" /></div>
        <div className="field"><label>اسم المستخدم للمالك</label><input value={f.username} onChange={set('username')} dir="ltr" placeholder="مثال: owner" autoCapitalize="none" /></div>
        <div className="field"><label>كلمة السر (8 حروف على الأقل)</label><input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" /></div>
        <div className="field"><label>تأكيد كلمة السر</label><input type="password" value={f.confirm} onChange={set('confirm')} autoComplete="new-password" /></div>
        <div className="field"><label>الرقم السري للكاشير (4 أرقام)</label><input value={f.pin} onChange={set('pin')} inputMode="numeric" maxLength={4} placeholder="••••" /></div>
        <div className="field">
          <label>بيانات العرض</label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}><input type="radio" name="demo" checked={!f.keep_demo} onChange={() => setF({ ...f, keep_demo: false })} /> ابدأ بقاعدة فاضية (مستحسن)</label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="demo" checked={!!f.keep_demo} onChange={() => setF({ ...f, keep_demo: true })} /> سيب بيانات العرض زي ما هي (للمراجعة بس)</label>
          <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '6px 0 0' }}>القاعدة الفاضية بتمسح الفواتير والعملاء والورديات التجريبية وتسيب الأصناف والإعدادات.</p>
        </div>
        {err && <div style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 10, fontSize: 'var(--fh-fs-15)' }}>{err}</div>}
        <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy} onClick={submit}>{busy ? '...' : 'ابدأ التشغيل'}</button>
      </div>
    </div>
  );
}
