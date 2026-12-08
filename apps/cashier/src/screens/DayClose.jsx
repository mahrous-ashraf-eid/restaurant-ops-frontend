import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { useLang } from '../i18n.jsx';
import { Modal, Confirm } from '../components.jsx';
import Icon from '../Icon.jsx';

const TYPES = { dine_in: 'صالة (طاولات)', takeaway: 'تيك أواي', delivery: 'دليفري', retail: 'بيع مباشر' };
const METHODS = { cash: 'كاش', card: 'بطاقة (فيزا/ماستر)', vodafone_cash: 'فودافون كاش', instapay: 'إنستا باي', deferred: 'آجل', refund_cash: 'مرتجع كاش', refund_vodafone_cash: 'مرتجع فودافون', refund_instapay: 'مرتجع إنستا باي' };

// تقفيلة اليوم: Z report for the branch day. Blind cash count happens at shift close; closing the day locks it.
export default function DayClosePanel() {
  const { fmtMoney } = useLang();
  const { showToast, user, shift, setScreen, setNavIntent } = useApp();
  const [mode, setMode] = useState('thermal'); const [pv, setPv] = useState(null); const [hist, setHist] = useState(null); const [mine, setMine] = useState({});
  const [view, setView] = useState(null); const [reopen, setReopen] = useState(false); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false);
  const [todayS, setTodayS] = useState(null); // v3.44: رقم «مبيعات النهاردة» منفصل عن تقفيلة يوم العمل المفتوح
  // v3.80/v3.81: الحالتين دول لازم يكونوا فوق `if (!pv) return null` — أي hook بعد return شرطي
  // بيغيّر عدد الـhooks بين الرسمة الأولى واللي بعدها = React error #310 والشاشة بتبقى بيضا.
  const [lastClosed, setLastClosed] = useState(null);
  const [ask, setAsk] = useState(null); // {kind:'defer'|'accept', n}
  const today = new Date().toLocaleDateString('sv');
  const load = async () => {
    try { setPv(await api.get('/day-close/preview')); } catch (e) { setPv(null); }
    try { setHist(await api.get('/day-close')); } catch (e) { setHist(null); }
    try { setTodayS(await api.get('/home/summary')); } catch (e) { setTodayS(null); }
  };
  useEffect(() => { load(); api.get('/settings').then(d => setMode(d.dayclose_print_mode || 'thermal')).catch(() => {}); api.get('/permissions/me').then(d => setMine((d.perms || {}).dayclose || {})).catch(() => {}); }, [shift?.id, shift?.status]);
  if (!pv) return null;
  const z = pv.z, canClose = user?.role === 'owner' || mine.close, canReopen = user?.role === 'owner' || mine.reopen;
  // v3.81: القفل مبيطبعش أوتوماتيك. window.print()/نافذة الطباعة بتحبس التاب، والقفل كان بيستنى
  // العملية كلها فالصفحة كانت بتتجمّد. القفل بيخلص الأول، وبعدها زرار «اطبع الورقة» بيفتح تاب الطباعة.
  const close = async () => { setBusy(true); try { const r = await api.post('/day-close', {}); setLastClosed({ id: r.id, seq: r.seq }); showToast(r.print?.thermal_job ? 'اتقفل اليوم — والتقرير اتبعت لطابعة الكاشير' : 'اتقفل اليوم وتم إرسال التقرير للحسابات'); await load(); } catch (e) { showToast(e.message, true); await load(); } setBusy(false); };
  // v3.73: قفل اليوم مايبقاش رهينة أوردر مفتوح. المدير يأجّله بشكل مكتوب على ورقة التقفيلة.
  const deferClose = async () => {
    setAsk(null);
    setBusy(true);
    try {
      const r = await api.post('/day-close', { defer_open_orders: true });
      setLastClosed({ id: r.id, seq: r.seq });
      showToast(`اتقفل اليوم — ${(r.z && r.z.deferred_orders ? r.z.deferred_orders.n : 0)} أوردر اتأجل ومكتوب على التقفيلة`);
      await load();
    } catch (e) { showToast(e.message, true); }
    setBusy(false);
  };
  const acceptPending = async () => {
    setAsk(null); setBusy(true);
    try { const r = await api.post('/day-close', { accept_pending_events: true }); setLastClosed({ id: r.id, seq: r.seq }); showToast('اتقفل اليوم — ونقص الفواتير مكتوب على التقفيلة'); await load(); }
    catch (e) { showToast(e.message, true); await load(); }
    setBusy(false);
  };
  const doReopen = async () => { setBusy(true); try { await api.post('/day-close/reopen', { reason }); setReopen(false); setReason(''); showToast('اليوم اتفتح تاني'); await load(); } catch (e) { showToast(e.message, true); } setBusy(false); };
  const Kpi = ({ label, value, tone, big }) => (
    <div className="dc-kpi" data-tone={tone}><div className="dc-kpi-l">{label}</div><div className={'dc-kpi-v' + (big ? ' big' : '')}>{value}</div></div>
  );

  const Detail = ({ d }) => (<>
    {/* v3.78: سطر التأجيل جوه Detail — بيظهر في الشاشة والمودال من نفس الكود، مش نسختين */}
    {d.deferred_orders && d.deferred_orders.n > 0 && (
      <div className="dc-block" role="note">
        اتأجل {d.deferred_orders.n} أوردر للتقفيلة الجاية بإجمالي {fmtMoney(d.deferred_orders.total)}
        {Array.isArray(d.deferred_orders.rows) && d.deferred_orders.rows.length > 0 ? ` (${d.deferred_orders.rows.map(o => o.receipt_no || ('#' + o.id)).join(' · ')})` : ''}
        {' '}— مكتوبين على ورقة التقفيلة.
      </div>
    )}
    <div className="dc-grid">
      {Object.entries(d.by_order_type || {}).filter(([, v]) => v.count).map(([k, v]) => <Kpi key={k} label={TYPES[k] || k} value={`${v.count} · ${fmtMoney(v.total)}`} />)}
      <Kpi label="طاولات اتخدمت" value={d.tables_count ?? 0} />
      <Kpi label="متوسط الفاتورة" value={fmtMoney(d.avg_basket || 0)} />
    </div>
    <div className="dc-tables">
    {(d.categories || []).length > 0 && <table className="dc-items" data-testid="dc-cats"><thead><tr><th>الفئة</th><th>الكمية</th><th>القيمة</th></tr></thead><tbody>{d.categories.map(c => <tr key={c.name}><td>{c.name}</td><td>{c.qty}</td><td>{fmtMoney(c.value)}</td></tr>)}</tbody></table>}
      {(d.items || []).length > 0 && <table className="dc-items" data-testid="dc-items"><thead><tr><th>الصنف</th><th>الكمية</th><th>القيمة</th></tr></thead><tbody>{d.items.map(i => <tr key={i.name}><td>{i.name}</td><td>{i.qty}</td><td>{fmtMoney(i.value)}</td></tr>)}</tbody></table>}
    </div>
  </>);
  const status = pv.closed ? ['green', 'اليوم مقفول'] : pv.can_close ? ['blue', 'جاهز للقفل'] : ['amber', 'مش جاهز للقفل'];
  return (
    <div className="card dc-panel" data-testid="day-close">
      <div className="dc-head">
        {/* v3.44: الرقم ده مش «النهاردة» — هو يوم العمل المفتوح من آخر إغلاق. التسمية بقت صريحة */}
        <div><h3>{z.label_title || 'تقفيلة يوم العمل الحالي'}</h3><div className="dc-date">{z.label_period || '—'}</div></div>
        <span className={'badge ' + status[0] + ' dc-status'}>{pv.closed ? <Icon name="lock" size={14} /> : <Icon name="check" size={14} />} {status[1]}</span>
      </div>
      <div className="dc-hero"><div className="dc-hero-l">صافي مبيعات يوم العمل المفتوح (بعد المرتجعات)</div><div className="dc-hero-v">{fmtMoney(Math.round(((z.net_sales || 0) - (z.refunds || 0)) * 100) / 100)}</div><div className="dc-hero-s">{z.orders} طلب · إجمالي قبل المرتجعات {fmtMoney(z.net_sales)}</div></div>
      <div className="dc-grid">
        {todayS && <Kpi label={`مبيعات التقويم النهاردة — مش يوم العمل (${String(new Date().getDate()).padStart(2, '0')}-${String(new Date().getMonth() + 1).padStart(2, '0')})`} value={`${fmtMoney(todayS.today_sales || 0)} · ${todayS.today_orders || 0}`} />}
        {Object.entries(z.by_method).filter(([m]) => !m.startsWith('refund_')).map(([m, v]) => <Kpi key={m} label={METHODS[m] || m} value={fmtMoney(v)} />)}
        {z.refunds > 0 && <Kpi label="مرتجعات (خارج الإجمالي)" value={fmtMoney(z.refunds)} tone="warn" />}
        <Kpi label="الخصومات" value={fmtMoney(z.discount)} />
        <Kpi label="الضريبة" value={fmtMoney(z.vat)} />
        <Kpi label="المصروفات" value={fmtMoney(z.expenses)} />
        <Kpi label="الملغي" value={`${z.voids} · ${fmtMoney(z.void_total)}`} tone={z.voids ? 'warn' : undefined} />
        {(z.open_shifts > 0 || z.cash?.counted == null)
          ? <Kpi label="فرق الخزنة" value="لسه ما اتعدّش" />
          : <Kpi label="فرق الخزنة" value={fmtMoney(z.cash_variance)} tone={z.cash_variance < 0 ? 'bad' : z.cash_variance > 0 ? 'warn' : 'good'} />}
      </div>
      {z.uncounted && z.uncounted.n > 0 && <div className="dc-block" role="note">وردية اتقفلت من غير عدّ ({z.uncounted.n}) — الفرق مش محسوب (متوقع {fmtMoney(z.uncounted.expected)})</div>}
      <Detail d={z} />
      {pv.blockers.map(b => (
        <div key={b.code} className="dc-block" role="alert">
          <div>{b.message}</div>
          {b.code === 'open_orders' && Array.isArray(b.rows) && b.rows.length > 0 && (
            <ul className="dc-block-list">
              {b.rows.map(o => <li key={o.id}>{o.receipt_no || ('#' + o.id)} · {o.table_id ? ('طاولة ' + o.table_id) : (TYPES[o.order_type] || o.order_type)} · {fmtMoney(o.total)} · من {String(o.since || '—').slice(0, 16)}</li>)}
            </ul>
          )}
          {b.code === 'open_orders' && canClose && b.can_defer !== false && (
            <div className="dc-block-actions">
              <button className="btn btn-ghost" onClick={() => { setNavIntent({ billsStatus: 'held' }); setScreen('bills'); }}>افتح الفواتير المعلّقة</button>
              <button className="btn btn-primary dc-defer" data-testid="dc-defer" disabled={busy} onClick={() => setAsk({ kind: 'defer', n: b.n })}>اقفل اليوم وأجّل الأوردرات المفتوحة ({b.n})</button>
            </div>
          )}
        </div>
      ))}
      {z.outbox && z.outbox.pending > 0 && (
        <div className="dc-block" role="alert">
          <div>فيه <b>{z.outbox.pending}</b> فاتورة من الكاشير لسه ما وصلتش للتكاليف{z.outbox.failed_permanent > 0 ? ` (منهم ${z.outbox.failed_permanent} فشل دائم: ${(z.outbox.failed_rows || []).map(r => (r.order_id || '') + ' ' + (r.last_error || '')).join(' · ')})` : ''} — أرقام التقفيلة ناقصة بقيمتها.</div>
          <div className="dc-block-actions">
            <button className="btn btn-ghost" onClick={async () => { setBusy(true); try { const r = await api.post('/integrations/retry', {}); showToast(`اتعاد إرسال ${r.retried || 0} حدث`); await load(); } catch (e) { showToast(e.message, true); } setBusy(false); }}>أعد المحاولة</button>
            {canClose && <button className="btn btn-primary" data-testid="dc-accept-pending" disabled={busy} onClick={() => setAsk({ kind: 'accept', n: z.outbox.pending })}>اقفل اليوم مع تسجيل النقص ({z.outbox.pending})</button>}
          </div>
        </div>
      )}
      {z.deferred_open && z.deferred_open.n > 0 && (
        <div className="dc-block" role="note">
          {z.deferred_open.n} أوردر متأجل من تقفيلة سابقة (بإجمالي {fmtMoney(z.deferred_open.total)}) — لسه مفتوح ومش بيوقف قفل اليوم.
          <ul className="dc-block-list">{z.deferred_open.rows.map(o => <li key={o.id}>{o.receipt_no || ('#' + o.id)} · متأجل من يوم {o.since ? String(o.since).slice(0, 10) : '—'} · {fmtMoney(o.total)}</li>)}</ul>
        </div>
      )}
      <div className="dc-actions">
        {pv.closed
          ? canReopen && <button className="btn btn-ghost" onClick={() => setReopen(true)}>إعادة فتح اليوم</button>
          : canClose && <button className="btn btn-primary dc-close" disabled={!pv.can_close || busy} onClick={close}><Icon name="lock" size={18} /> قفل اليوم</button>}
        {lastClosed && <button className="btn btn-dark" data-testid="dc-print-last" onClick={() => window.open(`/api/day-close/${lastClosed.id}/print`, '_blank')}>اطبع ورقة التقفيلة #{lastClosed.seq}</button>}
        {user?.role === 'owner' && <label className="dc-mode">طباعة التقرير عند القفل <select data-testid="dc-print-mode" value={mode} onChange={async e => { setMode(e.target.value); try { await api.put('/settings', { dayclose_print_mode: e.target.value }); } catch (x) { showToast(x.message, true); } }}><option value="thermal">طابعة الريسيت الحرارية (تلقائي)</option><option value="a4">A4</option><option value="both">الاتنين</option><option value="none">بدون طباعة</option></select></label>}
        <div className="dc-note">قفل اليوم بيحفظ تقفيل وردية ثابت ويبعته للحسابات، وبيمنع أي بيع أو مصروف جديد لحد ما المدير يفتحه.</div>
      </div>
      {hist && hist.closes.length > 0 && <div className="dc-hist">{hist.closes.slice(0, 6).map(c => <button key={c.id} type="button" className={'badge dc-chip ' + (c.status === 'reopened' ? 'gray' : 'green')} onClick={async () => { try { setView(await api.get('/day-close/' + c.id)); } catch (e) { showToast(e.message, true); } }}>{c.date} #{c.seq}{c.status === 'reopened' ? ' · اتفتح' : ''}</button>)}</div>}
      {view && <Modal title={`تقفيل وردية · ${view.date} #${view.seq}`} onClose={() => setView(null)}>
        <div className="dc-hero"><div className="dc-hero-l">صافي المبيعات (نسخة محفوظة لا تتغير)</div><div className="dc-hero-v">{fmtMoney(view.z.net_sales)}</div><div className="dc-hero-s">{view.z.orders} طلب</div></div>
        <div className="dc-grid">
          {Object.entries(view.z.by_method || {}).filter(([m]) => !m.startsWith('refund_')).map(([m, v]) => <Kpi key={m} label={METHODS[m] || m} value={fmtMoney(v)} />)}
          {view.z.refunds > 0 && <Kpi label="مرتجعات (خارج الإجمالي)" value={fmtMoney(view.z.refunds)} tone="warn" />}
          <Kpi label="الخصومات" value={fmtMoney(view.z.discount)} /><Kpi label="الضريبة" value={fmtMoney(view.z.vat)} /><Kpi label="المصروفات" value={fmtMoney(view.z.expenses)} />
          <Kpi label="الملغي" value={`${view.z.voids} · ${fmtMoney(view.z.void_total)}`} /><Kpi label="فرق الخزنة" value={fmtMoney(view.z.cash_variance)} tone={view.z.cash_variance ? 'bad' : 'good'} />
        </div>
        <Detail d={view.z} />
        <button className="btn btn-ghost" data-testid="dc-print-a4" onClick={() => window.open(`/api/day-close/${view.id}/print`, '_blank')}>طباعة A4</button>
        <div className="dc-note" style={{ marginTop: 10 }}>{view.status === 'reopened' ? 'اليوم ده اتفتح تاني بعد التقفيل، والنسخة دي هي اللي اتحفظت وقتها.' : 'اتقفل بواسطة ' + (view.closed_by_name || view.closed_by || '')}</div>
      </Modal>}
      {ask && ask.kind === 'defer' && <Confirm testid="confirm-defer" title="تأجيل الأوردرات المفتوحة"
        message={`هيتأجل ${ask.n} أوردر مفتوح للتقفيلة الجاية، والعدد والمبلغ هيتكتبوا على ورقة التقفيلة.`}
        confirmLabel="أيوه، اقفل وأجّل" tone="primary" busy={busy} onConfirm={deferClose} onCancel={() => setAsk(null)} />}
      {ask && ask.kind === 'accept' && <Confirm testid="confirm-accept" title="قفل مع تسجيل النقص"
        message={`${ask.n} فاتورة من الكاشير لسه ما وصلتش للتكاليف. لو قفلت اليوم كده، أرقام التقفيلة هتبقى ناقصة بقيمتها والنقص هيتكتب على الورقة.`}
        confirmLabel="أيوه، اقفل مع النقص" tone="danger" busy={busy} onConfirm={acceptPending} onCancel={() => setAsk(null)} />}
      {reopen && <Modal title="إعادة فتح اليوم" onClose={() => setReopen(false)}>
        <div className="field"><label>سبب إعادة الفتح (بيتسجل)</label><input value={reason} onChange={e => setReason(e.target.value)} maxLength={300} /></div>
        <button className="btn btn-primary" disabled={busy || reason.trim().length < 3} onClick={doReopen}>فتح</button>
      </Modal>}
    </div>
  );
}
