import React, { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n.jsx';
import { api } from './api.js';

// Table-call bell: polls the branch's open QR calls, beeps + toasts on a new one, lists them in a panel.
let audioCtx = null;
const knownIds = new Set();
let firstLoadDone = false;
if (typeof window !== 'undefined') {
  const unlock = () => { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch { } };
  window.addEventListener('pointerdown', unlock, { once: false });
}
function beep() {
  try {
    if (!audioCtx) return;
    [0, 0.22].forEach((d, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = i ? 1175 : 880; o.connect(g); g.connect(audioCtx.destination);
      const t0 = audioCtx.currentTime + d; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
      o.start(t0); o.stop(t0 + 0.32);
    });
  } catch { }
}

// ---- alerts setup: sound unlock + Web Push + screen wake lock, all started by ONE tap ----
let wakeLock = null;
async function takeWakeLock() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && localStorage.getItem('fh-alerts') === '1') takeWakeLock(); });
const b64uToBytes = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function subscribePush(ask) {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'default' && ask) await Notification.requestPermission();
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) { const { key } = await api.get('/push/key'); sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(key) }); }
  await api.post('/push/subscribe', sub.toJSON());
  return 'on';
}
async function enableAlerts() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') await audioCtx.resume(); beep(); } catch { }
  await takeWakeLock();
  let push = 'off';
  try { push = await subscribePush(true); } catch { push = 'off'; }
  try { localStorage.setItem('fh-alerts', '1'); } catch { }
  return push;
}

export function BellIcon({ size = 17 }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>;
}

export default function CallBell({ className = '', showToast, notes = [] }) {
  const { lang } = useLang();
  const T = (ar, en) => (lang === 'ar' ? ar : en);
  const [calls, setCalls] = useState([]);
  const [open, setOpen] = useState(false);
  const [alerts, setAlerts] = useState(() => { try { return localStorage.getItem('fh-alerts') === '1' ? 'on' : 'off'; } catch { return 'off'; } });
  const [push, setPush] = useState(pushSupported() ? (Notification.permission === 'granted' ? 'on' : Notification.permission === 'denied' ? 'denied' : 'off') : 'unsupported');
  const toastRef = useRef(showToast);
  toastRef.current = showToast;

  const load = async () => {
    try {
      const rows = await api.get('/table-calls');
      const fresh = rows.filter(r => r.status === 'new' && !knownIds.has(r.id));
      rows.forEach(r => knownIds.add(r.id));
      if (firstLoadDone && fresh.length) {
        beep();
        const f = fresh[0];
        toastRef.current && toastRef.current(`${f.label}: ${lang === 'ar' ? f.kind_ar : f.kind_en}`);
      }
      if (fresh.length || !firstLoadDone) firstLoadDone = true;
      firstLoadDone = true;
      setCalls(rows);
    } catch { /* offline or logged out: keep last list */ }
  };
  useEffect(() => { load(); const id = setInterval(load, 6000); return () => clearInterval(id); }, [lang]);

  // already allowed on this device before: quietly re-attach push and the wake lock after every login
  useEffect(() => { if (alerts === 'on') { takeWakeLock(); subscribePush(false).then(setPush).catch(() => { }); } }, []);
  // keep ringing every 20s while a call is still unanswered; flash the tab title so a muted tablet is still noticed
  const nNewRef = useRef(0);
  useEffect(() => {
    const n = calls.filter(c => c.status === 'new').length; nNewRef.current = n;
    if (!n) { document.title = baseTitle.current; return; }
    let on = false;
    const blink = setInterval(() => { on = !on; document.title = on ? `(${nNewRef.current}) ${lang === 'ar' ? 'نداء طاولة' : 'Table call'}` : baseTitle.current; }, 1000);
    const ring = setInterval(beep, 20000);
    return () => { clearInterval(blink); clearInterval(ring); document.title = baseTitle.current; };
  }, [calls, lang]);
  const baseTitle = useRef(typeof document !== 'undefined' ? document.title : '');
  const turnOn = async () => { const p = await enableAlerts(); setAlerts('on'); setPush(p); };
  const alertsMsg = push === 'on' ? T('التنبيهات شغالة (صوت + إشعار + الشاشة صاحية)', 'Alerts on (sound + notification + screen awake)')
    : push === 'denied' ? T('الإشعارات متقفلة من إعدادات المتصفح. الصوت شغال، لكن مش هيجيلك إشعار والشاشة مقفولة.', 'Notifications are blocked in browser settings. Sound works, but no alert while the screen is locked.')
    : push === 'unsupported' ? T('الجهاز ده مش بيدعم الإشعارات في الخلفية. الصوت والوميض شغالين طول ما الصفحة مفتوحة.', 'This device cannot notify in the background. Sound and flashing work while the page is open.')
    : T('الصوت شغال، بس لسه مفيش إشعار للشاشة المقفولة.', 'Sound works, background notification is not enabled yet.');
  const act = async (id, what) => { try { await api.post(`/table-calls/${id}/${what}`, {}); } catch { } load(); };
  const nNew = calls.filter(c => c.status === 'new').length;
  const ago = (s) => (s < 60 ? T('دلوقتي', 'now') : T(`من ${Math.floor(s / 60)} د`, `${Math.floor(s / 60)} min`));

  return (
    <>
      <button className={`lang-toggle bell-btn ${className}${nNew ? ' ringing' : ''}`} title={T('نداءات الطاولات', 'Table calls')} aria-label={T('نداءات الطاولات', 'Table calls')} onClick={() => setOpen(o => !o)}>
        <BellIcon />
        {(calls.length + notes.length) > 0 && <span className="bell-badge">{calls.length + notes.length}</span>}
        {/* v3.54: مفيش نقطة حمرا — البادج رقم بس، ولو مفيش عدّاد مفيش بادج */}
      </button>
      {open && (
        <>
          <div className="bell-scrim" onClick={() => setOpen(false)} />
          <div className="bell-panel" role="dialog" aria-label={T('نداءات الطاولات', 'Table calls')}>
            <div className="bell-head"><b>{T('الإشعارات', 'Notifications')}</b><span style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-13)' }}>{notes.length}</span></div>
            {notes.length === 0
              ? <div className="bell-empty">{T('مفيش إشعارات دلوقتي', 'No notifications')}</div>
              : notes.map(n => (
                <button key={n.k} className="bell-row" style={{ width: '100%', textAlign: 'start', cursor: 'pointer' }} onClick={() => { setOpen(false); if (n.go) n.go(); }}>{n.text}</button>
              ))}
            <div className="bell-head"><b>{T('نداءات الطاولات', 'Table calls')}</b><button className="modal-x" onClick={() => setOpen(false)} aria-label="close">×</button></div>
            <div className={`bell-alerts ${alerts === 'on' && push === 'on' ? 'ok' : ''}`}>
              <div>{alerts === 'on' ? alertsMsg : T('ابدأ الوردية: فعّل التنبيهات مرة واحدة عشان الصوت والإشعار يشتغلوا حتى لو الشاشة مقفولة.', 'Start shift: turn alerts on once so sound and notifications work even when the screen is locked.')}</div>
              {(alerts !== 'on' || push === 'off') && <button className="btn btn-primary btn-sm" onClick={turnOn}>{T('تفعيل التنبيهات', 'Turn alerts on')}</button>}
            </div>
            {calls.length === 0 && <div className="bell-empty">{T('مفيش نداءات دلوقتي', 'No calls right now')}</div>}
            {calls.map(c => (
              <div key={c.id} className={`bell-row ${c.status}`}>
                <div className="bell-info">
                  <div className="bell-t">{c.label}</div>
                  <div className="bell-k">{lang === 'ar' ? c.kind_ar : c.kind_en}{c.note ? ` ${c.note}` : ''} · {ago(c.age_s)}{c.status === 'seen' && c.seen_by ? ` · ${c.seen_by}` : ''}</div>
                </div>
                <div className="bell-acts">
                  {c.status === 'new' && <button className="btn btn-ghost btn-sm" onClick={() => act(c.id, 'seen')}>{T('استلمت', 'Got it')}</button>}
                  <button className="btn btn-primary btn-sm" onClick={() => act(c.id, 'done')}>{T('تم', 'Done')}</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
