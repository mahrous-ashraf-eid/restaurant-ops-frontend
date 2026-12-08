import EmptyArt from '../EmptyArt.jsx';
import React, { useEffect, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { useCardify } from '../components.jsx';

export default function SyncEvents() {
  const { t, fmtMoney } = useLang();
  const { showToast, user } = useApp();
  const cardRef = useCardify();
  const [data, setData] = useState(null);
  const [v12, setV12] = useState(null);
  const [pend, setPend] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setData(await api.get('/fh-events'));
      setV12(await api.get('/integrations/status'));
      try { const lk = await api.get('/link/pending'); setPend((lk && lk.pending) || []); } catch { setPend([]); }
    } catch (e) { showToast(e.message, true); }
  };
  useEffect(() => { load(); const iv = setInterval(load, 10000); return () => clearInterval(iv); }, []);

  const retry = async () => {
    setBusy(true);
    try { await api.post('/fh-events/dispatch', {}); await load(); showToast(t('syncedBills')); }
    catch (e) { showToast(e.message, true); }
    setBusy(false);
  };

  const cancelLink = async (id) => {
    try { await api.post('/link/cancel', { request_id: id }); await load(); showToast('اتلغى الطلب'); }
    catch (e) { showToast(e.message, true); }
  };

  const pushNow = async (kind) => {
    setBusy(true);
    try { await api.post('/integrations/push-now', { kind }); await load(); showToast(t('pushDone')); }
    catch (e) { showToast(e.message, true); }
    setBusy(false);
  };

  if (!data) return <div className="page"><h1 className="page-title">{t('syncEvents')}</h1></div>;

  return (
    <div className="page">
      <h1 className="page-title">{t('syncEvents')}</h1>
      <p className="page-sub">{t('demoTargetNote')}{data.target ? ` · ${data.target}` : ''}</p>
      <div className="card" style={{ padding: 12, marginBottom: 16 }}>
        <h4 style={{ margin: '0 0 6px', fontWeight: 800 }}>🔑 كود الربط{pend.length ? ` (${pend.length})` : ''}</h4>
        <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '0 0 8px' }}>
          لو تطبيق تاني طلب يربط نفسه بالكاشير، كوده هيظهر هنا. اكتب الكود في شاشة «ربط التطبيقات» في التطبيق اللي طلبه. صلاحيته 10 دقايق ولمرة واحدة.
        </p>
        {pend.length ? pend.map((r) => (
          <div key={r.request_id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: '1px solid var(--border)', flexWrap: 'wrap' }}>
            <b>{r.client_name || r.client || 'تطبيق'}</b>
            <span style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>جهاز على نفس الشبكة</span>
            <b dir="ltr" style={{ fontSize: 'var(--fh-fs-20)', letterSpacing: 4 }}>{r.code}</b>
            <button className="btn btn-ghost btn-sm" onClick={() => cancelLink(r.request_id)}>إلغاء</button>
          </div>
        )) : <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: 0 }}>مفيش طلبات ربط مستنية دلوقتي.</p>}
      </div>
      {v12 && (
        <>
          <h3 style={{ margin: '4px 0 10px' }}>{t('v12Title')}</h3>
          <div className="stat-grid" style={{ marginBottom: 12 }}>
            <div className="stat-card"><div className="s-label">{t('menuItemsCount')}</div>
              <div className="s-value">{v12.menu.items}</div></div>
            <div className="stat-card"><div className="s-label">{t('todayDelivery')}</div>
              <div className="s-value">{v12.delivery_today.orders}</div></div>
            <div className="stat-card"><div className="s-label">{t('zonesCount')} / {t('driversCount')}</div>
              <div className="s-value">{v12.delivery_today.zones} / {v12.delivery_today.drivers}</div></div>
          </div>
          {user?.role === 'owner' && (
            <div className="toolbar" style={{ marginBottom: 16 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => pushNow('menu-snapshot')} disabled={busy}>{t('pushMenuNow')}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => pushNow('delivery-stats')} disabled={busy}>{t('pushDeliveryNow')}</button>
            </div>
          )}
          {v12.shift_rejects && v12.shift_rejects.length > 0 && (
            <div className="card" style={{ padding: 12, marginBottom: 16, borderColor: 'var(--danger)' }}>
              <h4 style={{ margin: '0 0 6px', fontWeight: 800 }}>{t('shiftRejects')} ({v12.shift_rejects.length})</h4>
              <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '0 0 8px' }}>{t('shiftRejectsHint')}</p>
              <ul style={{ margin: '0 0 8px', paddingInlineStart: 18, fontSize: 'var(--fh-fs-13)' }}>
                {v12.shift_rejects.map(r => <li key={r.shift_id}>#{r.shift_id} — {r.reason} <span style={{ color: 'var(--muted)' }}>({r.rejected_at})</span></li>)}
              </ul>
              {user?.role === 'owner' && (
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try { await api.post('/integrations/shift-rejects/clear', {}); await load(); showToast(t('pushDone')); }
                  catch (e) { showToast(e.message, true); }
                  setBusy(false);
                }}>{t('shiftRejectClear')}</button>
              )}
            </div>
          )}
        </>
      )}
      {v12?.events_outbox && v12.events_outbox.pending > 0 && (
        <div className="card" style={{ padding: 12, marginBottom: 16, borderColor: 'var(--amber, #d9a441)' }}>
          <h4 style={{ margin: '0 0 6px', fontWeight: 800 }}>{t('outboxTitle')} ({v12.events_outbox.pending})</h4>
          <p style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)', margin: '0 0 6px' }}>{t('outboxHint')}</p>
          <div style={{ fontSize: 'var(--fh-fs-13)', display: 'grid', gap: 2 }}>
            <span>{t('outboxLastOk')}: <b>{v12.events_outbox.last_ok_at || t('outboxNoContact')}</b></span>
            {v12.events_outbox.last_fail_at && <span>{t('outboxLastFail')}: <b>{v12.events_outbox.last_fail_at}</b></span>}
            {v12.events_outbox.oldest_pending_at && <span>{t('outboxOldest')}: <b>{v12.events_outbox.oldest_pending_at}</b></span>}
            {v12.events_outbox.last_error && <span style={{ color: 'var(--danger)' }}>{v12.events_outbox.last_error}</span>}
          </div>
        </div>
      )}
      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat-card"><div className="s-label">{t('pendingEvents')}</div>
          <div className="s-value" style={{ color: data.pending > 0 ? 'var(--danger)' : 'var(--primary)' }}>{data.pending}</div></div>
        <div className="stat-card"><div className="s-label">{t('sentEvents')}</div>
          <div className="s-value">{data.sent}</div></div>
        <div className="stat-card"><div className="s-label">أحداث فشلت (هتعيد لوحدها)</div>
          <div className="s-value" style={{ color: (data.failed || 0) > 0 ? 'var(--danger)' : 'var(--primary)' }}>{data.failed || 0}</div></div>
      </div>
      {(data.failed || 0) > 0 && (
        <p style={{ color: 'var(--danger)', fontSize: 'var(--fh-fs-13)', margin: '0 0 14px' }}>
          {data.failed} حدث فشل في الإرسال ولسه متبعتش — أول إعادة محاولة: {data.next_retry_at || '—'}
        </p>
      )}
      <div className="toolbar" style={{ marginBottom: 14 }}>
        <button className="btn btn-primary btn-sm" onClick={retry} disabled={busy}>{t('retryNow')}</button>
      </div>
      <table ref={cardRef} className="data-table cardify">
        <thead>
          <tr><th>{t('date')}</th><th>{t('branch')}</th><th>{t('receiptNo')}</th><th>{t('status')}</th><th>{t('sentCol')}</th><th>{t('notes')}</th></tr>
        </thead>
        <tbody>
          {data.recent.map(e => (
            <tr key={e.event_id}>
              <td style={{ fontSize: 'var(--fh-fs-13)' }}>{e.created_at}</td>
              <td>{e.branch}</td>
              <td style={{ fontWeight: 700 }}>{e.order_id}</td>
              <td><span className={`badge ${e.status === 'paid' ? 'green' : 'amber'}`}>{e.status === 'paid' ? t('paid') : e.status === 'waste' ? t('mv_waste') : e.status}</span></td>
              <td>{e.sent ? <span className="badge green">✓</span> : <span className="badge amber">{t('pendingEvents')} ({e.attempts})</span>}</td>
              <td style={{ fontSize: 'var(--fh-fs-13)', color: 'var(--danger)' }}>{e.last_error || ''}</td>
            </tr>
          ))}
          {data.recent.length === 0 && <tr><td colSpan="6"><div className="cart-empty"><EmptyArt kind="receipt" caption={t('noSyncEvents')} /></div></td></tr>}
        </tbody>
      </table>
    </div>
  );
}
