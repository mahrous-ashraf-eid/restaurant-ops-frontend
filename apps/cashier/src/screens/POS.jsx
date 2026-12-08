import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LE, splitBill } from '../money.js';
import { useLang } from '../i18n.jsx';
import { api, isOfflineError, queueSale } from '../api.js';
import { useApp } from '../App.jsx';
import { Modal, ReceiptPaper, ReceiptPrintCopy, Badge, ManagerPinModal, methodLabel } from '../components.jsx';
import Icon from '../Icon.jsx';
import { computeCharges } from '../charges.js';
import EmptyArt from '../EmptyArt.jsx';
import { catIconFor, defaultIconFor, dishIconFor } from '../dishIcons.js';
import DeliveryForm from '../components/DeliveryForm.jsx';
import { managerOk, grantManager, clearManager, approvalHeaders } from '../managerGate.js';


// رسمة لكل قسم في المنيو (مش سمكة لكل الأقسام)
// صورة القسم: بنستخدم صور تطبيق الطلبات الحقيقية لما تكون موجودة
function catImgFor(label) {
  const s = String(label || '');
  if (/صواني|صينية/.test(s)) return '/img/cat/tray.jpg';
  if (/شورب/.test(s)) return '/img/cat/soup.jpg';
  if (/أرز|ارز/.test(s)) return '/img/cat/rice.jpg';
  if (/طواجن|طاجن/.test(s)) return '/img/cat/tagine.jpg';
  if (/جانبي/.test(s)) return '/img/cat/side.jpg';
  if (/سمك|أسماك|اسماك/.test(s)) return '/img/cat/fish.jpg';
  if (/قشري|جمبري|روبيان/.test(s)) return '/img/cat/shrimp.jpg';
  if (/مشروب|عصير/.test(s)) return '/img/cat/drink.jpg';
  if (/وجب/.test(s)) return '/img/cat/meal.jpg';
  return '';
}

export default function POS({ hall = false } = {}) {
  const { t, lang, fmtMoney } = useLang();
  const { settings, showToast, refreshLowStock, refreshOutbox, businessType, isManager, shift, openShiftModal, perms, featOn, setScreen } = useApp();
  // discounts are hidden unless the owner granted discounts.approve (owner/admin/general manager have it by default)
  const canDiscount = !!(perms && perms.discounts && perms.discounts.approve);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [tables, setTables] = useState([]);
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState(null);
  const [best, setBest] = useState([]);
  const [cart, setCart] = useState([]);
  const [orderType, setOrderTypeState] = useState(() => {
    try { const v = localStorage.getItem('fh-last-order-type'); if (hall) return 'dineIn'; return !v || v === 'retail' || v === 'dineIn' ? 'takeaway' : v; } catch (e) { return hall ? 'dineIn' : 'takeaway'; }
  });
  const setOrderType = (t) => { setOrderTypeState(t); try { if (t !== 'dineIn') localStorage.setItem('fh-last-order-type', t); } catch (e) {} };
  const [tableId, setTableId] = useState(null);
  const [captains, setCaptains] = useState([]);
  const [captainId, setCaptainId] = useState(null);
  const [methodCats, setMethodCats] = useState([]);
  const [methods, setMethods] = useState([]);
  const [methodItem, setMethodItem] = useState(null);
  const [customerId, setCustomerId] = useState(1);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [dlv, setDlv] = useState({ name: '', zone: '', cod: true, eta: '', source: 'pos', area: '', street: '', building: '', floor: '', flat: '', landmark: '', saveAddr: true, customer: null });
  const [orderLabel, setOrderLabel] = useState('');
  const [blockedPin, setBlockedPin] = useState('');
  const [blockedInfo, setBlockedInfo] = useState(null);
  const [retryTick, setRetryTick] = useState(0);
  const [deliveryPhone, setDeliveryPhone] = useState('');
  const [deliveryFee, setDeliveryFee] = useState('');
  const [discPct, setDiscPct] = useState('');
  const [discAmt, setDiscAmt] = useState('');
  const [heldOrders, setHeldOrders] = useState([]);
  const [urgent, setUrgent] = useState(false);
  const [heldModal, setHeldModal] = useState(false);
  const [holding, setHolding] = useState(false);
  // v3.48: طلب طاولة جديد (مش استكمال) — بيتفتح للمطبخ والتحصيل بعدين من شاشة الطاولات
  const [newTableOrder, setNewTableOrder] = useState(false);
  const [holdNote, setHoldNote] = useState('');
  const [compactGrid, setCompactGrid] = useState(() => localStorage.getItem('fh-compact-grid') === '1');
  const [weightItem, setWeightItem] = useState(null);
  const [discLine, setDiscLine] = useState(null);
  const [noteLine, setNoteLine] = useState(null);
  const [payModal, setPayModal] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState(null);
  // v3.61: مشاكل الطباعة ظاهرة للكاشير — عدّاد + تنبيه، مش تخطي صامت
  const [printWarn, setPrintWarn] = useState({ count: 0, skipped: 0, failed: 0, rows: [] });
  const loadPrintWarn = async () => { try { setPrintWarn(await api.get('/print/warnings')); } catch (e) { /* no perm */ } };
  // v3.63: عدّاد الفشل الموحّد ظاهر على الشاشة (آخر ساعة + أكتر كود متكرر)
  const [fails, setFails] = useState({ count: 0, by_code: [] });
  const loadFails = async () => { try { setFails(await api.get('/failures?minutes=60')); } catch (e) { /* no perm */ } };
  // v3.85: زرار «أعد المحاولة» بقى بيعيد الإرسال فعلاً، والعدّاد بيتحدّث لوحده فالبادچ بيخضر
  // أول ما التيكيتات تتطبع — قبل كده كان بيعرض رسالة وبس والبادچ يفضل أحمر لحد ما الصفحة تتفتح تاني.
  const retryPrint = async () => {
    try {
      const r = await api.post('/print/retry', {});
      if (r && r.warnings) setPrintWarn(r.warnings);
      showToast(t('printRetry') + ': ' + ((r && r.requeued) || 0));
    } catch (e) { showToast(e.message || t('printRetry'), true); }
  };
  useEffect(() => { loadPrintWarn(); loadFails(); const id = setInterval(() => { loadFails(); loadPrintWarn(); }, 60000); return () => clearInterval(id); }, []);
  const warnPrint = (o) => {
    const w = o && o.print_warnings;
    if (w && w.count) showToast(t('printNotConfigured') + ' (' + w.count + ')', true);
    loadPrintWarn();
  };
  const [returnModal, setReturnModal] = useState(false);
  const [quickCust, setQuickCust] = useState(false);
  const [snap, setSnap] = useState(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [confirmVoidId, setConfirmVoidId] = useState(null);
  const [justAdded, setJustAdded] = useState(null);
  const [paidFlash, setPaidFlash] = useState(null);
  const [productsLoading, setProductsLoading] = useState(true);
  const [pinAction, setPinAction] = useState(null);
  const [recent, setRecent] = useState(() => { try { return JSON.parse(localStorage.getItem('fh-recent') || '[]'); } catch (e) { return []; } });
  // discounts / voids / refunds need a manager approval: a single-use token that
  // makes the action run under the approving manager's identity (server-enforced)
  const withManager = (fn) => {
    if (isManager) return fn(null);
    const a = managerOk();
    if (a) { clearManager(); fn(a); }
    else setPinAction(() => fn);
  };
  const [voidReasonId, setVoidReasonId] = useState(null);
  const [voidReason, setVoidReason] = useState('');
  const voidHeld = async (id, approval, reason) => {
    try { await api.post(`/orders/${id}/void`, reason ? { reason } : {}, approval ? { 'X-Manager-Approval': approval.token } : undefined); setConfirmVoidId(null); await loadHeld(); showToast(t('voided')); }
    catch (e) { showToast(e.message, true); }
  };
  const loadSnap = () => api.get('/orders/shift-snapshot').then(setSnap).catch(() => {});
  const [editProduct, setEditProduct] = useState(null);
  const [editPrice, setEditPrice] = useState('');
  const [editMax, setEditMax] = useState('');
  const [editDelta, setEditDelta] = useState('');
  const [editIcon, setEditIcon] = useState('');
  const [editReason, setEditReason] = useState('');
  const [iconSet, setIconSet] = useState([]);
  const searchRef = useRef(null);

  const openQuickEdit = (p) => {
    setEditProduct(p);
    setEditPrice(String(p.price));
    setEditMax(p.max_qty ? String(p.max_qty) : '');
    setEditDelta('');
    setEditIcon(p.icon || '');
    setEditReason('');
  };

  const saveQuickEdit = async () => {
    if (!editProduct) return;
    try {
      const price = Number(editPrice);
      if (!isNaN(price) && price >= 0 && price !== editProduct.price) {
        // السعر بيتسجل في دفتر تغيير السعر: مين، من كام لكام، وليه
        await api.put(`/products/${editProduct.id}`, { price, price_reason: editReason || undefined, price_source: 'pos_quick_edit' });
      }
      if ((editIcon || '') !== (editProduct.icon || '')) {
        await api.put(`/products/${editProduct.id}`, { icon: editIcon });
      }
      if (String(editMax) !== String(editProduct.max_qty || '')) {
        await api.put(`/products/${editProduct.id}`, { max_qty: editMax === '' ? null : Number(editMax) });
      }
      const delta = Number(editDelta);
      if (editDelta !== '' && !isNaN(delta) && delta !== 0) {
        await api.post(`/products/${editProduct.id}/adjust`, { delta, reason: 'quick_edit_pos' });
      }
      showToast(t('savedOk'));
      setEditProduct(null);
      loadProducts();
      refreshLowStock();
    } catch (e) {
      showToast(e.message || 'Error', 'error');
    }
  };

  const showRestaurant = businessType === 'restaurant' || businessType === 'mixed';
  // v2.62: الصالة جوه «الطاولات» بس. الكاشير للتيك أواي والدليفري. (طلب صالة متاخد من الفواتير لسه بيظهر لحد ما يخلص)
  const _tk = { dineIn: 'dine_in', takeaway: 'takeaway', delivery: 'delivery' };
  const _allowTypes = Array.isArray(window.__fhOrderTypes) ? window.__fhOrderTypes : null;
  const typeOptions = (hall ? ['dineIn'] : (showRestaurant ? ['takeaway', ...(orderType === 'dineIn' ? ['dineIn'] : []), ...(featOn('delivery') ? ['delivery'] : [])] : ['takeaway'])).filter(t => !_allowTypes || _allowTypes.includes(_tk[t]));
  const typeKey = { dineIn: 'dine_in', takeaway: 'takeaway', delivery: 'delivery' };

  const loadProducts = async (q = '', cat = activeCat) => {
    setProductsLoading(true);
    let url = '/products';
    if (q.trim()) url += `?search=${encodeURIComponent(q)}`;
    else if (cat) url += `?category_id=${cat}`;
    try { setProducts(await api.get(url)); } finally { setProductsLoading(false); }
  };

  const rememberRecent = (lines) => {
    setRecent(prev => {
      const fresh = lines.map(l => ({ id: l.product_id, name: l.name, name_ar: l.name, unit: l.unit, price: l.unit_price, daily_price: false }));
      const merged = [...fresh, ...prev.filter(r => !fresh.some(f => f.id === r.id))].slice(0, 8);
      try { localStorage.setItem('fh-recent', JSON.stringify(merged)); } catch (e) {}
      return merged;
    });
  };

  const loadHeld = async () => setHeldOrders(await api.get('/orders?status=held'));
  const salesTarget = Number(settings?.daily_sales_target) || 0;
  const targetPct = salesTarget > 0 && snap?.open ? (snap.sales / salesTarget) * 100 : 0;

  const toggleFavorite = async (p) => {
    const next = p.favorite ? 0 : 1;
    try {
      await api.put(`/products/${p.id}`, { favorite: next });
      // التثبيت: الصنف اللي دُست عليه هو اللي يطلع أول الشبكة (مش أي صنف تاني مثبت قبله).
      // الشيل من المفضلة مبيزوّقش الشبكة تحت الإيد — الترتيب الطبيعي بيرجع مع أول تحديث.
      setProducts(prev => {
        const rest = prev.filter(x => x.id !== p.id);
        const me = { ...p, favorite: next };
        return next ? [me, ...rest] : prev.map(x => x.id === p.id ? me : x);
      });
      showToast(next ? t('favAdded') : t('favRemoved'));
    } catch (e) { showToast(e.message || 'Error', 'error'); }
  };

  useEffect(() => {
    api.get('/categories').then(setCategories);
    api.get('/products/icon-set').then(r => setIconSet(Array.isArray(r?.icons) ? r.icons : [])).catch(() => {});
    api.get('/products/best-sellers').then(b => setBest(Array.isArray(b) ? b : [])).catch(() => {});
    api.get('/customers').then(setCustomers);
    loadProducts();
    loadHeld();
    loadSnap();
    // table handoffs from the Tables screen: open a new order on a free table,
    // or resume a table's held order to add items and settle with split payment
    try {
      const ot = sessionStorage.getItem('fh-open-table');
      if (ot) {
        sessionStorage.removeItem('fh-open-table');
        setOrderType('dineIn');
        setTableId(Number(ot));
        setNewTableOrder(true);
        const oc = sessionStorage.getItem('fh-open-captain');
        if (oc) { sessionStorage.removeItem('fh-open-captain'); setCaptainId(Number(oc)); }
      }
      const ro = sessionStorage.getItem('fh-resume-order');
      if (ro) {
        sessionStorage.removeItem('fh-resume-order');
        withManager((a) => resumeOrder({ id: Number(ro) }, a));
      }
    } catch (e) { /* ignore malformed handoff */ }
    // one-tap repeat: bill items handed over from the Bills screen
    try {
      const raw = sessionStorage.getItem('fh-repeat-cart');
      if (raw) {
        sessionStorage.removeItem('fh-repeat-cart');
        const items = JSON.parse(raw);
        if (Array.isArray(items) && items.length) {
          setCart(items);
          showToast(t('repeatLoaded'));
        }
      }
    } catch (e) { /* ignore malformed handoff */ }
  }, []);

  useEffect(() => {
    if (showRestaurant) api.get('/tables').then(setTables);
    if (showRestaurant) api.get('/captains').then(setCaptains).catch(() => {});
    api.get('/cook-method-cats').then(d => setMethodCats(d.category_ids || [])).catch(() => {});
    api.get('/cook-methods').then(d => setMethods(Array.isArray(d) ? d : [])).catch(() => {});
  }, [showRestaurant, receiptOrder]);

  // smart default: prefill the shop's usual delivery fee when switching to delivery
  useEffect(() => {
    const def = Number(settings?.default_delivery_fee);
    if (orderType === 'delivery' && !deliveryFee && def > 0) setDeliveryFee(String(def));
  }, [orderType, settings]);

  useEffect(() => {
    const iv = setInterval(loadHeld, 15000);
    return () => clearInterval(iv);
  }, []);

  // barcode-style entry: type code and hit Enter
  useEffect(() => {
    const onKey = (e) => {
      const anyModal = payModal || heldModal || returnModal || editProduct || receiptOrder || weightItem || quickCust;
      if (e.key === 'F2') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 'F9' && !anyModal && canPay) { e.preventDefault(); setPayModal(true); }
      else if (e.key === '?' && !anyModal && !showShortcuts && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) { e.preventDefault(); setShowShortcuts(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [payModal, heldModal, returnModal, editProduct, receiptOrder, weightItem, quickCust, cart.length, orderType, tableId, showShortcuts, deliveryAddress, deliveryPhone]);

  const onSearchKey = async (e) => {
    if (e.key !== 'Enter') return;
    const q = search.trim();
    if (!q) return;
    // weighing-scale barcode (EAN-13, prefix 2): 2 + 5-digit PLU + 5-digit weight in grams + check digit
    const scale = /^2(\d{5})(\d{5})\d$/.exec(q);
    if (scale) {
      let found = await api.get(`/products?barcode=${encodeURIComponent(scale[1])}`);
      if (!found.length) {
        // PLU may be the trailing digits of the product's EAN (common scale setup)
        const cands = await api.get(`/products?search=${encodeURIComponent(scale[1])}`);
        found = cands.filter(c => String(c.barcode || '').endsWith(scale[1]));
      }
      if (found.length === 1) {
        const prod = found[0];
        const grams = Number(scale[2]);
        const qty = prod.unit === 'كجم' && grams > 0 ? grams / 1000 : 1;
        addToCart(prod, qty);
        setSearch('');
        loadProducts('', activeCat);
        return;
      }
    }
    const byBarcode = await api.get(`/products?barcode=${encodeURIComponent(q)}`);
    if (byBarcode.length === 1) {
      pickProduct(byBarcode[0]);
      setSearch('');
      loadProducts('', activeCat);
      return;
    }
    const results = await api.get(`/products?search=${encodeURIComponent(q)}`);
    if (results.length === 1) {
      pickProduct(results[0]);
      setSearch('');
      loadProducts('', activeCat);
    } else {
      setProducts(results);
    }
  };

  // kg-unit products go through the quick weight pad; everything else adds one unit
  const hasMethods = (p) => methodCats.includes(p.category_id);
  const pickProduct = (p) => {
    if (p.unit === 'كجم' || p.daily_price) setWeightItem(p);
    else if (hasMethods(p)) setMethodItem({ p, qty: 1, price: null });
    else addToCart(p);
  };

  const addToCart = (p, qty = 1, priceOverride = null, opts = {}) => {
    if (p.sold_out) { showToast(`${p.name_ar || p.name} — ${t('soldOutToast')}`, true); return; }
    if (p.track_stock && p.stock <= 0) { showToast(`${p.name_ar || p.name} — ${t('outOfStock')}`, true); return; }
    setJustAdded(p.id);
    setTimeout(() => setJustAdded(v => v === p.id ? null : v), 320);
    setCart(prev => {
      // taps stack the count only for identical plain lines (same method, no note)
      const i = prev.findIndex(l => l.product_id === p.id && (l.cook_method || null) === (opts.cook_method || null) && !l.note && !opts.note);
      if (i >= 0) {
        const next = [...prev];
        next[i] = { ...next[i], qty: next[i].qty + qty };
        return next;
      }
      return [...prev, { product_id: p.id, name: lang === 'ar' ? (p.name_ar || p.name) : (p.name_en || p.name), unit: p.unit, unit_price: priceOverride != null ? priceOverride : p.price, qty, discount: 0, stock: p.stock, track_stock: p.track_stock, cook_method: opts.cook_method || null, note: opts.note || '' }];
    });
  };

  const setQty = (i, qty) => {
    setCart(prev => {
      const next = [...prev];
      const q = Number(qty);
      if (!(q > 0)) return next;
      next[i] = { ...next[i], qty: q };
      return next;
    });
  };

  const removeLine = (i) => { setCart(prev => prev.filter((_, x) => x !== i)); setDiscLine(null); setNoteLine(null); };

  const undoLastLine = () => {
    if (!cart.length) return;
    setCart(prev => prev.slice(0, -1));
    setDiscLine(null);
    showToast(t('undoneLast'));
  };

  const setLineNote = (i, val) => {
    setCart(prev => {
      const next = [...prev];
      next[i] = { ...next[i], note: String(val).slice(0, 100) };
      return next;
    });
  };

  const setLineDisc = (i, val) => {
    setCart(prev => {
      const next = [...prev];
      const max = next[i].unit_price * next[i].qty;
      next[i] = { ...next[i], discount: Math.min(Math.max(0, Number(val) || 0), Math.round(max * 100) / 100) };
      return next;
    });
  };

  const subtotal = useMemo(() => cart.reduce((s, l) => s + l.unit_price * l.qty, 0), [cart]);
  const lineDiscounts = useMemo(() => cart.reduce((s, l) => s + (Number(l.discount) || 0), 0), [cart]);
  const discount = useMemo(() => {
    const base = Math.max(0, subtotal - lineDiscounts);
    let d = 0;
    const pct = Number(discPct) || 0;
    const amt = Number(discAmt) || 0;
    if (pct > 0) d += base * pct / 100;
    if (amt > 0) d += amt;
    return Math.min(d, base);
  }, [subtotal, lineDiscounts, discPct, discAmt]);
  const fee = orderType === 'delivery' ? Math.max(0, Number(deliveryFee) || 0) : 0;
  const canPay = cart.length > 0 && !(orderType === 'dineIn' && (!tableId || !captainId))
    && !(orderType === 'delivery' && (!deliveryPhone.trim() || !dlv.name.trim() || !dlv.zone));
  // tax and service per order type come from the rules top management set (same math as the server)
  const [chargeRules, setChargeRules] = useState([]);
  useEffect(() => { api.get('/charge-rules').then(d => setChargeRules(d.rules || [])).catch(() => {}); }, [settings]);
  const base = Math.max(0, Math.round((subtotal - lineDiscounts - discount) * 100) / 100);
  const charges = useMemo(() => computeCharges(chargeRules, typeKey[orderType], base), [chargeRules, orderType, base]);
  const total = Math.round((base + charges.service + fee) * 100) / 100;
  const vat = charges.vat;

  const buildOrderBody = () => ({
    order_type: typeKey[orderType],
    table_id: orderType === 'dineIn' ? tableId : null,
    captain_id: orderType === 'dineIn' ? captainId : undefined,
    customer_id: customerId || null,
    items: cart.map(l => ({ product_id: l.product_id, qty: l.qty, unit_price: l.unit_price, discount: Number(l.discount) || 0, note: l.note || undefined, cook_method: l.cook_method || undefined })),
    discount_percent: Number(discPct) || 0,
    discount_amount: Number(discAmt) || 0,
    delivery_fee: fee,
    delivery_address: orderType === 'delivery' ? deliveryAddress : undefined,
    delivery_phone: orderType === 'delivery' ? deliveryPhone : undefined,
    ...(orderType === 'delivery' ? {
      delivery_name: dlv.name || undefined, zone: dlv.zone || undefined, cod: dlv.cod,
      eta_minutes: dlv.eta || undefined, source: dlv.source, save_address: dlv.saveAddr,
      addr_area: dlv.area || undefined, addr_street: dlv.street || undefined, addr_building: dlv.building || undefined,
      addr_floor: dlv.floor || undefined, addr_flat: dlv.flat || undefined, addr_landmark: dlv.landmark || undefined,
      manager_pin: blockedPin || undefined
    } : {}),
    order_label: orderType === 'takeaway' && orderLabel.trim() ? orderLabel.trim() : undefined,
    notes: holdNote.trim() || undefined,
    urgent
  });

  const holdOrder = async (backToTables) => {
    if (!cart.length) return;
    if (orderType === 'dineIn' && !captainId) { showToast(t('captainRequired'), true); return; }
    try {
      await api.post('/orders', buildOrderBody(), approvalHeaders());
      clearManager();
      resetCart();
      await loadHeld();
      showToast(t('heldOrders'));
      setHolding(false);
      // v3.48: بعد فتح الطاولة نرجع لشاشة الطاولات — التحصيل بعدين
      if (backToTables) { setNewTableOrder(false); try { setScreen('tables'); } catch (e) { /* ignore */ } }
    } catch (e) { showToast(e.message, true); }
  };

  const resumeOrder = async (held, approval) => {
    try {
      const full = await api.get(`/orders/${held.id}`);
      setCart(full.items.map(it => ({ product_id: it.product_id, name: it.name, unit: it.unit, unit_price: it.unit_price, qty: it.qty, discount: Number(it.discount) || 0, note: it.note || '', line_id: it.id, cook_method: it.cook_method || null })));
      setOrderType(Object.keys(typeKey).find(k => typeKey[k] === (full.order_type === 'retail' ? 'takeaway' : full.order_type)) || 'takeaway');
      setTableId(full.table_id);
      setNewTableOrder(false);
      setCaptainId(full.captain_id || null);
      setCustomerId(full.customer_id || 1);
      setDiscPct(full.discount_percent || '');
      setDiscAmt(full.discount_amount || '');
      setDeliveryAddress(full.delivery_address || '');
      setDeliveryPhone(full.delivery_phone || '');
      setDeliveryFee(full.delivery_fee ? String(full.delivery_fee) : '');
      setDlv(d => ({ ...d, name: full.delivery_name || '', zone: full.zone || '', cod: !!full.cod, eta: full.eta_minutes ? String(full.eta_minutes) : '', source: full.source || 'pos' }));
      setHoldNote(full.notes || '');
      await api.post(`/orders/${full.id}/void`, {}, approval ? { 'X-Manager-Approval': approval.token } : undefined);
      await loadHeld();
    } catch (e) { showToast(e.message, true); }
  };

  const resetCart = () => {
    setUrgent(false);
    setCart([]); setDiscPct(''); setDiscAmt(''); setTableId(null); setOrderType('takeaway');
    setDeliveryAddress(''); setDeliveryPhone(''); setDeliveryFee('');
    setDlv({ name: '', zone: '', cod: true, eta: '', source: 'pos', area: '', street: '', building: '', floor: '', flat: '', landmark: '', saveAddr: true, customer: null });
    setOrderLabel('');
    setBlockedPin(''); setBlockedInfo(null);
    setHolding(false); setHoldNote('');
  };

  const onPaid = async (order) => {
    setPayModal(false);
    rememberRecent(cart);
    setPaidFlash({ total: order.total });
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => { setPaidFlash(null); setReceiptOrder(order); }, reduced ? 250 : 1150);
    resetCart();
    loadHeld();
    refreshLowStock();
    loadProducts(search, activeCat);
    loadSnap();
  };

  const pickCat = (id) => {
    const next = activeCat === id ? null : id;
    setActiveCat(next);
    setSearch('');
    loadProducts('', next);
  };

  return (
    <div className="pos-wrap" style={{ height: 'calc(100vh - 108px)' }}>
      <div className="pos-left">
        {fails.count > 0 && (
          <div className="fail-strip" title={(fails.first || []).map(f => f.code + ': ' + f.message).join('\n')}>
            <span style={{ flex: 1 }}><strong>{t('failCounter')}</strong>: {fails.count}{(fails.by_code && fails.by_code[0]) ? ` · ${fails.by_code[0].code} ×${fails.by_code[0].n}` : ''}</span>
            <button className="btn btn-ghost btn-sm" onClick={loadFails}>{t('refresh')}</button>
          </div>
        )}
        {printWarn.count > 0 && (
          <div className="print-warn-strip">
            <span style={{ flex: 1 }}><strong>{t('printNotConfigured')}</strong> — {printWarn.count} {t('printFailedCount')}</span>
            <button className="btn btn-ghost btn-sm" onClick={retryPrint}>{t('printRetry')}</button>
          </div>
        )}
        <div className="search-row">
          <div className="search-box">
            <input ref={searchRef} className="search-input" autoComplete="off" placeholder={t('searchPlaceholder')}
              value={search}
              onChange={e => { setSearch(e.target.value); loadProducts(e.target.value, activeCat); }}
              onKeyDown={onSearchKey}
              autoFocus />
          </div>
          {orderType === 'takeaway' && (
          <div className="dlv-form" style={{ margin: 0, maxWidth: 200 }}><div className="dlv-row">
            <input value={orderLabel} onChange={e => setOrderLabel(e.target.value)} placeholder={t('orderLabelHint')} style={{ maxWidth: 260, width: '100%', textOverflow: 'ellipsis' }} />
          </div></div>
          )}
          <div className="type-toggle">
            {typeOptions.map(opt => (
              <button key={opt} className={`type-btn${orderType === opt ? ' active' : ''}`} onClick={() => setOrderType(opt)}>{t(opt)}</button>
            ))}
          </div>
        </div>

        {!shift && (
          <div className="eta-note" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <span style={{ flex: 1 }}><strong>{t('noShiftTitle')}</strong> — {t('noShiftBody')}</span>
            <button className="btn btn-primary btn-sm" onClick={openShiftModal}>{t('openShiftNow')}</button>
          </div>
        )}
        {snap?.open && (
          <div className="shift-strip">
            <span><strong>{fmtMoney(snap.sales)}</strong>{t('shiftSales')}</span>
            <span><strong>{snap.orders}</strong>{t('billsCount')}</span>
            <span><strong>{fmtMoney(Math.round(snap.avg_basket * 100) / 100)}</strong>{t('avgBasket')}</span>
          </div>
        )}
        {snap?.open && salesTarget > 0 && (
          <div className="target-row">
            <div className="target-bar"><div className={`target-fill${targetPct >= 100 ? ' done' : ''}`} style={{ width: Math.min(100, targetPct) + '%' }} /></div>
            <span className="target-label">{targetPct >= 100 ? t('targetReached') : `${Math.round(targetPct)}% ${t('ofTarget')} · ${fmtMoney(salesTarget)}`}</span>
          </div>
        )}

        {orderType === 'dineIn' && showRestaurant && (
          <>
            <div className="cats-strip">
              <span className="cats-strip-label">رقم الطاولة:</span>
              {tables.map(tb => (
                <button key={tb.id}
                  className={`cat-chip tbl-chip${tableId === tb.id ? ' active' : ''}`}
                  disabled={tb.status !== 'free' && tableId !== tb.id}
                  style={tb.status !== 'free' ? { opacity: .45 } : {}}
                  onClick={() => setTableId(tb.id)}>
                  {tb.name}{tb.status !== 'free' ? ` · ${t(tb.status)}` : ''}
                </button>
              ))}
            </div>
            {tableId && (
              <div className="cats-strip">
                <span className="cats-strip-label">{t('captain')}:</span>
                {captains.map(cp => (
                  <button key={cp.id}
                    className={`cat-chip${captainId === cp.id ? ' active' : ''}`}
                    onClick={() => setCaptainId(cp.id)}>
                    {cp.name}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {orderType === 'delivery' && (
          <DeliveryForm t={t} fmtMoney={fmtMoney} phone={deliveryPhone} setPhone={setDeliveryPhone}
            address={deliveryAddress} setAddress={setDeliveryAddress} fee={deliveryFee} setFee={setDeliveryFee} dlv={dlv} setDlv={setDlv}
            onReorder={(o) => { setCart(o.items.map(it => ({ product_id: it.product_id, name: it.name, unit: it.unit, unit_price: it.unit_price, qty: it.qty, discount: Number(it.discount) || 0, note: '' }))); showToast(t('repeatLoaded')); }}
            onFavorite={(f) => { const p = products.find(x => x.id === f.product.id) || f.product; if (p) pickProduct(p); }} />
        )}

        <div className="pos-main">
        <div className="cats-strip">
          <button className={`cat-chip${compactGrid ? ' active' : ''}`} title={t('compactGrid')} onClick={() => setCompactGrid(v => { localStorage.setItem('fh-compact-grid', v ? '0' : '1'); return !v; })}><Icon name="grid" size={15} /></button>
          <button className={`cat-chip catg${activeCat === null ? ' active' : ''}`} onClick={() => pickCat(null)}><Icon name="sparkles" size={16} className="cat-ic" />{t('all')}</button>
          {categories.map(c => {
            const cLbl = c.label || (lang === 'ar' ? c.name_ar : c.name_en);
            return (
            <button key={c.id} className={`cat-chip catg${activeCat === c.id ? ' active' : ''}`} onClick={() => pickCat(c.id)}>
              {catImgFor(cLbl) ? <img className="cat-img" src={catImgFor(cLbl)} alt="" /> : <Icon name={catIconFor(cLbl)} size={16} className="cat-ic" />}{cLbl}
            </button>
            );
          })}
        </div>

        {!search.trim() && !activeCat && best.length > 0 && (
          <div className="recent-strip best-strip" data-testid="best-sellers">
            <span className="recent-label"><Icon name="star" size={14} /> الأكثر مبيعًا</span>
            {best.map(r => (
              <button key={r.id} className="recent-chip best-chip" onClick={() => pickProduct({ ...r, name: r.name_ar })}>
                {r.name_ar} <span className="rc-price">{fmtMoney(r.price)}</span>
              </button>
            ))}
          </div>
        )}
        {!search.trim() && !activeCat && recent.length > 0 && (
          <div className="recent-strip">
            <span className="recent-label"><Icon name="history" size={14} /> {t('recentItems')}</span>
            {recent.map(r => (
              <button key={r.id} className="recent-chip" onClick={() => pickProduct(r)}>
                {r.name} <span className="rc-price">{fmtMoney(r.price)}</span>
              </button>
            ))}
          </div>
        )}
        <div className={`products-grid${compactGrid ? ' compact' : ''}`}>
          {productsLoading && products.length === 0 && Array.from({ length: 8 }).map((_, i) => <div key={i} className="sk sk-tile" />)}
          {!productsLoading && products.filter(p => !p.offer_only).map(p => (
            <button key={p.id} className={`product-tile${justAdded === p.id ? ' just-added' : ''}${p.sold_out ? ' sold-out' : ''}`} onClick={() => pickProduct(p)}>
              {p.sold_out ? <span className="soldout-badge">{t('soldOutToday')}</span> : null}
              <span className="p-ic" aria-hidden="true"><Icon name={dishIconFor(p, categories, lang)} size={20} /></span>
              {isManager && (
                <span className="p-edit" role="button" onClick={(e) => { e.stopPropagation(); openQuickEdit(p); }}><Icon name="pencil" size={13} /></span>
              )}
              {(isManager || !!p.favorite) && (
                <span className={`p-fav${p.favorite ? ' on' : ''}${isManager ? '' : ' static'}`} role={isManager ? 'button' : undefined}
                  title={isManager ? t('favoriteHint') : undefined} aria-hidden={isManager ? undefined : 'true'}
                  onClick={isManager ? (e) => { e.stopPropagation(); toggleFavorite(p); } : undefined}>
                  <Icon name="star" size={13} />
                </span>
              )}
              {!!(p.track_stock && p.low_stock_at > 0) && (
                <span className={`p-stock${p.stock <= 0 ? ' out' : p.stock <= p.low_stock_at ? ' low' : ''}`}>
                  {p.stock <= 0 ? t('outOfStock') : `${p.stock} ${p.unit === 'كجم' ? t('kg') : ''}`}
                </span>
              )}
              <span className="p-cat"><span className="p-dot" style={{ background: categories.find(c => c.id === p.category_id)?.color || '#999' }} />{categories.find(c => c.id === p.category_id)?.label || (lang === 'ar' ? categories.find(c => c.id === p.category_id)?.name_ar : categories.find(c => c.id === p.category_id)?.name_en)}</span>
              <span className="p-name">{lang === 'ar' ? p.name_ar : p.name_en}</span>
              <span className="p-price">{p.daily_price
                ? <>{p.price > 0 ? fmtMoney(p.price) : '—'} <span className="p-unit">{t('dailyPrice')}</span></>
                : <>{fmtMoney(p.price)}{p.unit === 'كجم' ? <span className="p-unit"> / {t('kg')}</span> : null}</>}</span>
            </button>
          ))}
          {products.length === 0 && <div className="cart-empty">{t('noResults')}</div>}
        </div>
        </div>
      </div>

      <div className="cart-panel">
        <div className="cart-head">
          <h2>{t('cart')}</h2>
          <div className="cart-head-actions">
            <button className="btn btn-ghost btn-sm undo-btn" disabled={!cart.length} title={t('undoLast')} onClick={undoLastLine}><Icon name="undo" size={16} /></button>
            <button className="btn btn-ghost btn-sm" onClick={() => setReturnModal(true)}>{t('returns')}</button>
            {heldOrders.length > 0 && (() => {
              const oldestMins = Math.max(...heldOrders.map(o => (Date.now() - new Date((o.created_at || '').replace(' ', 'T'))) / 60000));
              return (
                <button className="btn btn-ghost btn-sm" onClick={() => setHeldModal(true)}>
                  {t('heldOrders')} ({heldOrders.length})
                  {oldestMins >= 15 && <span className="stale-dot" style={{ background: oldestMins >= 60 ? '#dc2626' : '#d97706' }} />}
                </button>
              );
            })()}
          </div>
        </div>

        <div className="cart-customer" style={{ display: 'flex', gap: '.4rem' }}>
          <select style={{ flex: 1 }} value={customerId} onChange={e => setCustomerId(Number(e.target.value))}>
            {customers.map(c => <option key={c.id} value={c.id}>{c.name}{c.loyalty_points > 0 ? ` · ${c.loyalty_points} ${t('points')}` : ''}</option>)}
          </select>
          <button className="btn btn-ghost btn-sm" title={t('addCustomer')} onClick={() => setQuickCust(true)}>+ {t('customer')}</button>
        </div>
        {(() => {
          const sel = customers.find(c => c.id === customerId);
          if (!sel || !(sel.deferred > 0)) return null;
          return <div className="cust-debt-chip">{t('owesDeferred')} · {fmtMoney(sel.deferred)}</div>;
        })()}
        <div className="cart-lines">
          {cart.length === 0 && <div className="cart-empty"><EmptyArt kind="grilled" caption={t('emptyCart')} /></div>}
          {cart.map((l, i) => (
            <div key={i}>
              <div className="cart-line">
                <div className="cl-info">
                  <span className="cl-name">{l.name}{l.cook_method && l.cook_method !== 'special' ? ` ${l.cook_method_label || methods.find(m => m.code === l.cook_method)?.name_ar || methodLabel(l.cook_method, t)}` : ''}{l.note ? ` — ${l.note}` : ''}</span><span className="cl-meta">× {fmtMoney(l.unit_price)}</span>
                </div>
                <div className="cl-qty">
                  <button onClick={() => setQty(i, Math.max(0.5, l.qty - (l.unit === 'كجم' ? 0.5 : 1)))}>−</button>
                  <input value={l.qty} onChange={e => setQty(i, e.target.value)} inputMode="decimal" />
                  <button onClick={() => setQty(i, l.qty + (l.unit === 'كجم' ? 0.5 : 1))}>+</button>
                </div>
                <button className="cl-total cl-disc-btn" title={t('lineDiscHint')} disabled={!canDiscount} onClick={() => discLine === i ? setDiscLine(null) : withManager((a) => { grantManager(a); setDiscLine(i); })}>
                  {l.discount > 0 && <span className="cl-struck">{fmtMoney(l.unit_price * l.qty)}</span>}
                  {fmtMoney(l.unit_price * l.qty - (Number(l.discount) || 0))}
                </button>
                <button className={`cl-notebtn${l.note ? ' has-note' : ''}`} title={t('itemNoteHint')} onClick={() => setNoteLine(noteLine === i ? null : i)}><Icon name="note" size={15} /></button>
                <button className="cl-del" onClick={() => removeLine(i)}><Icon name="trash" size={15} /></button>
              </div>
              {noteLine === i && (
                <div className="cl-disc-row">
                  <span>{t('notes')}</span>
                  <input className="cl-note-input" autoFocus value={l.note || ''} placeholder={t('itemNoteHint')}
                    onChange={e => setLineNote(i, e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && setNoteLine(null)} />
                  {l.note ? <button className="cat-chip" onClick={() => setLineNote(i, '')}>{t('clear')}</button> : null}
                </div>
              )}
              {discLine === i && (
                <div className="cl-disc-row">
                  <span>{t('discount')}</span>
                  <input type="number" min="0" step="0.5" value={l.discount || ''} placeholder="0" autoFocus
                    onChange={e => setLineDisc(i, e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && setDiscLine(null)} />
                  {[5, 10].map(pc => (
                    <button key={pc} className="cat-chip" onClick={() => setLineDisc(i, Math.round(l.unit_price * l.qty * pc) / 100)}>{pc}%</button>
                  ))}
                  {l.discount > 0 && <button className="cat-chip" onClick={() => setLineDisc(i, 0)}>{t('clear')}</button>}
                  <input className="cl-note-input" value={l.note || ''} placeholder={t('itemNoteHint')} onChange={e => setLineNote(i, e.target.value)} onKeyDown={e => e.key === 'Enter' && setDiscLine(null)} />
                </div>
              )}
            </div>
          ))}
        </div>

        {canDiscount && <div className="cart-discount" style={{ flexWrap: 'wrap' }}>
          <span>{t('discount')}</span>
          {[5, 10, 15].map(pct => (
            <button key={pct} type="button"
              className={`btn btn-sm ${Number(discPct) === pct ? 'btn-dark' : 'btn-ghost'}`}
              style={{ padding: '6px 8px', minWidth: 0 }}
              onClick={() => { if (Number(discPct) === pct) { setDiscPct(''); } else withManager((a) => { grantManager(a); setDiscPct(String(pct)); setDiscAmt(''); }); }}>{pct}%</button>
          ))}
          <input value={discPct} onChange={e => { const v = e.target.value.replace(/[^0-9.]/g, ''); if (v && Number(v) > 0 && !Number(discPct)) withManager((a) => { grantManager(a); setDiscPct(v); }); else setDiscPct(v); }} placeholder="%" inputMode="decimal" />
          <span>%</span>
          <input value={discAmt} onChange={e => { const v = e.target.value.replace(/[^0-9.]/g, ''); if (v && Number(v) > 0 && Number(discAmt) === 0) withManager((a) => { grantManager(a); setDiscAmt(v); }); else setDiscAmt(v); }} placeholder={fmtMoney(0).replace(/[\d.,]/g, '').trim()} inputMode="decimal" />
        </div>}

        <div className="cart-totals">
          <div className="t-row"><span>{t('subtotal')}</span><span>{fmtMoney(subtotal)}</span></div>
          {lineDiscounts > 0 && <div className="t-row"><span>{t('lineDiscounts')}</span><span>-{fmtMoney(lineDiscounts)}</span></div>}
          {discount > 0 && <div className="t-row"><span>{t('discount')}</span><span>-{fmtMoney(discount)}</span></div>}
          {charges.service > 0 && charges.lines.filter(l => l.kind === 'service').map((l, i) => <div className="t-row" key={'sv' + i}><span>{l.name}{l.mode === 'percent' ? ` (${l.rate}%)` : ''}</span><span>{fmtMoney(l.amount)}</span></div>)}
          {vat > 0 && <div className="t-row"><span>{t('vat')} ({charges.vatRate}%)</span><span>{fmtMoney(vat)}</span></div>}
          <div className="t-row grand"><span>{t('total')}</span><span>{fmtMoney(total)}</span></div>
        </div>

        {holding && cart.length > 0 && (
          <div className="hold-note-row">
            <input value={holdNote} placeholder={t('holdNoteHint')} autoFocus onChange={e => setHoldNote(e.target.value.slice(0, 120))}
              onKeyDown={e => { if (e.key === 'Enter') holdOrder(); if (e.key === 'Escape') setHolding(false); }} />
            <button className="btn btn-primary btn-sm" onClick={holdOrder}>{t('confirm')}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setHolding(false)}>{t('cancel')}</button>
          </div>
        )}
        <div className="cart-actions">
          <button className={`btn btn-sm ${urgent ? 'btn-danger' : 'btn-ghost'}`} disabled={!cart.length}
            onClick={() => setUrgent(!urgent)} title={t('urgentHint')}>
            <Icon name="flame" size={15} /> {t('urgent')}
          </button>
          {orderType === 'dineIn' && tableId && newTableOrder && (
            <button className="btn btn-primary" disabled={!cart.length} onClick={() => holdOrder(true)}>
              <Icon name="table" size={15} /> {t('openTableSendKitchen')}
            </button>
          )}
          <button className={`btn ${orderType === 'dineIn' && tableId && newTableOrder ? 'btn-ghost' : 'btn-primary'}`} disabled={!canPay} onClick={() => setPayModal(true)}>
            {t('pay')} · {fmtMoney(total)}
          </button>
          <button className="btn btn-ghost" disabled={!cart.length} onClick={() => (holding ? holdOrder() : setHolding(true))}>{t('hold')}</button>
          <button className="btn btn-danger" disabled={!cart.length} onClick={resetCart}>{t('clear')}</button>
        </div>
        <div className="kb-hints" title={t('shortcuts')} onClick={() => setShowShortcuts(true)}>{t('kbHints')} · ? {t('shortcuts')}</div>
      </div>

      {blockedInfo && (
        <Modal title={t('blockedPinTitle')} onClose={() => setBlockedInfo(null)}>
          <p style={{ marginBottom: 10 }}><Icon name="warn" size={14} /> {t('blockedPinHint')}{blockedInfo?.blocked_reason ? ` — ${blockedInfo.blocked_reason}` : ''}</p>
          <div className="field"><label>{t('managerPin')}</label>
            <input type="password" inputMode="numeric" autoFocus onKeyDown={e => {
              if (e.key === 'Enter') { setBlockedPin(e.target.value); setBlockedInfo(null); setRetryTick(x => x + 1); }
            }} onChange={e => setBlockedPin(e.target.value)} />
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => { setBlockedInfo(null); setRetryTick(x => x + 1); }}>{t('confirm')}</button>
        </Modal>
      )}

      {payModal && (
        <PaymentModal total={total} customer={customers.find(c => c.id === customerId) || null} onClose={() => setPayModal(false)} onPaid={onPaid}
          onBlocked={(data) => setBlockedInfo(data)} retryTick={retryTick}
          withManager={withManager} canDefer={isManager || !!perms?.deferred?.sell} onPrintWarn={warnPrint}
          buildOrderBody={buildOrderBody} customerRequired={customerId}
          onOfflineQueued={() => { setPayModal(false); resetCart(); refreshOutbox(); showToast(t('offlineQueued')); }} />
      )}

      {paidFlash && (
        <div className="pay-success">
          <div className="ps-ring" />
          <div className="ps-check"><Icon name="check" size={54} strokeWidth={3} /></div>
          <div className="ps-text">{t('paymentDone')}</div>
          <div className="ps-amt">{fmtMoney(paidFlash.total)}</div>
        </div>
      )}

      {pinAction && (
        <ManagerPinModal
          onClose={() => setPinAction(null)}
          onApproved={(a) => { const f = pinAction; setPinAction(null); f(a); }} />
      )}

      {heldModal && (
        <Modal title={`${t('heldOrders')} (${heldOrders.length})`} onClose={() => setHeldModal(false)}>
          {[...heldOrders].sort((a, b) => a.created_at < b.created_at ? -1 : 1).map(o => {
            const mins = Math.max(0, Math.round((Date.now() - new Date((o.created_at || '').replace(' ', 'T'))) / 60000));
            const age = mins < 60 ? `${mins} ${t('minutesShort')}` : `${Math.floor(mins / 60)}${t('hoursShort')} ${mins % 60}${t('minutesShort')}`;
            const tone = mins < 15 ? 'green' : mins < 60 ? 'amber' : 'red';
            return (
              <button key={o.id} className="held-row" onClick={() => { setHeldModal(false); withManager((a) => resumeOrder(o, a)); }}>
                <span className="held-main">
                  <strong style={{ fontFamily: 'monospace' }}>{o.receipt_no}</strong>
                  <span className="held-sub">{o.customer_name || '—'}{o.table_name ? ` · ${o.table_name}` : ''}{o.notes ? <span className="cl-note"> · {o.notes}</span> : null}</span>
                </span>
                <span className="held-side">
                  <Badge tone={tone}>{age}</Badge>
                  <strong>{fmtMoney(o.total)}</strong>
                  <button className="cl-del" style={{ position: 'static' }} title={t('voidOrder')} onClick={(e) => {
                    e.stopPropagation();
                    if (confirmVoidId === o.id) { setConfirmVoidId(null); setVoidReason(''); setVoidReasonId(o.id); }
                    else { setConfirmVoidId(o.id); setTimeout(() => setConfirmVoidId(v => v === o.id ? null : v), 3000); }
                  }}>{confirmVoidId === o.id ? t('confirmVoid') : <Icon name="x" size={15} />}</button>
                </span>
              </button>
            );
          })}
        </Modal>
      )}

      {voidReasonId && (
        <Modal title={t('voidOrder')} onClose={() => setVoidReasonId(null)}>
          <div className="field">
            <label>{t('voidReasonOptional')}</label>
            <input value={voidReason} onChange={e => setVoidReason(e.target.value)} placeholder={t('voidReasonHint')} autoFocus />
          </div>
          <button className="btn btn-danger" style={{ width: '100%' }} onClick={() => {
            const id = voidReasonId, r = voidReason.trim();
            setVoidReasonId(null); setHeldModal(false);
            withManager((a) => voidHeld(id, a, r));
          }}>{t('voidOrder')}</button>
        </Modal>
      )}

      {editProduct && (
        <Modal title={`${t('quickEdit')}: ${lang === 'ar' ? editProduct.name_ar : editProduct.name_en}`} onClose={() => setEditProduct(null)}>
          <div className="field"><label>{t('price')} ({t('egp')})</label>
            <input type="number" min="0" step="0.25" value={editPrice} onChange={e => setEditPrice(e.target.value)} /></div>
          <div className="field"><label>أقصى كمية في الطلب الواحد (فاضي = الحد العادي 100)</label>
            <input type="number" min="0" max="999" step="any" placeholder="مثال: 2 صينية / 30 كجم" value={editMax} onChange={e => setEditMax(e.target.value)} /></div>
          <div className="field"><label>{t('priceReason')}</label>
            <input value={editReason} onChange={e => setEditReason(e.target.value)} placeholder={t('priceReasonHint')} maxLength={120} /></div>
          <div className="field"><label>{t('dishIcon')}</label>
            <div className="icon-pick">
              <button type="button" className={`ip-btn${editIcon === '' ? ' on' : ''}`} title={t('iconAuto')}
                onClick={() => setEditIcon('')}><Icon name={defaultIconFor(editProduct, categories, lang)} size={18} /></button>
              {iconSet.map(n => (
                <button type="button" key={n} className={`ip-btn${editIcon === n ? ' on' : ''}`} onClick={() => setEditIcon(n)}>
                  <Icon name={n} size={18} />
                </button>
              ))}
            </div>
            <div className="hint">{t('iconHint')}</div>
          </div>
          {editProduct.track_stock === 1 && (
            <div className="field"><label>{t('stockAdjust')} ({t('current')}: {editProduct.stock})</label>
              <input type="number" step="1" placeholder="+10 / -3" value={editDelta} onChange={e => setEditDelta(e.target.value)} /></div>
          )}
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={saveQuickEdit}>{t('save')}</button>
        </Modal>
      )}

      {receiptOrder && (
        <Modal title={t('receipt')} onClose={() => setReceiptOrder(null)}>
          <ReceiptPaper order={receiptOrder} settings={settings} />
          <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
            <button className="btn btn-dark" style={{ flex: 1 }} onClick={() => window.print()}>{t('print')}</button>
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => setReceiptOrder(null)}>{t('newOrder')}</button>
          </div>
        </Modal>
      )}
      {/* v3.57: نسخة الطباعة على ورق عادي — مخفية على الشاشة، هي اللي بتطلع في الورق */}
      {receiptOrder && <ReceiptPrintCopy order={receiptOrder} settings={settings} />}

      {returnModal && <ReturnModal withManager={withManager} onClose={() => setReturnModal(false)} onDone={() => { refreshLowStock(); loadProducts(search, activeCat); }} />}
      {showShortcuts && (
        <Modal title={t('shortcuts')} onClose={() => setShowShortcuts(false)}>
          {[['F2', t('shortcutSearch')], ['F9', t('shortcutPay')], ['Enter', t('shortcutEnter')], ['Esc', t('shortcutEsc')], ['?', t('shortcutHelp')]].map(([k, d]) => (
            <div className="shortcut-row" key={k}><kbd>{k}</kbd><span>{d}</span></div>
          ))}
        </Modal>
      )}
      {quickCust && <QuickCustomerModal onClose={() => setQuickCust(false)} onAdded={(c) => { setCustomers(prev => [...prev, c].sort((a, b) => a.id - b.id)); setCustomerId(c.id); setQuickCust(false); showToast(t('customerAdded')); }} />}
      {weightItem && <WeightModal p={weightItem} onClose={() => setWeightItem(null)} onAdd={(q, pr) => {
        const wi = weightItem;
        setWeightItem(null);
        if (hasMethods(wi)) setMethodItem({ p: wi, qty: q, price: pr });
        else addToCart(wi, q, pr);
      }} />}
      {methodItem && <MethodModal info={methodItem} methods={methods} onClose={() => setMethodItem(null)} onPick={({ cook_method, note }) => {
        const mi = methodItem;
        setMethodItem(null);
        addToCart(mi.p, mi.qty, mi.price, { cook_method, note });
      }} />}
    </div>
  );
}

// cooking-method picker (تسوية): fixed-code chips + 'special'. The note field is always
// open: optional with any method, REQUIRED with 'special' (save blocked while empty).
// A method is a cooking choice only — the price never changes. Only the code goes to cost.
function MethodModal({ info, methods = [], onClose, onPick }) {
  const { t } = useLang();
  const [method, setMethod] = useState('special');
  const [note, setNote] = useState('');
  // DB catalog drives the chips; the static five are the offline fallback. special is always last.
  const codes = methods.length ? methods.filter(m => m.code !== 'special').map(m => m.code) : ['grill', 'fry', 'oven', 'tagen'];
  const chipLabel = (c) => { const m = methods.find(x => x.code === c); return m ? m.name_ar : t(`mod_${c}`); };
  const isSpecial = method === 'special';
  const canSave = (method != null && !isSpecial) || note.trim().length > 0;
  const confirm = () => { if (canSave) onPick({ cook_method: method, note: note.trim() || null }); };
  return (
    <Modal title={`${t('chooseMethod')} — ${info.p.name_ar || info.p.name}`} onClose={onClose}>
      <div className="cats-strip" style={{ marginBottom: 12, flexWrap: 'wrap', overflowX: 'visible' }}>
        {codes.map(c => (
          <button key={c} className={`cat-chip${method === c ? ' active' : ''}`} onClick={() => setMethod(c)}>{chipLabel(c)}</button>
        ))}
        <button className={`cat-chip${isSpecial ? ' active' : ''}`} onClick={() => setMethod('special')}>{chipLabel('special') === 'special' ? t('mod_special') : chipLabel('special')}</button>
      </div>
      <div className="field">
        <label>{t('methodNote')}{!isSpecial && ` (${t('optional')})`}</label>
        <input autoFocus value={note} onChange={e => setNote(e.target.value)} placeholder={isSpecial ? t('specialNotePh') : t('methodNotePh')} maxLength={100}
          onKeyDown={e => { if (e.key === 'Enter') confirm(); }} />
      </div>
      <button className="btn btn-primary" style={{ width: '100%' }} disabled={!canSave} onClick={confirm}>{t('save')}</button>
    </Modal>
  );
}

function WeightModal({ p, onClose, onAdd }) {
  const { t, lang, fmtMoney } = useLang();
  const [w, setW] = useState('');
  const [priceStr, setPriceStr] = useState(p.daily_price && p.price > 0 ? String(p.price) : '');
  const qty = Number(w);
  const priceNum = Number(priceStr);
  return (
    <Modal title={p.daily_price
      ? `${lang === 'ar' ? p.name_ar : p.name_en} · ${t('dailyPrice')}`
      : `${lang === 'ar' ? p.name_ar : p.name_en} · ${fmtMoney(p.price)} / ${t('kg')}`} onClose={onClose}>
      {p.daily_price ? (
        <>
          <div className="field">
            <label>{t('pricePerKg')}</label>
            <input autoFocus type="number" min="0" step="0.25" value={priceStr} onChange={e => setPriceStr(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && qty > 0 && priceNum > 0) onAdd(qty, priceNum); }} />
          </div>
          <div className="field">
            <label>{t('weightInKg')}</label>
            <input type="number" min="0" step="0.05" value={w} onChange={e => setW(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && qty > 0 && priceNum > 0) onAdd(qty, priceNum); }} />
          </div>
        </>
      ) : (
        <div className="field">
          <label>{t('weightInKg')}</label>
          <input autoFocus type="number" min="0" step="0.05" value={w} onChange={e => setW(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && qty > 0) onAdd(qty); }} />
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        {[0.25, 0.5, 0.75, 1, 1.5, 2].map(x => (
          <button key={x} className={`cat-chip${qty === x ? ' active' : ''}`} onClick={() => setW(String(x))}>{x}</button>
        ))}
      </div>
      <div className="t-row grand" style={{ margin: '12px 0' }}><span>{t('total')}</span><span>{fmtMoney((qty > 0 ? qty : 0) * (p.daily_price ? priceNum : p.price))}</span></div>
      {p.daily_price && !(priceNum > 0) && (
        <div style={{ fontSize: '.82rem', color: 'var(--warning, #B7791F)', fontWeight: 700, marginBottom: 8 }}>{t('dailyPriceMissing')}</div>
      )}
      <button className="btn btn-primary" style={{ width: '100%' }} disabled={!(qty > 0) || (p.daily_price && !(priceNum > 0))}
        onClick={() => onAdd(qty, p.daily_price ? priceNum : null)}>{t('add')}</button>
    </Modal>
  );
}

function QuickCustomerModal({ onClose, onAdded }) {
  const { t } = useLang();
  const [f, setF] = useState({ name: '', phone: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!f.name.trim() || busy) return;
    setBusy(true);
    try { onAdded(await api.post('/customers', { name: f.name.trim(), phone: f.phone.trim() || null })); }
    catch (e) { alert(e.message); setBusy(false); }
  };
  return (
    <Modal title={t('addCustomer')} onClose={onClose}>
      <div className="field"><label>{t('name')}</label>
        <input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} onKeyDown={e => e.key === 'Enter' && save()} autoFocus /></div>
      <div className="field"><label>{t('phone')}</label>
        <input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} onKeyDown={e => e.key === 'Enter' && save()} /></div>
      <button className="btn btn-primary" style={{ width: '100%' }} onClick={save} disabled={!f.name.trim() || busy}>{t('save')}</button>
    </Modal>
  );
}

function PaymentModal({ total, customer, onClose, onPaid, buildOrderBody, customerRequired, onOfflineQueued, onBlocked, retryTick, withManager = (f) => f(), canDefer = false, onPrintWarn = () => {} }) {
  const { t, fmtMoney } = useLang();
  const { showToast, settings } = useApp();
  const [method, setMethod] = useState(() => ['cash', 'card', 'vodafone_cash', 'instapay'].includes(settings?.default_payment_method) ? settings.default_payment_method : 'cash');
  // forgiving default for non-technical cashiers: the received amount starts at the
  // exact bill, so تأكيد الدفع is one tap away; the cashier only edits when the
  // customer hands over different cash (change is shown live below).
  const [cashGiven, setCashGiven] = useState(() => String(Math.round(total * 100) / 100));
  const [splits, setSplits] = useState([]);
  const [splitCount, setSplitCount] = useState('');
  const [busy, setBusy] = useState(false);
  // v3.63: رد السيرفر بيظهر جوه النافذة اللي المستخدم واقف فيها — مش شريط في الخلفية
  const [payErr, setPayErr] = useState(null);
  const [usePoints, setUsePoints] = useState(false);
  const pts = Math.floor(customer?.loyalty_points || 0);
  const redeem = usePoints ? Math.min(pts, Math.ceil(total)) : 0;
  const effectiveTotal = Math.max(0, Math.round((total - redeem) * 100) / 100);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Enter' || busy) return;
      if (method !== 'cash') { e.preventDefault(); submit(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const splitsSum = splits.reduce((s, p) => s + p.amount, 0);
  const remaining = Math.round((effectiveTotal - splitsSum) * 100) / 100;

  const paymentsToSend = () => {
    if (effectiveTotal <= 0) return []; // points covered the whole bill
    if (method === 'cash') {
      const given = Number(cashGiven) || 0;
      return [...splits, { method: 'cash', amount: Math.min(given || effectiveTotal, remaining) }];
    }
    return [...splits, { method, amount: remaining }];
  };

  const addSplit = () => {
    if (method === 'cash') {
      const given = Math.min(Number(cashGiven) || 0, remaining);
      if (given > 0) setSplits(s => [...s, { method: 'cash', amount: given }]);
    } else {
      setSplits(s => [...s, { method, amount: remaining }]);
    }
    // prefill the remaining balance so the next confirmation stays one tap
    setCashGiven(String(Math.round((remaining - (method === 'cash' ? Math.min(Number(cashGiven) || 0, remaining) : remaining)) * 100) / 100));
  };

  const given = method === 'cash' ? (Number(cashGiven) || 0) : remaining;
  const change = method === 'cash' && given >= remaining ? Math.round((given - remaining) * 100) / 100 : 0;

  const confirm = async (approval) => {
    if (method === 'deferred' && !customer) { setPayErr({ msg: t('errDeferredNeedsCustomer'), code: '' }); return; }
    setBusy(true); setPayErr(null);
    try {
      const order = await api.post('/orders', buildOrderBody(), approvalHeaders());
      clearManager();
      const paid = await api.post(`/orders/${order.id}/pay`, { payments: paymentsToSend(), redeem_points: redeem }, approval?.token ? { 'X-Manager-Approval': approval.token } : undefined);
      onPrintWarn(paid);
      onPaid(paid);
    } catch (e) {
      if (isOfflineError(e)) {
        // credit needs the server: the balance and the ceiling are checked there
        if (method === 'deferred') { showToast(t('deferredNeedsOnline'), true); setBusy(false); return; }
        queueSale({ orderBody: buildOrderBody(), payments: paymentsToSend(), redeem_points: redeem });
        onOfflineQueued();
        return;
      }
      if (e.status === 423) { onBlocked?.(e.data); setBusy(false); return; }
      setPayErr({ msg: e.message || String(e), code: (e.data && e.data.code) || (e.status ? 'HTTP ' + e.status : '') });
      setBusy(false);
    }
  };

  // آجل is hidden unless top management turned it on in Settings (server refuses it either way)
  const deferredOn = String((settings && settings.deferred_enabled) ?? '0') === '1';
  const methods = [
    ['cash', 'cash'], ['card', 'wallet'], ['vodafone_cash', 'wallet'], ['instapay', 'bolt'], ...(deferredOn ? [['deferred', 'hand-coins']] : [])
  ];

  // one entry point for the confirm button, Enter and the retry tick:
  // on-account sales go through the manager gate when the till user cannot sell credit
  const submit = (approval) => {
    if (approval !== undefined) return confirm(approval);
    if (method === 'deferred' && !deferredOn) return showToast('البيع بالآجل مقفول. الإدارة العليا بس تقدر تفعّله', true);
    if (method === 'deferred' && !customer) return showToast(t('errDeferredNeedsCustomer'), true);
    if (method === 'deferred' && !canDefer) return withManager((a) => confirm(a));
    return confirm();
  };

  useEffect(() => { if (retryTick > 0) confirm(); }, [retryTick]);

  return (
    <Modal title={`${t('payment')} — ${fmtMoney(total)}`} onClose={onClose}>
      {pts > 0 && (
        <button className={`cat-chip${usePoints ? ' active' : ''}`} style={{ width: '100%', marginBottom: 10, padding: '10px 12px' }} onClick={() => setUsePoints(v => !v)}>
          {t('usePoints')} · {pts} {t('points')} → −{fmtMoney(Math.min(pts, Math.ceil(total)))}
        </button>
      )}
      {usePoints && (
        <div style={{ marginBottom: 10 }}>
          <div className="t-row" style={{ padding: '4px 0' }}><span>{t('loyaltyDiscount')} ({redeem} {t('points')})</span><span>{fmtMoney(redeem)}</span></div>
          <div className="t-row grand" style={{ fontSize: '1.05rem' }}><span>{t('netDue')}</span><span>{fmtMoney(effectiveTotal)}</span></div>
        </div>
      )}
      <div className="pay-methods">
        {methods.map(([m, icon]) => (
          <button key={m} className={`pay-method${method === m ? ' active' : ''}${m === 'deferred' ? ' wide' : ''}`} onClick={() => setMethod(m)}>
            <span className="pm-icon"><Icon name={icon} size={22} /></span>{t(m)}
          </button>
        ))}
      </div>

      {splits.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          {splits.map((s, i) => (
            <div className="t-row" key={i} style={{ padding: '4px 0' }}>
              <span>{t(s.method)}</span>
              <span>{fmtMoney(s.amount)} <button className="cl-del" style={{ minWidth: 34, minHeight: 34 }} onClick={() => setSplits(x => x.filter((_, y) => y !== i))}><Icon name="x" size={14} /></button></span>
            </div>
          ))}
          <div className="t-row grand" style={{ fontSize: '1.05rem' }}><span>{t('remaining')}</span><span>{fmtMoney(remaining)}</span></div>
        </div>
      )}

      {/* split-bill helper (coordinator item #9): integer piastres, remainder +1pt to first shares; suggestion only — the cashier confirms each share */}
      <div style={{ margin: '4px 0 12px', padding: 10, border: '1.5px dashed var(--line)', borderRadius: 10 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: '.85rem', fontWeight: 700 }}>{t('splitBill')}</span>
          <input type="number" min="2" max="20" value={splitCount} onChange={e => setSplitCount(e.target.value.replace(/\D/g, ''))}
            placeholder="2" style={{ width: 64, padding: '6px 8px', border: '1.5px solid var(--line)', borderRadius: 8 }} />
          <span style={{ fontSize: '.78rem', color: 'var(--muted)' }}>{t('splitPeople')}</span>
        </div>
        {Number(splitCount) >= 2 && remaining > 0 && (
          <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {splitBill(LE(remaining), Number(splitCount)).map((share, i) => (
                <button key={i} className="cat-chip" onClick={() => setSplits(x => [...x, { method, amount: share / 100 }])}>
                  {fmtMoney(share / 100)}
                </button>
              ))}
            </div>
            <div style={{ fontSize: '.72rem', color: 'var(--muted)', marginTop: 6 }}>
              {t('howCalculated')}: {fmtMoney(remaining)} ÷ {splitCount} = {fmtMoney(Math.floor(LE(remaining) / Number(splitCount)) / 100)}
              {LE(remaining) % Number(splitCount) > 0 ? ` + ${LE(remaining) % Number(splitCount)} ${t('piastresOnFirst')}` : ''}
            </div>
          </>
        )}
      </div>

      {method === 'cash' && (
        <>
          <div className="quick-cash">
            {[...new Set([Math.ceil(remaining), Math.ceil(remaining / 50) * 50, 50, 100, 200, 500].filter(v => v >= Math.ceil(remaining)))].slice(0, 5).map((v, i) => (
              <button key={i} onClick={() => setCashGiven(String(v))}>{i === 0 ? t('exact') : v}</button>
            ))}
          </div>
          <input className="big-input" type="number" min="0" placeholder={t('cashReceived')}
            value={cashGiven} onChange={e => setCashGiven(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !busy && (Number(cashGiven) || 0) >= remaining) confirm(); }} autoFocus />
          <div className="cash-pad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'].map(k => (
              <button key={k} onClick={() => setCashGiven(v => {
                if (k === 'back') return v.slice(0, -1);
                if (k === '.' && v.includes('.')) return v;
                const next = v + k;
                return next.replace(/^(\d+)\.(\d{2}).*$/, '$1.$2');
              })}>{k === 'back' ? <Icon name="backspace" size={20} /> : k}</button>
            ))}
          </div>
          {given > 0 && (
            <div className={`change-box ${given >= remaining ? 'ok' : 'short'}`}>
              {given >= remaining ? `${t('change')}: ${fmtMoney(change)}` : `${t('remaining')}: ${fmtMoney(remaining - given)}`}
            </div>
          )}
        </>
      )}
      {method === 'deferred' && (
        <div style={{ margin: '4px 0 12px', padding: 10, border: '1.5px solid var(--line)', borderRadius: 10, background: 'var(--surface-2, transparent)' }}>
          {customer ? (
            <>
              <div className="t-row" style={{ padding: '4px 0' }}><span>{customer.name}</span><span>{t('deferredBalance')}: {fmtMoney(customer.deferred || 0)}</span></div>
              <div className="t-row grand" style={{ fontSize: '1.05rem' }}><span>{t('deferredAfterSale')}</span><span style={{ color: 'var(--danger)' }}>{fmtMoney(Math.round(((customer.deferred || 0) + remaining) * 100) / 100)}</span></div>
            </>
          ) : (
            <div className="change-box short">{t('errDeferredNeedsCustomer')}</div>
          )}
          {!canDefer && <div style={{ fontSize: '.74rem', color: 'var(--muted)', marginTop: 6 }}>{t('deferredNeedsManager')}</div>}
        </div>
      )}
      {payErr && (
        <div className="form-err" role="alert">
          <Icon name="alert" size={18} />
          <span style={{ flex: 1 }}>{payErr.msg}</span>
          {payErr.code ? <span className="form-err-code">{payErr.code}</span> : null}
        </div>
      )}
      <div style={{ display: 'flex', gap: 10 }}>
        <button className="btn btn-primary pay-confirm" style={{ flex: 1 }} disabled={busy || (method === 'cash' && given < remaining) || (method === 'deferred' && !customer)} onClick={() => submit()}>
          {t('confirmPayment')}
        </button>
        {remaining > 0 && <button className="btn btn-ghost" onClick={addSplit}>{t('addPayment')}</button>}
      </div>
    </Modal>
  );
}

export function ReturnModal({ onClose, onDone, initialOrder = null, withManager = (f) => f() }) {
  const { t, fmtMoney } = useLang();
  const { showToast } = useApp();
  const [ref, setRef] = useState('');
  const [order, setOrder] = useState(initialOrder);
  const [sel, setSel] = useState({});
  const [refundMethod, setRefundMethod] = useState('cash');
  // v3.63: الافتراضي = طريقة الدفع الأصلية للفاتورة (كان دايماً كاش → السيرفر يرفض refund_exceeds_cash)
  const [retErr, setRetErr] = useState(null);
  const originalMethod = (o) => { const p = ((o && o.payments) || []).find(x => !String(x.method).startsWith('refund_')); return p ? p.method : ''; };
  useEffect(() => { const m = originalMethod(order); if (m) setRefundMethod(m); setRetErr(null); }, [order && order.id]);
  const [returnReason, setReturnReason] = useState('');
  const [busy, setBusy] = useState(false);

  const find = async () => {
    try {
      const list = await api.get('/orders?limit=200');
      const found = list.find(o => o.receipt_no === ref.trim());
      if (!found) return showToast(t('noResults'), true);
      const full = await api.get(`/orders/${found.id}`);
      if (full.status !== 'paid' && full.status !== 'partially_returned') return showToast(t(full.status === 'void' ? 'voided' : full.status), true);
      setOrder(full);
      setSel({});
    } catch (e) { showToast(e.message, true); }
  };

  const confirmReturn = async (approval) => {
    const items = Object.entries(sel).filter(([, q]) => Number(q) > 0).map(([id, q]) => ({ order_item_id: Number(id), qty: Number(q) }));
    if (!items.length) { setRetErr({ msg: t('returnQty'), code: '' }); return; }
    setBusy(true); setRetErr(null);
    try {
      const res = await api.post(`/orders/${order.id}/return`, { items, refund_method: refundMethod, reason: returnReason.trim() || undefined }, approval ? { 'X-Manager-Approval': approval.token } : undefined);
      showToast(`${t('refunds')}: ${fmtMoney(res.refund)}`);
      onDone();
      onClose();
    } catch (e) { setRetErr({ msg: e.message || String(e), code: (e.data && e.data.code) || (e.status ? 'HTTP ' + e.status : '') }); setBusy(false); }
  };

  return (
    <Modal title={t('returnOrder')} onClose={onClose} wide>
      {!order ? (
        <>
          <div className="field">
            <label>{t('findReceipt')}</label>
            <input value={ref} onChange={e => setRef(e.target.value)} onKeyDown={e => e.key === 'Enter' && find()} placeholder="TN-000001" autoFocus />
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={find}>{t('confirm')}</button>
        </>
      ) : (
        <>
          <div className="t-row" style={{ marginBottom: 10 }}><span>{order.receipt_no}</span><span>{fmtMoney(order.total)}</span></div>
          {order.items.map(it => {
            const maxRet = it.qty - it.returned_qty;
            return (
              <div className="cart-line" key={it.id}>
                <div className="cl-info">
                  <div className="cl-name">{it.name}</div>
                  <div className="cl-price" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>{fmtMoney(it.unit_price)} × {it.qty} {it.returned_qty > 0 && <><Icon name="undo" size={12} />{it.returned_qty}</>}</div>
                </div>
                <div className="cl-qty">
                  <input type="number" min="0" max={maxRet} step={it.unit === 'كجم' ? 0.5 : 1}
                    value={sel[it.id] || ''} placeholder="0"
                    disabled={maxRet <= 0}
                    onChange={e => setSel(s => ({ ...s, [it.id]: Math.min(Number(e.target.value), maxRet) }))} />
                </div>
              </div>
            );
          })}
          <div className="field" style={{ marginTop: 14 }}>
            <label>{t('returnReason')}</label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {['reasonDamaged', 'reasonWrongOrder', 'reasonChangedMind'].map(k => (
                <button key={k} className={`cat-chip${returnReason === t(k) ? ' active' : ''}`} onClick={() => setReturnReason(r => r === t(k) ? '' : t(k))}>{t(k)}</button>
              ))}
            </div>
            <input value={returnReason} onChange={e => setReturnReason(e.target.value.slice(0, 120))} placeholder={t('returnReasonHint')} />
          </div>
          <div className="field" style={{ marginTop: 14 }}>
            <label>{t('refundMethod')}</label>
            <select value={refundMethod} onChange={e => setRefundMethod(e.target.value)}>
              <option value="cash">{t('cash')}</option>
              <option value="card">{t('card')}</option>
              <option value="vodafone_cash">{t('vodafone_cash')}</option>
              <option value="instapay">{t('instapay')}</option>
            </select>
          </div>
          {originalMethod(order) && (
            <div style={{ fontSize: '.78rem', color: 'var(--muted)', marginTop: 6, fontWeight: 700 }}>
              {t('paidAmount')}: {t(originalMethod(order))}
            </div>
          )}
          {retErr && (
            <div className="form-err" role="alert">
              <Icon name="alert" size={18} />
              <span style={{ flex: 1 }}>{retErr.msg}</span>
              {retErr.code ? <span className="form-err-code">{retErr.code}</span> : null}
            </div>
          )}
          <button className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={() => withManager(confirmReturn)}>{t('confirmReturn')}</button>
        </>
      )}
    </Modal>
  );
}
