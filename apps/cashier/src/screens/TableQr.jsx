import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { PrintPortal } from '../components.jsx';

const BASE_KEY = 'fh-qr-base';

export default function TableQr() {
  const { lang } = useLang();
  const { showToast } = useApp();
  const T = (ar, en) => (lang === 'ar' ? ar : en);
  const [rows, setRows] = useState(null);
  const [name, setName] = useState('');
  const [base, setBase] = useState(() => { try { return localStorage.getItem(BASE_KEY) || window.location.origin; } catch { return window.location.origin; } });
  const [imgs, setImgs] = useState({});
  const [printing, setPrinting] = useState(null); // 'all' | id
  const [err, setErr] = useState('');
  const [cfg, setCfg] = useState(null);
  const [tech, setTech] = useState(false); // the address text under each code is a technical detail: only shown inside «تفاصيل تقنية»

  const load = () => api.get('/table-qr').then(setRows).catch(e => { setRows([]); setErr(e.message || 'error'); });
  useEffect(() => { load(); }, []);
  useEffect(() => {
    api.get('/table-qr/config').then(c => {
      setCfg(c);
      let stored = ''; try { stored = localStorage.getItem(BASE_KEY) || ''; } catch { }
      if (c.public_base && !stored) setBase(c.public_base);
    }).catch(() => { });
  }, []);
  const baseOk = /^https?:\/\/[^\s/]+/i.test(base.trim());
  const cleanBase = base.trim().replace(/\/+$/, '');
  const isLocal = /^https?:\/\/(localhost|127\.|\[::1\])/i.test(cleanBase);
  const urlFor = (r) => `${cleanBase}/t/${r.token}`;

  useEffect(() => {
    if (!rows || !baseOk) return;
    let alive = true;
    (async () => {
      const out = {};
      for (const r of rows) out[r.id] = await QRCode.toDataURL(urlFor(r), { margin: 1, width: 320, errorCorrectionLevel: 'M' });
      if (alive) setImgs(out);
    })();
    return () => { alive = false; };
  }, [rows, cleanBase, baseOk]);

  const saveBase = (v) => { setBase(v); try { localStorage.setItem(BASE_KEY, v); } catch { } };
  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    try { await api.post('/table-qr', { label: name.trim() }); setName(''); setErr(''); load(); }
    catch (x) { showToast(x.message || 'error', true); }
  };
  const patch = async (r, body, ask) => {
    if (ask && !window.confirm(ask)) return;
    try { await api.put(`/table-qr/${r.id}`, body); load(); } catch (x) { showToast(x.message || 'error', true); }
  };
  const del = async (r) => {
    if (!window.confirm(T('حذف الكود ده؟ الاستيكر المطبوع هيبطل يشتغل.', 'Delete this code? The printed sticker will stop working.'))) return;
    try { await api.del(`/table-qr/${r.id}`); load(); } catch (x) { showToast(x.message || 'error', true); }
  };
  const print = (what) => {
    setPrinting(what);
    setTimeout(() => window.print(), 250);
    const after = () => { setPrinting(null); window.removeEventListener('afterprint', after); };
    window.addEventListener('afterprint', after);
  };
  const toPrint = useMemo(() => (printing === 'all' ? (rows || []).filter(r => r.active) : (rows || []).filter(r => r.id === printing)), [printing, rows]);

  return (
    <div className="page">
      <h1 className="page-title">{T('QR الطاولات', 'Table QR codes')}</h1>
      <div className="page-sub">{T('اعمل كود لكل طاولة واطبعه والصقه عليها. لما الزبون يمسحه، الإشعار بيوصل للكاشير والتابلت.', 'Make a code per table, print it and stick it on the table. When a guest scans it, the cashier and tablets get a notification.')}</div>

      <div className="card qr-setup">
        <div className="qr-how">{T('اطبع الكود والصقه على الطاولة. الزبون يفتح الكاميرا في تليفونه (من أي جهاز على نفس الشبكة) ويمسح الكود.', 'Print the code and stick it on the table. The customer opens the phone camera (any device on the same network) and scans it.')}</div>
        {(!baseOk || isLocal) && <div className="qr-warn">{T('الكود لسه مش جاهز يتفتح من تليفونات الزباين. افتح «تفاصيل تقنية» واكتب عنوان الشبكة.', 'The code cannot be opened from customer phones yet. Open "Technical details" and set the network address.')}</div>}
        <details className="qr-help qr-tech" onToggle={e => setTech(e.currentTarget.open)}>
          <summary>{T('تفاصيل تقنية', 'Technical details')}</summary>
        <div className="field" style={{ marginBottom: 10 }}>
          <label>{T('عنوان السيرفر اللي التليفونات بتفتحه', 'Server address phones will open')}</label>
          <input dir="ltr" value={base} onChange={e => saveBase(e.target.value)} placeholder="http://192.168.1.10:4600" />
        </div>
        {cfg && cfg.public_base && <div className="qr-ok">{T('العنوان العام متظبط من السيرفر.', 'Public address is set on the server.')}</div>}
        <div className="qr-sub">
          <b>{T('إزاي الزبون يفتح الكود من النت بتاعه (من غير واي فاي المحل)؟', 'How can customers open the code on mobile data (not the shop wifi)?')}</b>
          <ol>
            <li>{T('اختار عنوان عام يوصل للجهاز ده: دومين المحل، أو نفق آمن (زي كلاود فلير أو إنجروك)، أو فتح بورت في الراوتر.', 'Pick a public address that reaches this PC: a domain, a secure tunnel (Cloudflare Tunnel or ngrok), or a router port-forward.')}</li>
            <li>{T('وجّه النفق لبورت الزبائن بس. البورت ده بيعرض صفحات الطاولات فقط، مش التطبيق ولا الداتا.', 'Point the tunnel at the customer-only port (TABLE_PUBLIC_PORT). It serves the table pages only, never the app or data.')}</li>
            <li>{T('اكتب العنوان العام في الخانة اللي فوق أو في إعدادات التشغيل (العنوان العام)، وبعدها اطبع الأكواد.', 'Type that public address in the box above or in PUBLIC_BASE_URL, then print the codes.')}</li>
          </ol>
          <div className="qr-note">{T('التفاصيل في ملف «دليل الدخول العام للطاولات» جوه مجلد التوثيق', 'Details: docs/TABLE-QR-PUBLIC-ACCESS.md')}</div>
        </div>
        </details>
        <form className="qr-add" onSubmit={add}>
          <input value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder={T('اسم الطاولة (مثلا: طاولة 5 أو التراس 2)', 'Table name (e.g. Table 5 or Terrace 2)')} aria-label={T('اسم الطاولة', 'Table name')} />
          <button className="btn btn-primary" type="submit" disabled={!name.trim()}>{T('+ إنشاء كود', '+ Create code')}</button>
          <button className="btn btn-ghost" type="button" disabled={!rows || !rows.some(r => r.active) || !baseOk} onClick={() => print('all')}>{T('طباعة الكل', 'Print all')}</button>
        </form>
      </div>
      {err && <div className="qr-warn">{err}</div>}

      {rows && rows.length === 0 && !err && <div className="card" style={{ padding: 24, textAlign: 'center', color: 'var(--muted)' }}>{T('لسه مفيش أكواد. اكتب اسم طاولة واضغط إنشاء كود.', 'No codes yet. Type a table name and press Create code.')}</div>}
      <div className="qr-grid">
        {(rows || []).map(r => (
          <div key={r.id} className={`card qr-card${r.active ? '' : ' off'}`}>
            <div className="qr-name">{r.label}</div>
            {imgs[r.id] ? <img className="qr-img" src={imgs[r.id]} alt={`QR ${r.label}`} /> : <div className="qr-img ph" />}
            {tech && <div className="qr-url" dir="ltr">{baseOk ? urlFor(r) : ''}</div>}
            <div className="qr-acts">
              <button className="btn btn-primary btn-sm" disabled={!baseOk} onClick={() => print(r.id)}>{T('طباعة', 'Print')}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => { const n = window.prompt(T('اسم الطاولة', 'Table name'), r.label); if (n && n.trim() && n.trim() !== r.label) patch(r, { label: n.trim() }); }}>{T('تعديل الاسم', 'Rename')}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => patch(r, { active: !r.active })}>{r.active ? T('إيقاف', 'Disable') : T('تفعيل', 'Enable')}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => patch(r, { regenerate: true }, T('كود جديد؟ الاستيكر القديم هيبطل يشتغل.', 'New code? The old sticker will stop working.'))}>{T('كود جديد', 'New code')}</button>
              <button className="btn btn-danger btn-sm" onClick={() => del(r)}>{T('حذف', 'Delete')}</button>
            </div>
          </div>
        ))}
      </div>

      {printing && (
        <PrintPortal>
          <div className="qr-sheet">
            {toPrint.map(r => (
              <div key={r.id} className="qr-sticker">
                <div className="qs-name">{r.label}</div>
                {imgs[r.id] && <img src={imgs[r.id]} alt="" />}
                <div className="qs-line">{cfg && cfg.ordering_url ? 'امسح الكود: نادي الويتر أو اطلب بنفسك' : 'امسح الكود عشان تنادي الويتر'}</div>
                <div className="qs-line en">{cfg && cfg.ordering_url ? 'Scan to call the waiter or order' : 'Scan to call the waiter'}</div>
              </div>
            ))}
          </div>
        </PrintPortal>
      )}
    </div>
  );
}
