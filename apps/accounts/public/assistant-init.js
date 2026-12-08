// Starts the floating assistant (✦) once someone is signed in. Read-only helper, answers from the ledger's own reports.
(function () {
  let started = false;
  async function check() {
    if (started) return;
    try {
      const r = await fetch('/api/me', { credentials: 'same-origin' });
      if (!r.ok) return;
      started = true; clearInterval(t);
      window.FHAssist({
        url: '/api/assistant',
        headers: () => ({ 'x-requested-with': 'ledger' }),
        about: 'حسابات نور البحر: المبيعات والمصروفات والخزنة',
        pos: 'bottom:16px;left:12px',
        hints: ['مبيعات النهارده؟', 'مصروفات الشهر', 'ربح الشهر', 'رصيد الخزنة', 'إزاي أسجل مصروف؟'],
      });
    } catch (e) { /* offline: try again later */ }
  }
  const t = setInterval(check, 2000);
  check();
})();
