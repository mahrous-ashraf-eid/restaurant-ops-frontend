import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { createPortal } from 'react-dom';
import { useLang, demoOn } from './i18n.jsx';
import Icon from './Icon.jsx';
import { api } from './api.js';

// mobile tables -> cards: copies each thead label onto its column cells as
// data-label so the .cardify CSS can show "label: value" rows under 700px.
export function useCardify() {
  const moRef = useRef(null);
  const apply = (table) => {
    const heads = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach(tr => {
      [...tr.children].forEach((td, i) => {
        if (td.hasAttribute('colspan')) return;
        if (heads[i] != null && heads[i] !== '') td.setAttribute('data-label', heads[i]);
      });
    });
  };
  return (node) => {
    if (moRef.current) { moRef.current.disconnect(); moRef.current = null; }
    if (node) {
      apply(node);
      moRef.current = new MutationObserver(() => apply(node));
      moRef.current.observe(node, { childList: true, subtree: true });
    }
  };
}

export function Modal({ title, onClose, children, wide }) {
  React.useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal${wide ? ' wide' : ''}`} onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="modal-x" onClick={onClose} aria-label="close"><Icon name="x" size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// Manager PIN gate: wraps a sensitive action (discount / void / refund).
// onApproved(managerName) fires after the server verifies a manager's PIN.
// v3.81: نافذة تأكيد جوه التطبيق بدل window.confirm/alert.
// window.confirm() بيوقف التاب كله لحد ما حد يدوس بالإيد، ومش قابل للاختبار من غير دوس.
// كل زرار ليه data-testid عشان المسار يبقى قابل للاختبار من غير ما حد يدوس.
export function Confirm({ title = 'تأكيد', message, confirmLabel = 'أيوه', cancelLabel = 'إلغاء', tone = 'primary', busy = false, onConfirm, onCancel, testid = 'confirm' }) {
  React.useEffect(() => {
    const h = (e) => { if (e.key === 'Enter' && !busy) { e.preventDefault(); onConfirm(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [busy, onConfirm]);
  return (
    <Modal title={title} onClose={busy ? () => {} : onCancel}>
      <div className="confirm-msg" data-testid={testid + '-msg'}>{message}</div>
      <div className="confirm-actions">
        <button type="button" className="btn btn-ghost" data-testid={testid + '-cancel'} disabled={busy} onClick={onCancel}>{cancelLabel}</button>
        <button type="button" className={'btn btn-' + tone} data-testid={testid + '-ok'} disabled={busy} onClick={onConfirm}>{busy ? '…' : confirmLabel}</button>
      </div>
    </Modal>
  );
}

export function ManagerPinModal({ onApproved, onClose }) {
  const { t } = useLang();
  const [pin, setPin] = useState('');
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (val) => {
    setBusy(true);
    try {
      const r = await api.post('/auth/verify-manager', { pin: val });
      onApproved({ token: r.approval_token, name: r.manager, role_label: r.role_label });
    } catch (e) {
      setErr(true); setPin(''); setBusy(false);
      setTimeout(() => setErr(false), 1400);
    }
  };
  const press = (d) => {
    const next = (pin + d).slice(0, 4);
    setPin(next);
    if (next.length === 4) submit(next);
  };
  return (
    <Modal title={t('managerPinTitle')} onClose={onClose}>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-15)', marginBottom: 14 }}>{t('managerPinHint')}</p>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginBottom: 14 }}>
        {[0, 1, 2, 3].map(i => (
          <span key={i} style={{ width: 15, height: 15, borderRadius: 'var(--fh-r-card)', border: '2px solid ' + (err ? 'var(--danger)' : 'var(--primary)'), background: pin.length > i ? (err ? 'var(--danger)' : 'var(--primary)') : 'transparent', transition: 'all .12s' }} />
        ))}
      </div>
      {err && <div style={{ color: 'var(--danger)', fontWeight: 700, textAlign: 'center', marginBottom: 10, fontSize: 'var(--fh-fs-15)' }}>{t('wrongManagerPin')}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'].map((d, i) => (
          d === '' ? <span key={i} /> :
            <button key={i} disabled={busy}
              style={{ minHeight: 52, background: 'var(--bg)', border: '1.5px solid var(--line)', borderRadius: 'var(--fh-r-btn)', fontWeight: 800, fontSize: 'var(--fh-fs-20)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              onClick={() => d === 'back' ? setPin(p => p.slice(0, -1)) : press(d)}>
              {d === 'back' ? <Icon name="backspace" size={20} /> : d}
            </button>
        ))}
      </div>
    </Modal>
  );
}

// Mounts children at <body> for printing: hides the app and prints only this content.
export function PrintPortal({ children, className = '' }) {
  useEffect(() => {
    document.body.classList.add('has-print-portal');
    return () => document.body.classList.remove('has-print-portal');
  }, []);
  return createPortal(<div className={`print-portal-root${className ? ` ${className}` : ''}`}>{children}</div>, document.body);
}

// v3.57: نسخة الإيصال اللي بتطبع على ورق عادي. بتتحط في body (مش جوه الشاشة) فبتطلع في مسار
// الصفحة العادي: من غير هيدر ولا قائمة ولا زراير، وبمقاس A4. مخفية على الشاشة، بتظهر في الطباعة بس.
export function ReceiptPrintCopy({ order, settings }) {
  if (!order) return null;
  return <PrintPortal className="receipt-portal"><ReceiptPaper order={order} settings={settings} /></PrintPortal>;
}

export function Badge({ tone = 'gray', children }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function OrderStatusBadge({ status }) {
  const { t } = useLang();
  const map = {
    held: ['gray', t('held')],
    paid: ['green', t('paid')],
    void: ['red', t('voided')],
    returned: ['red', t('returnedStatus')],
    partially_returned: ['amber', t('partiallyReturned')]
  };
  const [tone, label] = map[status] || ['gray', status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function PaymentMethodLabel({ method }) {
  const { t } = useLang();
  const base = method.replace('refund_', '');
  const label = t(base);
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>{method.startsWith('refund_') && <Icon name="undo" size={13} />}{label}</span>;
}

// Arabic floor names + cooking-method labels (mirror of server/modifiers.js)
const FLOORS_AR = ['الأرضي', 'الأول', 'التاني', 'التالت', 'الرابع', 'الخامس', 'السادس'];
export function floorName(n, lang = 'ar') {
  if (n === null || n === undefined || n === '') return null;
  const i = Number(n);
  if (!Number.isInteger(i) || i < 0) return null;
  if (lang === 'ar') return FLOORS_AR[i] ? `الدور ${FLOORS_AR[i]}` : `الدور ${i}`;
  return i === 0 ? 'Ground floor' : `Floor ${i}`;
}
export function methodLabel(code, t) {
  return code ? t(`mod_${code}`) : '';
}
// trimmed grid numbers like the reference paper: 950.00 -> 950, 338.40 -> 338.4
export function trimNum(n) {
  const v = Number(n) || 0;
  return v.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}

export function ReceiptPaper({ order, settings }) {
  const { lang, t, fmtMoney } = useLang();
  const [qr, setQr] = useState('');
  const [qrErr, setQrErr] = useState(false);
  useEffect(() => {
    if (!order) return;
    let on = true;
    setQrErr(false); setQr('');
    // v3.60: هامش أبيض (quiet zone) 4 موديول حوالين الرمز — من غيره كتير من الموبايلات مش بتقراه.
    // ومفيش صورة بديلة لو التوليد فشل: الفشل بيظهر على الشاشة والورق وفي الكونسول.
    const isDemo = !!(order.demo || demoOn());
    const payload = `${isDemo ? 'DEMO|' : ''}demo|${order.receipt_no}|${Number(order.total || 0).toFixed(2)}`;
    QRCode.toDataURL(payload, { margin: 4, width: 290, errorCorrectionLevel: 'M' })
      .then(u => { if (on) setQr(u); })
      .catch((e) => { console.error('receipt-qr-failed', e); if (on) setQrErr(true); });
    return () => { on = false; };
  }, [order?.receipt_no, order?.total]);
  if (!order) return null;
  const cleanName = (s) => String(s || '').replace(/\s*-\s*نسخة تجريبية\s*$/, '');
  const storeName = cleanName(lang === 'ar' ? settings.store_name_ar : (settings.store_name_en || settings.store_name_ar));
  const footer = cleanName(lang === 'ar' ? settings.receipt_footer_ar : (settings.receipt_footer_en || settings.receipt_footer_ar));
  const pays = (order.payments || []).filter(p => !p.method.startsWith('refund_'));
  const paid = pays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const change = paid - (Number(order.total) || 0);
  return (
    <div className="receipt-paper" id="receipt-paper">
      <img className="r-logo" src="/logo-thermal.png" alt="" />
      <h4>{storeName}</h4>
      <div className="r-band">{order.branch_name || order.branch || ''}</div>
      <div style={{ textAlign: 'center' }}>
        <span className="r-seqbox">{order.daily_seq || order.receipt_no}</span>
        <div className="r-band r-seqtype-band">{t(order.order_type === 'dine_in' ? 'dineIn' : order.order_type)}</div>
      </div>
      <table className="r-info"><tbody>
        <tr><td className="r-ilabel">{t('shift')}</td><td className="r-ival">{order.shift_id || '—'}</td></tr>
        {order.table_name && <tr><td className="r-ilabel">{t('table')}</td><td className="r-ival">{order.table_name}</td></tr>}
        {order.table_floor != null && <tr><td className="r-ilabel">{t('floor')}</td><td className="r-ival">{order.floor_name || floorName(order.table_floor, lang)}</td></tr>}
        {order.captain_name && <tr><td className="r-ilabel">{t('captain')}</td><td className="r-ival">{order.captain_name}</td></tr>}
        <tr><td className="r-ilabel">{t('dateLabel')}</td><td className="r-ival" dir="ltr">{String(order.paid_at || order.created_at || '').split(' ')[0]}</td></tr>
        <tr><td className="r-ilabel">{t('time')}</td><td className="r-ival" dir="ltr">{String(order.paid_at || order.created_at || '').split(' ')[1] || ''}</td></tr>
        <tr><td className="r-ilabel">{t('cashier')}</td><td className="r-ival">{order.cashier_name || '—'}</td></tr>
        {order.customer_name ? <tr><td className="r-ilabel">{t('customer')}</td><td className="r-ival">{order.customer_name}</td></tr> : null}
        {order.order_type === 'delivery' && (order.delivery_address || order.delivery_phone) && (
          <tr><td className="r-ilabel">{t('deliveryLabel')}</td><td className="r-ival">{order.delivery_address || ''}{order.delivery_phone ? ` · ${order.delivery_phone}` : ''}</td></tr>
        )}
      </tbody></table>
      <table className="r-table">
        <thead><tr><th style={{ textAlign: 'start' }}>{t('itemName')}</th><th>{t('qtyCount')}</th><th>{t('price')}</th><th>{t('total')}</th></tr></thead>
        <tbody>
          {order.items.flatMap(it => [
            <tr key={it.id}>
              <td className="r-name">{it.name}{it.cook_method ? ` - ${it.cook_method_label || methodLabel(it.cook_method, t)}` : ''}</td>
              <td>{trimNum(it.qty)}{it.unit === 'كجم' ? ` ${t('kg')}` : ''}</td>
              <td className="r-num">{trimNum(it.unit_price)}</td>
              <td className="r-num">{trimNum(it.total)}</td>
            </tr>,
            it.note ? <tr key={`${it.id}-n`} className="r-note-row"><td colSpan="4">{it.note}</td></tr> : null,
          ])}
        </tbody>
      </table>
      <div className="r-line"><span>{t('itemsTotal')}</span><span>{fmtMoney(order.subtotal)}</span></div>
      {(order.discount_amount > 0 || order.discount_percent > 0) && (
        <div className="r-line"><span>{t('discount')}</span><span>-{fmtMoney(order.subtotal - (order.total - (order.delivery_fee || 0) - (order.service_amount || 0)))}</span></div>
      )}
      {order.delivery_fee > 0 && (
        <div className="r-line"><span>{t('deliveryFee')}</span><span>{fmtMoney(order.delivery_fee)}</span></div>
      )}
      {order.service_amount > 0 && (
        <div className="r-line"><span>خدمة</span><span>{fmtMoney(order.service_amount)}</span></div>
      )}
      {order.vat_amount > 0 && (
        <div className="r-line"><span>{t('vat')} ({order.vat_rate || settings.vat_rate}%) — {settings.tax_reg_no || '—'}</span><span>{fmtMoney(order.vat_amount)}</span></div>
      )}
      {/* الضريبة على الصالة بس (قرار المالك): الفاتورة كانت بتقرا كسطر ناقص —
          السطر ده توضيح للعميل، ومش بيلمس الحساب ولا بيغيّر أي رقم */}
      {!(order.vat_amount > 0) && order.order_type !== 'dine_in' && (
        <div className="r-line r-vat-note"><span>{order.order_type === 'delivery' ? t('noVatDelivery') : t('noVatTakeaway')}</span><span>0.00</span></div>
      )}
      <div className="r-band r-total-band"><span>{t('total')}</span> <span>{fmtMoney(order.total)}</span></div>
      {pays.length > 0 && (
        <>
          <div className="r-line"><span>{t('paidAmount')}</span><span>{fmtMoney(paid)}</span></div>
          {change > 0.004 && <div className="r-line"><span>{t('changeDue')}</span><span>{fmtMoney(change)}</span></div>}
        </>
      )}
      {order.points_redeemed > 0 && (
        <>
          <div className="r-line"><span>{t('loyaltyDiscount')} ({order.points_redeemed} ★)</span><span>-{fmtMoney(order.points_redeemed)}</span></div>
          <div className="r-line r-total"><span>{t('netDue')}</span><span>{fmtMoney(order.total - order.points_redeemed)}</span></div>
        </>
      )}
      {pays.length > 0 && (
        <>
          <div className="r-divider" />
          {/* v3.49: طريقة الدفع بتظهر دايماً — قبل كده كانت بتظهر بس لو الدفع بأكتر من طريقة */}
          {pays.map(p => (
            <div className="r-line" key={p.id}>
              <span>{t('paymentMethod')}: <PaymentMethodLabel method={p.method} /></span>
              <span>{fmtMoney(p.amount)}</span>
            </div>
          ))}
        </>
      )}
      <div className="r-hotlinelbl">{t('hotLine')}</div>
      <div className="r-hotline">{settings.hotline || '17878'}</div>
      <div className="r-band">{footer}</div>
      {qr && !qrErr && <img className="r-qr" src={qr} alt="" />}
      {qrErr && <div className="r-qr-err">{t('qrFailed')}</div>}
      <div className="r-eta">{t('etaNotSubmitted')}</div>
      {demoOn() && <div className="r-demo">{t('demoBanner')}</div>}
    </div>
  );
}

// v2.19: شرائح فروع قابلة للضغط — نفس الشكل في الكاشير والمالك والطاقم والتكاليف.
// value = [] معناها كل الفروع (بما فيها أي فرع جديد يتضاف بعدين).
export function BranchChips({ value, onChange, hint }) {
  const { t } = useLang();
  const [branches, setBranches] = useState([]);
  useEffect(() => {
    api.get('/branches/all').then(setBranches).catch(() => api.get('/branches').then(setBranches).catch(() => {}));
  }, []);
  const list = value || [];
  const toggle = (code) => onChange(list.includes(code) ? list.filter(c => c !== code) : [...list, code]);
  return (
    <div className="field">
      <label>{t('recordBranches')}</label>
      {hint !== false && <p className="hint" style={{ marginBottom: 8 }}>{hint || t('shareBranchesHint')}</p>}
      <div className="br-chips" role="group" aria-label={t('allowedBranches')}>
        <button type="button" className="br-chip" aria-pressed={list.length === 0} onClick={() => onChange([])}>{t('allBranches')}</button>
        {(branches || []).map(b => (
          <button type="button" key={b.code} className="br-chip" aria-pressed={list.includes(b.code)}
            disabled={b.visible === 0} onClick={() => toggle(b.code)}>{b.name_ar}</button>
        ))}
      </div>
    </div>
  );
}

// قائمة إجراءات مضغوطة للصفوف: زرار «⋯» بيفتح قائمة عايمة (بتترسم في البودي
// عشان ما تتقصّش جوّا جدول فيه overflow) — الصف بيفضل قصير مهما زادت الإجراءات.
export function RowMenu({ items, title }) {
  const { t } = useLang();
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const onKey = (e) => { if (e.key === 'Escape') setPos(null); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [pos]);
  const live = (items || []).filter((i) => i && !i.hidden);
  if (!live.length) return null;
  const open = (e) => {
    e.stopPropagation();
    if (pos) { setPos(null); return; }
    const r = btnRef.current.getBoundingClientRect();
    const w = 180;
    const left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
    const top = Math.min(r.bottom + 4, window.innerHeight - 12 - live.length * 38);
    setPos({ left, top, width: w });
  };
  return (
    <>
      <button ref={btnRef} type="button" className="btn btn-ghost btn-sm row-menu-btn"
        title={title || t('actions')} aria-label={title || t('actions')} aria-haspopup="menu"
        aria-expanded={pos ? 'true' : 'false'} onClick={open}>⋯</button>
      {pos && createPortal(
        <div className="row-menu" style={{ left: pos.left, top: pos.top, width: pos.width }} role="menu"
          onClick={(e) => e.stopPropagation()}>
          {live.map((it, i) => (
            <button key={i} type="button" role="menuitem" className="row-menu-item" disabled={!!it.disabled}
              onClick={() => { setPos(null); if (it.onClick) it.onClick(); }}>{it.label}</button>
          ))}
        </div>, document.body)}
    </>
  );
}
