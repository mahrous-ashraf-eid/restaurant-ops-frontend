import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import { LangProvider } from './i18n.jsx';
import './styles.css';

// v3.80: بانر «نسخة جديدة» لما الـservice worker يبقى مستني — بدل ما الإصلاح يستنى
// المستخدم يمسح الكاش بإيده. النسخة الظاهرة بتيجي من /build.json (بصمة البناء).
// v3.80: بصمة البناء ظاهرة على الشاشة — أي حد يبص يعرف شغال على أنهي نسخة
fetch('/build.json', { cache: 'no-store' }).then((r) => r.json()).then((b) => {
  const chip = document.createElement('div');
  chip.setAttribute('data-testid', 'build-stamp');
  chip.title = 'بصمة البناء — لو مختلفة عن النسخة اللي على الديسك يبقى المتصفح شغال على نسخة قديمة';
  chip.style.cssText = 'position:fixed;bottom:2px;inset-inline-start:4px;z-index:9998;font-family:monospace;font-size:var(--fh-fs-11);color:#8a8a8a;opacity:.75;pointer-events:none';
  chip.textContent = `v${String(b.stamp || '—')}`;
  document.body.appendChild(chip);
}).catch(() => { });

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    const announce = (w) => {
      if (!w) return;
      const bar = document.createElement('div');
      bar.setAttribute('data-testid', 'new-version-bar');
      bar.style.cssText = 'position:fixed;inset-inline:0;bottom:0;z-index:9999;background:#111;color:#fff;padding:10px 16px;font-family:Tahoma,sans-serif;font-size:var(--fh-fs-13);display:flex;gap:12px;align-items:center;justify-content:center';
      bar.innerHTML = '<span>فيه نسخة جديدة من البرنامج — أعد التحميل عشان تشتغل عليها</span>';
      const btn = document.createElement('button');
      btn.textContent = 'أعد التحميل';
      btn.style.cssText = 'background:var(--fh-brand);color:var(--fh-on-brand);border:0;border-radius:var(--fh-r-btn);padding:6px 14px;min-height:var(--fh-tap);font-weight:700;cursor:pointer';
      btn.onclick = () => { w.postMessage({ type: 'SKIP_WAITING' }); location.reload(); };
      bar.appendChild(btn);
      document.body.appendChild(bar);
    };
    announce(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) announce(w); }); });
  }).catch(() => { });
}

createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <LangProvider>
      <App />
    </LangProvider>
  </ErrorBoundary>
);

// v3.92-tokens: ترويسة واحدة — fh-ui.js بيرسم شيب الهوية قبل ما React يركّب،
// فبنسيب اللي جوه الترويسة بس ونشيل أي نسخة زايدة برّاها.
(() => {
  let n = 0;
  const iv = setInterval(() => {
    document.querySelectorAll('#app-user-line').forEach((el) => { if (!el.closest('.fh-head')) el.remove(); });
    if (++n > 25) clearInterval(iv);
  }, 400);
})();
