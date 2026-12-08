import React, { useEffect, useState } from 'react';
import { useLang, demoOn } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { Badge, Modal, Confirm, PaymentMethodLabel, PrintPortal, useCardify } from '../components.jsx';
import Icon from '../Icon.jsx';
import DayClosePanel from './DayClose.jsx';

export default function Shifts({ onOpenShift }) {
  const { t, fmtMoney } = useLang();
  const { shift, refreshShift, showToast, isManager, canView } = useApp();
  const cardRef1 = useCardify(); const cardRef2 = useCardify(); const cardRef3 = useCardify();
  const [history, setHistory] = useState([]);
  const [zReport, setZReport] = useState(null);
  const [printReport, setPrintReport] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [addingExpense, setAddingExpense] = useState(false);
  const [drawer, setDrawer] = useState(null); // 'collect' | 'payout'
  const [printFormat, setPrintFormat] = useState('80');
  const [recon, setRecon] = useState(null);
  const [checklist, setChecklist] = useState(null);
  const [consistency, setConsistency] = useState(null);
  const [delExpense, setDelExpense] = useState(null); // v3.81: تأكيد الحذف نافذة جوه التطبيق

  const load = async () => {
    try { setHistory(await api.get('/shifts')); } catch (e) { setHistory([]); }
    if (shift && canView('vault')) { try { setExpenses(await api.get(`/expenses?shift_id=${shift.id}`)); } catch (e) { setExpenses([]); } }
    if (canView('reports')) { try { setRecon(await api.get('/cash-recon')); } catch (e) { setRecon(null); } }
    try { setChecklist(await api.get('/checklist')); } catch (e) { setChecklist(null); }
    if (isManager) { try { setConsistency(await api.get('/reports/consistency')); } catch (e) { setConsistency(null); } }
  };
  useEffect(() => { load(); }, [shift]);

  const toggleCheck = async (item, done) => {
    try { await api.post('/checklist', { item, done }); const c = await api.get('/checklist'); setChecklist(c); }
    catch (e) { showToast(e.message, true); }
  };

  const showZ = async (id) => {
    try { setZReport(await api.get(`/reports/z/${id}`)); } catch (e) { showToast(e.message, true); }
  };

  return (
    <div className="page">
      <h1 className="page-title">{t('shifts')}</h1>
      <p className="page-sub">{shift ? `${t('shiftOpen')} · ${shift.cashier_name} · ${t('openedAt')} ${shift.opened_at}` : t('noShift')}</p>
      <div className="toolbar">
        {!shift && <button className="btn btn-primary btn-sm" onClick={onOpenShift}>{t('openShift')}</button>}
        {shift && <button className="btn btn-ghost btn-sm" onClick={() => showZ(shift.id)}>{t('xPreview')}</button>}
        {shift && <button className="btn btn-primary btn-sm" onClick={onOpenShift}>{t('closeShift')}</button>}
        {shift && <button className="btn btn-ghost btn-sm" onClick={() => setAddingExpense(true)}>+ {t('addExpense')}</button>}
      </div>

      {canView('dayclose') && <DayClosePanel />}

      {checklist && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="sec-head"><h3>{t('dailyChecklist')}</h3></div>
          <div className="checklist-grid">
          {checklist.items.map(c => (
            <label key={c.item} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '7px 0', cursor: 'pointer' }}>
              <input type="checkbox" style={{ width: 20, height: 20 }} checked={c.done} onChange={e => toggleCheck(c.item, e.target.checked)} />
              <span style={{ flex: 1, minWidth: 0, lineHeight: 1.5, textDecoration: c.done ? 'line-through' : 'none', opacity: c.done ? 0.65 : 1 }}>{t('cl_' + c.item)}</span>
              {c.done && c.done_by && <span style={{ marginInlineStart: 'auto', flexShrink: 0, whiteSpace: 'nowrap', color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{c.done_by}</span>}
            </label>
          ))}
          </div>
        </div>
      )}

      {shift && (
        <div className="drawer-row">
          <button className="drawer-btn in" onClick={() => setDrawer('collect')}><Icon name="hand-coins" size={19} /> {t('payIn')}</button>
          <button className="drawer-btn out" onClick={() => setDrawer('payout')}><Icon name="arrow-up" size={19} /> {t('payOut')}</button>
        </div>
      )}

      {isManager && consistency && (
        <div className="report-card" style={{ marginBottom: 20 }}>
          <h3>{t('consistencyCheck')}</h3>
          {consistency.checks.map(c => (
            <div className="t-row" key={c.key} style={{ padding: '3px 0' }}>
              <span>{t(c.key)}</span>
              <span style={{ fontWeight: 700, color: c.ok ? 'var(--ok-ink)' : 'var(--danger)' }}>
                {c.ok ? `✓ ${t('consistentOk')}` : `✗ ${(c.mismatches || []).length} ${t('mismatchesFound')}`}
              </span>
            </div>
          ))}
          {consistency.checks.some(c => !c.ok) && (
            <div style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--danger)', marginTop: 6 }}>
              {consistency.checks.filter(c => !c.ok).flatMap(c => (c.mismatches || []).slice(0, 5).map(m => (
                <div key={`${c.key}-${m.shift_id || m.id || m.receipt_no}`}>
                  {c.key === 'shifts_expected' && `${t('shift')} #${m.shift_id}: ${t('storedVal')} ${fmtMoney(m.stored)} ≠ ${t('recomputedVal')} ${fmtMoney(m.recomputed)}`}
                  {c.key === 'orders_overpaid' && `${m.receipt_no}: ${t('total')} ${fmtMoney(m.total)} · ${t('paid')} ${fmtMoney(m.paid)}`}
                  {c.key === 'stock_ledger' && `${m.name_ar}: ${t('onHand')} ${m.on_hand} ≠ ${t('ledgerSum')} ${m.ledger}`}
                </div>
              )))}
            </div>
          )}
          <div style={{ fontSize: 'var(--fh-fs-11)', color: 'var(--muted)', marginTop: 6 }}>{t('consistencyNote')}</div>
        </div>
      )}

      {recon?.breakdown && (
        <div className="report-card" style={{ marginBottom: 20 }}>
          <h3>{t('cashRecon')} — {recon.breakdown.cashier} <span style={{ fontSize: 'var(--fh-fs-11)', color: 'var(--muted)', fontWeight: 400 }}>({t('estimatedDemo')})</span></h3>
          {[
            ['openingCash', recon.breakdown.opening_cash, '+'],
            ['cashSales', recon.breakdown.cash_sales, '+'],
            ['cashRefunds', recon.breakdown.cash_refunds, '−'],
            ['payIns', recon.breakdown.pay_ins, '+'],
            ['payOuts', recon.breakdown.pay_outs, '−'],
            ['riderHeld', recon.breakdown.rider_held, '−'],
          ].map(([k, v, sign]) => (
            <div className="t-row" key={k} style={{ padding: '3px 0' }}>
              <span>{sign} {t(k)}</span><span>{fmtMoney(v)}</span>
            </div>
          ))}
          <div className="t-row grand" style={{ fontSize: 'var(--fh-fs-15)' }}><span>{t('expectedCash')}</span><span>{fmtMoney(recon.breakdown.expected)}</span></div>
          <div style={{ fontSize: 'var(--fh-fs-11)', color: 'var(--muted)', marginTop: 6 }}>
            {t('howCalculated')}: {t('reconFormula')}
          </div>
        </div>
      )}

      {recon && (recon.trend.length > 0 || recon.riders.length > 0) && (
        <div className="report-card" style={{ marginBottom: 20 }}>
          <h3>{t('varianceTrend')}</h3>
          {recon.trend.length > 0 && (
            <table ref={cardRef1} className="data-table cardify" style={{ marginBottom: 12 }}>
              <thead><tr><th>{t('shift')}</th><th>{t('cashier')}</th><th>{t('difference')}</th><th>{t('expectedCash')}</th><th>{t('closingCash')}</th></tr></thead>
              <tbody>
                {recon.trend.map(r => (
                  <tr key={r.id}>
                    <td>#{r.id}</td><td>{r.cashier_name}</td>
                    <td style={{ color: (r.difference || 0) < 0 ? 'var(--danger)' : 'inherit', fontWeight: 700 }}>{r.difference == null ? '—' : fmtMoney(r.difference)}</td>
                    <td>{fmtMoney(r.expected_cash ?? 0)}</td><td>{fmtMoney(r.closing_cash ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {recon.riders.length > 0 && (
            <table ref={cardRef2} className="data-table cardify">
              <thead><tr><th>{t('driver')}</th><th>{t('difference')}</th><th>{t('expectedCash')}</th><th>{t('countedCash')}</th><th>{t('date')}</th></tr></thead>
              <tbody>
                {recon.riders.map(r => (
                  <tr key={r.id}>
                    <td>{r.driver_name}</td>
                    <td style={{ color: (r.variance || 0) < 0 ? 'var(--danger)' : 'inherit', fontWeight: 700 }}>{fmtMoney(r.variance)}</td>
                    <td>{fmtMoney(r.expected)}</td><td>{fmtMoney(r.counted)}</td>
                    <td style={{ fontSize: 'var(--fh-fs-13)' }}>{r.created_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {zReport && (
        <div className="report-card" style={{ marginBottom: 20 }}>
          <h3>{zReport.shift.status === 'open' ? t('xReport') : t('zReport')} — {zReport.shift.cashier_name}</h3>
          <div className="stats-grid" style={{ marginBottom: 12 }}>
            <div className="stat-card"><div className="s-label">{t('todaySales')}</div><div className="s-value money">{fmtMoney(zReport.sales)}</div></div>
            <div className="stat-card"><div className="s-label">{t('ordersCount')}</div><div className="s-value">{zReport.orders}</div></div>
            <div className="stat-card"><div className="s-label">{t('openingCash')}</div><div className="s-value">{fmtMoney(zReport.shift.opening_cash)}</div></div>
            {zReport.shift.expected_cash != null && <div className="stat-card"><div className="s-label">{t('expectedCash')}</div><div className="s-value">{fmtMoney(zReport.shift.expected_cash)}</div></div>}
            {zReport.shift.status === 'open' && zReport.expected_so_far != null && <div className="stat-card"><div className="s-label">{t('expectedNow')}</div><div className="s-value money">{fmtMoney(zReport.expected_so_far)}</div></div>}
            {zReport.shift.status === 'open' && zReport.expected_so_far == null && <div className="stat-card"><div className="s-label">{t('expectedNow')}</div><div className="s-value" style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--muted)' }}>{t('blindCountNote')}</div></div>}
            {zReport.shift.difference != null && <div className="stat-card"><div className="s-label">{t('difference')}</div><div className="s-value" style={{ color: zReport.shift.difference === 0 ? 'var(--primary)' : 'var(--danger)' }}>{fmtMoney(zReport.shift.difference)}</div></div>}
          </div>
          {zReport.by_method.map(m => (
            <div className="t-row" key={m.method} style={{ padding: '4px 0' }}>
              <span><PaymentMethodLabel method={m.method} /></span>
              <span>{fmtMoney(m.amount)} ({m.count})</span>
            </div>
          ))}
          {zReport.captain_sales?.length > 0 && (
            <div style={{ margin: '8px 0' }}>
              <div style={{ fontWeight: 800, marginBottom: 4 }}>{t('captainSales')}</div>
              {zReport.captain_sales.map(c => (
                <div className="t-row" key={c.captain} style={{ padding: '4px 0' }}>
                  <span>{c.captain}</span>
                  <span>{fmtMoney(c.sales)} ({c.orders})</span>
                </div>
              ))}
            </div>
          )}
          {zReport.settlements_total > 0 && (
            <div className="t-row" style={{ padding: '4px 0', color: 'var(--primary)' }}>
              <span>{t('settlements')}</span>
              <span>+{fmtMoney(zReport.settlements_total)}</span>
            </div>
          )}
          {zReport.expenses_total > 0 && (
            <div className="t-row" style={{ padding: '4px 0', color: 'var(--danger)' }}>
              <span>{t('expenses')}</span>
              <span>-{fmtMoney(zReport.expenses_total)}</span>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button className="btn btn-dark btn-sm" onClick={() => { setPrintFormat('80'); setPrintReport(zReport); }}><Icon name="printer" size={15} /> {t('print80')}</button>
            <button className="btn btn-dark btn-sm" onClick={() => { setPrintFormat('a4'); setPrintReport(zReport); }}><Icon name="printer" size={15} /> {t('printA4')}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setZReport(null)}>{t('close')}</button>
          </div>
        </div>
      )}

      <h3 style={{ marginBottom: 12, fontWeight: 800 }}>{t('history')}</h3>
      {shift && expenses.length > 0 && (
        <div className="report-card" style={{ marginBottom: 18 }}>
          <h3>{t('expenses')} · {fmtMoney(expenses.reduce((sum, e) => sum + e.amount, 0))}</h3>
          {expenses.map(e => (
            <div className="t-row" key={e.id} style={{ padding: '4px 0' }}>
              <span>{e.category ? <Badge tone="amber">{e.category}</Badge> : null} {e.reason} <span style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{e.created_at.slice(11, 16)}</span></span>
              <span style={{ fontWeight: 700 }}>{fmtMoney(e.amount)}{isManager && (
                <button className="btn btn-ghost btn-sm" style={{ marginInlineStart: 8, color: 'var(--danger)' }}
                  data-testid={'del-expense-' + e.id}
                  onClick={() => setDelExpense(e)}>{t('del')}</button>
              )}</span>
            </div>
          ))}
        </div>
      )}

      {history.length > 1 && (
        <div className="report-card" style={{ marginBottom: 18 }}>
          <h3>{t('shiftComparison')}</h3>
          {[...history].reverse().map(sh => {
            const max = Math.max(...history.map(x => x.sales || 0), 1);
            return (
              <div className="bar-row" key={sh.id}>
                <span className="bar-label">{sh.cashier_name} · {(sh.opened_at || '').slice(5, 10)}</span>
                <span className="bar-track"><span className="bar-fill" style={{ width: `${((sh.sales || 0) / max) * 100}%` }} /></span>
                <span className="bar-val">{fmtMoney(sh.sales || 0)} ({sh.orders_count || 0})</span>
              </div>
            );
          })}
        </div>
      )}
      <table ref={cardRef3} className="data-table cardify">
        <thead>
          <tr>
            <th>{t('cashierName')}</th><th>{t('status')}</th><th>{t('todaySales')}</th><th>{t('difference')}</th>
            <th>{t('openedAt')}</th><th>{t('closedAt')}</th><th>{t('duration')}</th><th>{t('openingCash')}</th><th>{t('expectedCash')}</th>
          </tr>
        </thead>
        <tbody>
          {history.map(s => (
            <tr key={s.id} style={{ cursor: 'pointer' }} onClick={() => showZ(s.id)}>
              <td><strong>{s.cashier_name}</strong></td>
              <td>{s.status === 'open' ? <Badge tone="green">{t('shiftOpen')}</Badge> : <Badge tone="gray">{t('closedAt')}</Badge>}</td>
              <td style={{ fontWeight: 800 }}>{fmtMoney(s.sales || 0)}</td>
              <td>{s.difference != null ? fmtMoney(s.difference) : '—'}</td>
              <td>{s.opened_at}</td>
              <td>{s.closed_at || '—'}</td>
              <td style={{ color: 'var(--muted)' }}>{(() => {
                const end = s.closed_at ? new Date(s.closed_at.replace(' ', 'T')) : new Date();
                const start = new Date((s.opened_at || '').replace(' ', 'T'));
                const mins = Math.max(0, Math.round((end - start) / 60000));
                if (!isFinite(mins)) return '—';
                return mins < 60 ? `${mins}${t('minutesShort')}` : `${Math.floor(mins / 60)}${t('hoursShort')} ${mins % 60}${t('minutesShort')}`;
              })()}</td>
              <td>{fmtMoney(s.opening_cash)}</td>
              <td>{s.expected_cash != null ? fmtMoney(s.expected_cash) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {printReport && printFormat === '80' && <ShiftTicket report={printReport} onDone={() => setPrintReport(null)} />}
      {printReport && printFormat === 'a4' && <ShiftA4 report={printReport} onDone={() => setPrintReport(null)} />}

      {drawer && (
        <DrawerModal kind={drawer} onClose={() => setDrawer(null)}
          onDone={() => { setDrawer(null); load(); refreshShift(); }} />
      )}

      {addingExpense && (
        <ExpenseModal onClose={() => setAddingExpense(false)}
          onDone={() => { setAddingExpense(false); load(); }} />
      )}
      {delExpense && <Confirm testid="confirm-del-expense" title={t('del')} message={t('confirmDeleteExpense') + ' · ' + (delExpense.reason || '') + ' · ' + fmtMoney(delExpense.amount)}
        confirmLabel={t('del')} tone="danger" onCancel={() => setDelExpense(null)}
        onConfirm={async () => { const e = delExpense; setDelExpense(null); try { await api.del(`/expenses/${e.id}`); load(); } catch (err) { showToast(err.message, true); } }} />}
    </div>
  );
}

function ExpenseModal({ onClose, onDone }) {
  const { t } = useLang();
  const { showToast } = useApp();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [category, setCategory] = useState('');
  const save = async () => {
    try {
      await api.post('/expenses', { amount: Number(amount), reason, category: category || undefined });
      showToast(t('save'));
      onDone();
    } catch (e) { showToast(e.message, true); }
  };
  return (
    <Modal title={t('addExpense')} onClose={onClose}>
      <div className="field"><label>{t('amount')}</label><input type="number" min="0" step="0.25" value={amount} onChange={e => setAmount(e.target.value)} autoFocus /></div>
      <div className="field">
        <label>{t('category')}</label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {['expCatSupplies', 'expCatBills', 'expCatWages', 'expCatMaintenance', 'expCatOther'].map(k => (
            <button key={k} className={`cat-chip${category === t(k) ? ' active' : ''}`} onClick={() => setCategory(c => c === t(k) ? '' : t(k))}>{t(k)}</button>
          ))}
        </div>
      </div>
      <div className="field"><label>{t('expenseReason')}</label><input value={reason} onChange={e => setReason(e.target.value)} placeholder={t('expenseHint')} /></div>
      <button className="btn btn-primary" style={{ width: '100%' }} onClick={save} disabled={!amount || !reason.trim()}>{t('save')}</button>
    </Modal>
  );
}


// Shift drawer pay-in / pay-out with a required reason (recorded in the vault,
// linked to the open shift, counted in expected cash at close).
function DrawerModal({ kind, onClose, onDone }) {
  const { t, fmtMoney } = useLang();
  const { showToast } = useApp();
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const amt = Number(amount);
    if (!(amt > 0)) return showToast(t('positiveAmount'), true);
    if (!reason.trim()) return showToast(t('reasonRequired'), true);
    setBusy(true);
    try {
      await api.post('/vault', { kind, method, amount: amt, note: reason.trim() });
      showToast(t('savedOk'));
      onDone();
    } catch (e) { showToast(e.message, true); setBusy(false); }
  };
  return (
    <Modal title={`${kind === 'collect' ? t('payIn') : t('payOut')} — ${t('payInOutHint')}`} onClose={onClose}>
      <div className="pay-methods">
        {['cash', 'vodafone_cash', 'instapay'].map(m => (
          <button key={m} className={`pay-method${method === m ? ' active' : ''}`} onClick={() => setMethod(m)}>
            <PaymentMethodLabel method={m} />
          </button>
        ))}
      </div>
      <div className="field"><label>{t('amount')}</label>
        <input className="big-input" type="number" min="0" step="0.25" value={amount} autoFocus onChange={e => setAmount(e.target.value)} /></div>
      <div className="field"><label>{t('reason')} *</label>
        <input value={reason} onChange={e => setReason(e.target.value)} onKeyDown={e => e.key === 'Enter' && save()} placeholder={t('expenseHint')} /></div>
      {Number(amount) > 0 && <div className="t-row grand" style={{ fontSize: 'var(--fh-fs-15)', marginBottom: 12 }}><span>{kind === 'collect' ? t('payIn') : t('payOut')}</span><span>{fmtMoney(amount)}</span></div>}
      <button className={`btn ${kind === 'collect' ? 'btn-primary' : 'btn-danger'}`} style={{ width: '100%' }} disabled={busy || !(Number(amount) > 0) || !reason.trim()} onClick={save}>
        {kind === 'collect' ? t('payIn') : t('payOut')}
      </button>
    </Modal>
  );
}

// A4 shift report: same numbers as the 80mm ticket, laid out for a full page.
function ShiftA4({ report, onDone }) {
  const { t, lang, fmtMoney } = useLang();
  const { settings } = useApp();
  useEffect(() => {
    const id = setTimeout(() => window.print(), 150);
    const after = () => onDone();
    window.addEventListener('afterprint', after);
    return () => { clearTimeout(id); window.removeEventListener('afterprint', after); };
  }, []);
  const isX = report.shift.status === 'open';
  const rows = [
    [t('todaySales'), fmtMoney(report.sales)],
    [t('ordersCount'), report.orders],
    ...report.by_method.map(m => [m.method, `${fmtMoney(m.amount)} (${m.count})`]),
    ...(report.captain_sales?.length ? [[t('captainSales'), ''], ...report.captain_sales.map(c => [c.captain, `${fmtMoney(c.sales)} (${c.orders})`])] : []),
    ...(report.settlements_total > 0 ? [[t('settlements'), `+${fmtMoney(report.settlements_total)}`]] : []),
    ...(report.expenses_total > 0 ? [[t('expenses'), `-${fmtMoney(report.expenses_total)}`]] : []),
    [t('openingCash'), fmtMoney(report.shift.opening_cash)],
    ...(isX
      ? (report.expected_so_far != null ? [[t('expectedNow'), fmtMoney(report.expected_so_far)]] : [])
      : [[t('expectedCash'), fmtMoney(report.shift.expected_cash)], [t('difference'), fmtMoney(report.shift.difference ?? 0)]])
  ];
  return (
    <PrintPortal>
      <div className="a4-report" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <h2>{settings.store_name_ar} — {isX ? t('xReport') : t('zReport')}</h2>
        <div className="a4-meta">{report.shift.cashier_name} · {report.shift.opened_at}{report.shift.closed_at ? ` → ${report.shift.closed_at}` : ''}</div>
        <table>
          <tbody>
            {rows.map(([k, v], i) => <tr key={i}><td>{k === 'cash' || k === 'vodafone_cash' || k === 'instapay' ? t(k) : k}</td><td className="a4-num">{v}</td></tr>)}
          </tbody>
        </table>
        {(!isX || report.expected_so_far != null) && (
          <div className="a4-total" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{isX ? t('expectedNow') : t('expectedCash')}</span>
            <span>{fmtMoney(isX ? report.expected_so_far : report.shift.expected_cash)}</span>
          </div>
        )}
        {isX && report.expected_so_far == null && <div style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{t('blindCountNote')}</div>}
        {demoOn() && <div className="kt-demo">نسخة تجريبية — بيانات وهمية للعرض · DEMO</div>}
      </div>
    </PrintPortal>
  );
}

function ShiftTicket({ report, onDone }) {
  const { t, lang, fmtMoney } = useLang();
  const { settings } = useApp();
  useEffect(() => {
    const id = setTimeout(() => window.print(), 150);
    const after = () => onDone();
    window.addEventListener('afterprint', after);
    return () => { clearTimeout(id); window.removeEventListener('afterprint', after); };
  }, []);
  const isX = report.shift.status === 'open';
  return (
    <PrintPortal>
      <div className="kitchen-ticket" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="kt-head">
          <div className="kt-ref">{isX ? t('xReport') : t('zReport')}</div>
          <div className="kt-meta">{settings.store_name_ar} · {report.shift.cashier_name} · {report.shift.opened_at}{report.shift.closed_at ? ` → ${report.shift.closed_at}` : ''}</div>
        </div>
        <div className="kt-item"><span>{t('todaySales')}</span><span className="kt-qty">{fmtMoney(report.sales)}</span></div>
        <div className="kt-item"><span>{t('ordersCount')}</span><span className="kt-qty">{report.orders}</span></div>
        {report.by_method.map(m => (
          <div className="kt-item" key={m.method}><span><PaymentMethodLabel method={m.method} /></span><span className="kt-qty">{fmtMoney(m.amount)}</span></div>
        ))}
        {report.settlements_total > 0 && <div className="kt-item"><span>{t('settlements')}</span><span className="kt-qty">+{fmtMoney(report.settlements_total)}</span></div>}
        {report.expenses_total > 0 && <div className="kt-item"><span>{t('expenses')}</span><span className="kt-qty">-{fmtMoney(report.expenses_total)}</span></div>}
        {(() => {
          const byCat = {};
          for (const e of report.expenses || []) { if (e.category) byCat[e.category] = (byCat[e.category] || 0) + e.amount; }
          return Object.entries(byCat).map(([k, v]) => (
            <div className="kt-item" key={k} style={{ fontSize: 'var(--fh-fs-13)', fontWeight: 400 }}><span>· {k}</span><span className="kt-qty" style={{ fontSize: 'var(--fh-fs-13)' }}>-{fmtMoney(v)}</span></div>
          ));
        })()}
        <div className="kt-item"><span>{t('openingCash')}</span><span className="kt-qty">{fmtMoney(report.shift.opening_cash)}</span></div>
        {isX
          ? (report.expected_so_far != null
              ? <div className="kt-item"><span><strong>{t('expectedNow')}</strong></span><span className="kt-qty"><strong>{fmtMoney(report.expected_so_far)}</strong></span></div>
              : <div className="kt-item"><span style={{ color: 'var(--muted)' }}>{t('blindCountNote')}</span></div>)
          : <>
              <div className="kt-item"><span>{t('expectedCash')}</span><span className="kt-qty">{fmtMoney(report.shift.expected_cash)}</span></div>
              <div className="kt-item"><span>{t('difference')}</span><span className="kt-qty">{fmtMoney(report.shift.difference ?? 0)}</span></div>
            </>}
        {demoOn() && <div className="kt-demo">نسخة تجريبية — بيانات وهمية للعرض · DEMO</div>}
      </div>
    </PrintPortal>
  );
}
