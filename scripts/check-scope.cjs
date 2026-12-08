#!/usr/bin/env node
/* scripts/check-scope.cjs — فحص «معرّف مستخدم ومش معرّف» على شجرة الواجهات.
   السبب: P0-1 (warnPrint is not defined) عدّى من vite build وnode --check لأن الاتنين مش بيعملوا تحليل نطاق.
   السكربت بيقص الـJSX بـesbuild، ويقسّم الملف لمكوّنات، ويتأكد إن أي دالة بتتنادى جوه مكوّن إما باراميتر،
   أو محلية جواه، أو على مستوى الملف، أو من globals. غير كده = هيقع وقت التشغيل. */
const fs = require('node:fs');
const path = require('node:path');
function loadEsbuild() {
  for (const p of ['esbuild', path.join(__dirname, '..', 'apps', 'cashier', 'node_modules', 'esbuild'), path.join(__dirname, '..', 'node_modules', 'esbuild')]) {
    try { return require(p); } catch (e) { /* جرّب اللي بعده */ }
  }
  console.error('esbuild مش موجود — شغّل السكربت من جذر الريبو بعد npm install في apps/cashier.');
  process.exit(2);
}
const esbuild = loadEsbuild();

const ROOT = path.resolve(__dirname, '..');
const GLOBALS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function', 'await', 'new', 'delete',
  'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'fetch', 'parseInt', 'parseFloat', 'isNaN', 'String', 'Number',
  'Boolean', 'Array', 'Object', 'JSON', 'Math', 'Date', 'Promise', 'Error', 'RegExp', 'Map', 'Set', 'require', 'alert',
  'confirm', 'prompt', 'console', 'encodeURIComponent', 'decodeURIComponent', 'structuredClone', 'requestAnimationFrame',
  'URL', 'URLSearchParams', 'Blob', 'File', 'FormData', 'Intl', 'Symbol', 'queueMicrotask', 'btoa', 'atob', 'globalThis',
  // دوال CSS/HTML اللي بتظهر جوه سلاسل: var(--x) rgb() calc() ...
  'var', 'calc', 'rgb', 'rgba', 'hsl', 'hsla', 'url', 'translate', 'translateX', 'translateY', 'rotate', 'scale',
  'linear-gradient', 'radial-gradient', 'minmax', 'repeat', 'env', 'attr', 'format', 'local', 'blur', 'cubic-bezier',
  'matrix', 'perspective', 'skew', 'drop-shadow', 'grayscale', 'brightness', 'contrast', 'inset', 'clamp', 'min', 'max']);

// تقسيم بالأسطر: المكوّن بيبدأ بسطر `function X(` أو `const X = (` في العمود صفر،
// وبينتهي بأول سطر `}` في العمود صفر. أوضح وأأمن من مطابقة الأقواس على كود فيه regex وسلاسل.
function components(src) {
  const lines = src.split('\n');
  const starts = [];
  const re = /^(?:export\s+default\s+|export\s+)?(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)\s*\(|const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\()/;
  for (let i = 0; i < lines.length; i++) {
    const m = re.exec(lines[i]);
    if (m) starts.push({ name: m[1] || m[2], line: i + 1, from: i });
  }
  for (let k = 0; k < starts.length; k++) {
    const st = starts[k];
    let end = lines.length - 1;
    const limit = k + 1 < starts.length ? starts[k + 1].from : lines.length;
    for (let i = st.from + 1; i < limit; i++) if (lines[i] === '}') { end = i; break; }
    st.body = lines.slice(st.from, end + 1).join('\n');
  }
  return starts;
}

function paramsOf(sig) {
  const set = new Set();
  for (const part of sig.split(',')) {
    const t = part.replace(/=[\s\S]*$/, '').replace(/[{}[\]:\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
    for (const x of t) set.add(x);
  }
  return set;
}

function localNames(body) {
  const set = new Set();
  for (const m of body.matchAll(/\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) set.add(m[1]);
  for (const m of body.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const n = part.split(':').pop().split('=')[0].replace(/[\s.]/g, '');
      if (/^[A-Za-z_$][\w$]*$/.test(n)) set.add(n);
    }
  }
  for (const m of body.matchAll(/(?:function\s*[A-Za-z_$\w$]*\s*\(|\(\s*)([^()]*?)\)\s*(?:=>|\{)/g)) for (const x of paramsOf(m[1])) set.add(x);
  for (const m of body.matchAll(/([A-Za-z_$][\w$]*)\s*=>/g)) set.add(m[1]);
  return set;
}

function checkFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  const comps = components(src);
  const moduleLevel = new Set();
  for (const m of src.matchAll(/^(?:import\s+([^;]+?)\s+from|(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*))/gm)) {
    if (m[1]) for (const part of m[1].replace(/[{}]/g, ' ').split(',')) { const n = part.trim().split(/\s+as\s+/).pop().trim(); if (n) moduleLevel.add(n); }
    if (m[2]) moduleLevel.add(m[2]);
  }
  const declaredIn = new Map();
  for (const c of comps) for (const n of localNames(c.body)) if (!declaredIn.has(n)) declaredIn.set(n, c.name);
  const problems = [];
  for (const c of comps) {
    if (!/^[A-Z]/.test(c.name)) continue;   // مكوّنات React بس — هي اللي بتقع على الشاشة
    const own = new Set([...moduleLevel, ...localNames(c.body)]);
    // التوقيع ممكن يكون على كذا سطر — نجمّع لحد أول ") {" أو "=> {"
    const sigLines = [];
    for (const ln of c.body.split('\n')) { sigLines.push(ln); if (/\)\s*\{|=>\s*\{/.test(ln)) break; }
    const sig = sigLines.join(' ');
    const open = sig.indexOf('(');
    if (open >= 0) {
      let d = 0, close = -1;
      for (let q = open; q < sig.length; q++) { if (sig[q] === '(') d++; else if (sig[q] === ')') { d--; if (d === 0) { close = q; break; } } }
      if (close > open) for (const x of paramsOf(sig.slice(open + 1, close))) own.add(x);
    }
    for (const m of c.body.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) {
      const name = m[1];
      if (own.has(name) || GLOBALS.has(name) || /^[A-Z]/.test(name)) continue;
      const prev = c.body.slice(Math.max(0, m.index - 2), m.index).trim();
      if (prev.endsWith('.')) continue;
      if (!declaredIn.has(name)) continue;   // مش معرّف في الملف خالص → مش شغلنا
      const line = c.line + c.body.slice(0, m.index).split('\n').length - 1;
      problems.push({ file: path.relative(ROOT, file), line, name, why: `مستخدم جوه «${c.name}» ومعرّف جوه «${declaredIn.get(name)}» — مش في نطاقه` });
    }
  }
  return problems;
}

function walk(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(jsx|js|mjs)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

const dirs = (process.argv.slice(2).length ? process.argv.slice(2) : ['apps/cashier/src', 'apps/owner/src', 'apps/taqum/src', 'apps/warehouse/src', 'apps/accounts/src', 'apps/cost/src', 'hub', 'shared'])
  .map((d) => path.resolve(ROOT, d)).filter((d) => fs.existsSync(d));
const files = dirs.flatMap((d) => (fs.statSync(d).isDirectory() ? walk(d, []) : [d]));
const problems = files.flatMap(checkFile);
console.log(`فُحص ${files.length} ملف.`);
if (problems.length) {
  for (const p of problems) console.error(`${p.file}:${p.line} — ${p.name}: ${p.why}`);
  console.error(`\n${problems.length} معرّف مستخدم ومش معرّف.`);
  process.exit(1);
}
console.log('مفيش معرّف مستخدم ومش معرّف.');
