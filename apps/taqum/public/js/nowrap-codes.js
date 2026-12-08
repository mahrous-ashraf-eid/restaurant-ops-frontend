// Employee and item codes such as DEM-0001 must stay on one line. Wrap them in a no-break span after each render.
(function () {
  const RX = /\b(?:[A-Z]{2,5}-\d{2,6}|\d{4}-\d{2}-\d{2})\b/;
  let busy = false, timer = null;
  function wrap(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) { const p = n.parentNode; if (!p || /^(SCRIPT|STYLE|TEXTAREA|OPTION|INPUT)$/.test(p.nodeName) || (p.classList && p.classList.contains('nbcode'))) return NodeFilter.FILTER_REJECT; return RX.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT; }
    });
    const nodes = []; let n; while ((n = walker.nextNode())) nodes.push(n);
    for (const t of nodes) {
      const frag = document.createDocumentFragment(); let s = t.nodeValue, m;
      while ((m = RX.exec(s))) { if (m.index) frag.append(s.slice(0, m.index)); const b = document.createElement('span'); b.className = 'nbcode'; b.textContent = m[0]; frag.append(b); s = s.slice(m.index + m[0].length); }
      if (s) frag.append(s); t.replaceWith(frag);
    }
  }
  function run() { if (busy) return; busy = true; try { wrap(document.getElementById('app') || document.body); } finally { busy = false; } }
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(run, 30); }).observe(document.documentElement, { childList: true, subtree: true });
})();
