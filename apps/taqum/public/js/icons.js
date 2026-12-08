/* طاقم — أيقونات SVG داخل التطبيق بدل الإيموجي: تظهر صح على أي جهاز بدون خط إيموجي. */
(function () {
  const C = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const R = (x, y, w, h, r) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r || 0}"/>`;
  const P = (d) => `<path d="${d}"/>`;
  const I = {
    home: P('M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6'),
    users: C(9, 8, 3.5) + P('M2 20c0-3.5 3-6 7-6s7 2.5 7 6') + C(17, 9, 2.5) + P('M17 14c3 0 5 2 5 5'),
    user: C(12, 8, 4) + P('M4 21c0-4 4-6 8-6s8 2 8 6'),
    clock: C(12, 12, 9) + P('M12 7v5l3 2'),
    coin: C(12, 12, 9) + P('M14.5 9c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1 0-2-.5-2.5-1.5M12 5.5v2M12 16.5v2'),
    cash: R(2, 6, 20, 12, 2) + C(12, 12, 2.5) + P('M6 12h.01M18 12h.01'),
    cal: R(3, 5, 18, 16, 2) + P('M3 10h18M8 3v4M16 3v4'),
    pencil: P('M4 20l1-4 11-11 3 3-11 11zM14 7l3 3'),
    bug: C(12, 14, 5) + P('M12 9V5M7 11L4 9M17 11l3-2M7 16H3M17 16h4M9 5l3 2 3-2'),
    gear: P('M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4'),
    transfer: P('M8 3L4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4'),
    palm: P('M12 21V10M12 10C9 6 5 6 3 8c3-1 6 0 9 2zM12 10c3-4 7-4 9-2-3-1-6 0-9 2zM12 10c-1-3 0-6 2-7-.5 3-.5 5-2 7z'),
    phone: R(7, 2, 10, 20, 2) + P('M11 18h2'),
    key: C(8, 15, 4) + P('M11 12l9-9M16 8l3 3'),
    bars: P('M4 20V10M10 20V4M16 20v-7M22 20H2'),
    trend: P('M3 17l6-6 4 4 8-8M15 7h6v6'),
    finger: P('M12 3a8 8 0 0 0-8 8M12 7a4 4 0 0 0-4 4v3M12 11v5M16 11a4 4 0 0 0-4-4M20 11a8 8 0 0 0-8-8M16 11v5c0 3-1 5-3 6M8 14c0 3 1 5 3 7'),
    refresh: P('M21 12a9 9 0 0 1-15 6.7L3 16M3 12a9 9 0 0 1 15-6.7L21 8M3 21v-5h5M21 3v5h-5'),
    printer: P('M6 9V3h12v6') + R(3, 9, 18, 8, 2) + P('M6 14h12v7H6z'),
    down: P('M12 3v12M7 10l5 5 5-5M4 21h16'),
    up: P('M12 15V3M7 8l5-5 5 5M4 21h16'),
    coffee: P('M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h2a2 2 0 0 1 0 4h-2M7 2v3M11 2v3'),
    undo: P('M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3'),
    help: C(12, 12, 9) + P('M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01'),
    shield: P('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'),
    doc: R(5, 3, 14, 18, 2) + P('M9 8h6M9 12h6M9 16h4'),
    link: P('M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'),
    moon: P('M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z'),
    sun: C(12, 12, 4) + P('M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5'),
    fish: P('M3 12c3-5 9-6 13-3l5-3v12l-5-3c-4 3-10 2-13-3z') + C(8, 11, .6),
    camera: R(3, 7, 18, 13, 2) + P('M8 7l2-3h4l2 3') + C(12, 13, 3.5),
    lock: R(5, 11, 14, 10, 2) + P('M8 11V7a4 4 0 0 1 8 0v4'),
    search: C(11, 11, 7) + P('M21 21l-5-5'),
    bulb: P('M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10z'),
    gift: R(3, 8, 18, 4, 1) + R(5, 12, 14, 9, 1) + P('M12 8v13M12 8c-3 0-4-4-1-4 2 0 1 4 1 4zM12 8c3 0 4-4 1-4-2 0-1 4-1 4z'),
    pin: P('M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z') + C(12, 10, 2.5),
    rocket: P('M5 19c-1-3 0-5 2-7l5-5c3-3 6-3 8-3 0 2 0 5-3 8l-5 5c-2 2-4 3-7 2zM9 15l-4 4') + C(15, 9, 1.5),
    save: P('M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7'),
    door: P('M6 21V3h12v18M3 21h18M14 12h.01'),
    scale: P('M12 3v18M5 21h14M4 7h16M4 7l-2 7a3 3 0 0 0 6 0zM20 7l-2 7a3 3 0 0 0 6 0z'),
    store: P('M4 9l1-5h14l1 5M4 9v11h16V9M4 9c0 2 4 2 4 0 0 2 4 2 4 0 0 2 4 2 4 0 0 2 4 2 4 0M10 20v-6h4v6'),
    warn: P('M12 3l10 18H2zM12 10v5M12 18h.01'),
    ok: C(12, 12, 9) + P('M8 12l3 3 5-6'),
    no: C(12, 12, 9) + P('M9 9l6 6M15 9l-6 6'),
    plus: P('M12 5v14M5 12h14'),
    copy: R(9, 9, 11, 11, 2) + P('M5 15V6a2 2 0 0 1 2-2h9'),
    dot: '<circle cx="12" cy="12" r="6" fill="currentColor" stroke="none"/>',
  };
  const MAP = {
    '🏠': 'home', '👥': 'users', '🙋': 'user', '👤': 'user', '🕒': 'clock', '🕐': 'clock', '💰': 'coin', '💸': 'cash',
    '📅': 'cal', '✏': 'pencil', '🐞': 'bug', '⚙': 'gear', '🌴': 'palm', '📱': 'phone', '📲': 'phone', '🔑': 'key',
    '📊': 'bars', '📈': 'trend', '👆': 'finger', '🖐': 'finger', '🔄': 'refresh', '🔁': 'transfer', '🖨': 'printer', '⬇': 'down', '📥': 'down',
    '⬆': 'up', '📤': 'up', '☕': 'coffee', '↩': 'undo', '❓': 'help', '🛡': 'shield', '📜': 'doc', '📋': 'doc', '🧾': 'doc',
    '🔗': 'link', '🌙': 'moon', '☀': 'sun', '🐟': 'fish', '📷': 'camera', '🔐': 'lock', '🔍': 'search', '🔎': 'search',
    '💡': 'bulb', '🎁': 'gift', '📍': 'pin', '🚀': 'rocket', '💾': 'save', '🚪': 'door', '⚖': 'scale', '🏪': 'store',
    '🗓': 'cal', '🪙': 'coin', '⚠': 'warn', '✅': 'ok', '❌': 'no', '🟢': 'dot', '🔴': 'dot', '🟡': 'dot', '➕': 'plus', '⧉': 'copy',
  };
  const COLOR = { '✅': '#16794a', '🟢': '#16a34a', '❌': '#c0392b', '🔴': '#dc2626', '🟡': '#d97706', '⚠': '#d97706' };
  const RE = new RegExp('(' + Object.keys(MAP).join('|') + ')\\uFE0F?', 'gu');
  const STRIP = new RegExp(Object.keys(MAP).join('|') + '|\\uFE0F', 'gu');
  function svg(ch) {
    const s = document.createElement('span'); s.className = 'ic'; s.setAttribute('aria-hidden', 'true');
    if (COLOR[ch]) s.style.color = COLOR[ch];
    s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${I[MAP[ch]]}</svg>`;
    return s;
  }
  function fix(root) {
    if (!root) return;
    if (root.nodeType === 3) {
      const p = root.parentNode; if (!p || /^(SCRIPT|STYLE|TEXTAREA|INPUT|TITLE)$/.test(p.nodeName)) return;
      const t = root.nodeValue; RE.lastIndex = 0; if (!RE.test(t)) return;
      const f = document.createDocumentFragment(); let last = 0; RE.lastIndex = 0; let m;
      while ((m = RE.exec(t))) { if (m.index > last) f.appendChild(document.createTextNode(t.slice(last, m.index))); f.appendChild(svg(m[1])); last = RE.lastIndex; }
      if (last < t.length) f.appendChild(document.createTextNode(t.slice(last)));
      p.replaceChild(f, root); return;
    }
    if (root.nodeType !== 1 || /^(SCRIPT|STYLE|TEXTAREA)$/.test(root.nodeName)) return;
    if (root.querySelectorAll) for (const e of [root, ...root.querySelectorAll('[placeholder],[title],[aria-label]')])
      for (const a of ['placeholder', 'title', 'aria-label']) { const v = e.getAttribute && e.getAttribute(a); if (v) { STRIP.lastIndex = 0; if (STRIP.test(v)) { STRIP.lastIndex = 0; e.setAttribute(a, v.replace(STRIP, '').trim()); } } }
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const list = []; let n;
    while ((n = w.nextNode())) list.push(n);
    list.forEach(fix);
  }
  function label(root) {
    if (!root || !root.querySelectorAll) return;
    const ts = root.matches && root.matches('table.cardm') ? [root] : [...root.querySelectorAll('table.cardm')];
    for (const t of ts) {
      const hs = [...t.querySelectorAll('thead th')].map((h) => h.textContent.trim());
      for (const tr of t.querySelectorAll('tbody tr')) [...tr.children].forEach((td, i) => { if (!td.dataset.l && hs[i] && !td.hasAttribute('colspan')) td.dataset.l = hs[i]; });
    }
  }
  function start() {
    fix(document.body); label(document.body);
    new MutationObserver((ms) => { for (const m of ms) { m.addedNodes.forEach((n) => { fix(n); label(n); }); if (m.type === 'characterData') fix(m.target); } })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
