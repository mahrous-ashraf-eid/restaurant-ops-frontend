import React, { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import Icon from '../Icon.jsx';

// Smart assistant: floating chat that asks the server (free keyword matching
// over live branch data, permissions enforced server-side). No external AI.
export default function Assistant() {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false);
  // v3.41: زرار المساعد بقى في الكورنر — الكورنر بيبعت الحدث ده
  useEffect(() => { const h = () => setOpen(o => !o); window.addEventListener('fh-assist', h); return () => window.removeEventListener('fh-assist', h); }, []);
  const [msgs, setMsgs] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [topics, setTopics] = useState(null);
  const listRef = useRef(null);

  // Role-tailored chips: the server returns only the topics this role may ask.
  useEffect(() => {
    if (!open || topics) return;
    api.get(`/assistant/topics?lang=${lang}`).then(r => setTopics(r.topics || [])).catch(() => {});
  }, [open, lang]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [msgs, open]);

  const ask = async (text) => {
    const question = (text ?? q).trim();
    if (!question || busy) return;
    setMsgs(m => [...m, { me: true, text: question }]);
    setQ('');
    setBusy(true);
    try {
      const r = await api.post('/assistant/ask', { q: question });
      setMsgs(m => [...m, { me: false, text: r.answer }]);
    } catch (e) {
      setMsgs(m => [...m, { me: false, text: t('asstErrGeneric') }]);
    }
    setBusy(false);
  };

  const suggestions = topics ? topics.map(x => x.q) : [t('asstSug1'), t('asstSug2'), t('asstSug3'), t('asstSug4')];

  return (
    <>
      <button className="asst-fab" title={t('asstTitle')} aria-label={t('asstTitle')} onClick={() => setOpen(o => !o)}>
        <Icon name="sparkles" size={22} />
      </button>
      {open && (
        <div className="asst-panel" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <div className="asst-head">
            <Icon name="sparkles" size={18} />
            <div>
              <div className="asst-title">{t('asstTitle')}</div>
              <div className="asst-sub">{t('asstSub')}</div>
            </div>
            <button className="asst-close" onClick={() => setOpen(false)} aria-label={t('close')}>×</button>
          </div>
          <div className="asst-list" ref={listRef}>
            {msgs.length === 0 && <div className="asst-empty">{t('asstEmpty')}</div>}
            {msgs.map((m, i) => (
              <div key={i} className={`asst-msg${m.me ? ' me' : ''}`}>{m.text}</div>
            ))}
            {busy && <div className="asst-msg">{t('asstThinking')}</div>}
          </div>
          {suggestions.length > 0 && (
            <div className="asst-chips">
              {suggestions.map(s => <button key={s} className="asst-chip" onClick={() => ask(s)}>{s}</button>)}
            </div>
          )}
          <div className="asst-input-row">
            <input
              className="asst-input"
              value={q}
              placeholder={t('asstPlaceholder')}
              onChange={e => setQ(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && ask()}
            />
            <button className="asst-send" onClick={() => ask()} disabled={busy || !q.trim()}>{t('asstSend')}</button>
          </div>
        </div>
      )}
    </>
  );
}
