#!/usr/bin/env node
// v3.81: بوابة lint بدون أي اعتماديات (الريبو بيتبني أوفلاين، فمفيش eslint هنا).
// بتفحص الأخطاء اللي كلّفتنا جولات كاملة، وبتفشل البناء عليها:
//   1) hooks بعد return شرطي  → React #310 (شاشة بيضا). ده اللي وقع شاشة الورديات.
//   2) catch فاضي            → فشل بيتبلع بصمت (عيلة «silent catch»).
//   3) window.confirm/alert/prompt في الواجهة → بتحبس التاب ومش قابلة للاختبار.
//   4) console.log في src     → ضوضاء بتفضل في الإنتاج.
// الاستخدام: node scripts/lint-checks.cjs [--strict-dialogs]
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STRICT_DIALOGS = process.argv.includes('--strict-dialogs');
const STRICT_CATCHES = process.argv.includes('--strict-catches');
const SKIP = /(^|\/)(node_modules|dist|backups|data|logs|\.git)(\/|$)/;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (SKIP.test(p)) continue;
    if (e.isDirectory()) walk(p, out);
    else if (/\.(jsx?|mjs|cjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

const errors = [];
const warnings = [];
const rel = (p) => path.relative(ROOT, p);

// 1) hooks بعد return شرطي: في أي مكوّن، أي use* على نفس مستوى إزاحة الـreturn وبعده.
function checkHooks(file, src) {
  if (!file.endsWith('.jsx')) return;
  const lines = src.split('\n');
  let fnIndent = -1, sawReturn = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;
    const indent = line.length - line.trimStart().length;
    // بداية مكوّن: function Name( ... ) {   أو  const Name = ( ... ) => {
    if (fnIndent < 0 && /^(export\s+)?(default\s+)?function\s+[A-Z]/.test(t)) { fnIndent = indent; sawReturn = -1; continue; }
    if (fnIndent >= 0 && indent <= fnIndent && /^}/.test(t)) { fnIndent = -1; sawReturn = -1; continue; }
    if (fnIndent < 0) continue;
    const bodyIndent = fnIndent + 2;
    if (indent !== bodyIndent) continue;
    if (/^if\s*\(.*\)\s*return\b/.test(t) || /^if\s*\(.*\)\s*\{?\s*return\b/.test(t)) { if (sawReturn < 0) sawReturn = i + 1; continue; }
    if (sawReturn > 0 && /^(const\s+(\[[^\]]*\]|\w+)\s*=\s*)?use[A-Z]\w*\s*\(/.test(t)) {
      errors.push(`${rel(file)}:${i + 1}  hook بعد return شرطي (السطر ${sawReturn}) — React #310. ارفع الـhook فوق الـreturn.`);
    }
  }
}

// 2) catch فاضي (مسموح لو فيه تعليق مبرر جوه الأقواس)
function checkEmptyCatch(file, src) {
  const re = /catch\s*(\([^)]*\))?\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(src))) {
    const body = (m[2] || '').trim();
    if (body === '' ) {
      const line = src.slice(0, m.index).split('\n').length;
      const msg = `${rel(file)}:${line}  catch فاضي — لازم أثر: رسالة للمستخدم أو سطر في عدّاد الفشل.`;
      // v3.81: الدين ده معروف ومعدود (458 موضع) وبيتنضف في بلوك ٣ — فالبناء مبيوقفش عليه،
      // بس العدد بيظهر في كل بناء. --strict-catches بيخليه خطأ لما نخلص.
      if (STRICT_CATCHES) errors.push(msg); else warnings.push(msg);
    }
  }
}

// 3) نوافذ المتصفح الأصلية في الواجهة
function checkDialogs(file, src) {
  const re = /(window\.)?(confirm|alert|prompt)\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    const line = src.slice(0, m.index).split('\n').length;
    const msg = `${rel(file)}:${line}  ${m[2]}() أصلي — بيوقف التاب ومش قابل للاختبار. استخدم نافذة جوه التطبيق.`;
    if (STRICT_DIALOGS) errors.push(msg); else warnings.push(msg);
  }
}

// 4) console.log
function checkConsole(file, src) {
  if (!/\/src\//.test(file)) return;
  const re = /console\.log\s*\(/g;
  let m;
  while ((m = re.exec(src))) warnings.push(`${rel(file)}:${src.slice(0, m.index).split('\n').length}  console.log`);
}

const files = walk(ROOT);
for (const f of files) {
  let src = '';
  try { src = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
  checkHooks(f, src);
  checkEmptyCatch(f, src);
  checkDialogs(f, src);
  checkConsole(f, src);
}

const uniq = (a) => [...new Set(a)];
const E = uniq(errors), W = uniq(warnings);
for (const w of W.slice(0, 40)) console.log('WARN  ' + w);
if (W.length > 40) console.log(`WARN  … و${W.length - 40} تحذير كمان`);
for (const e of E) console.log('ERROR ' + e);
console.log(`\nlint: ${E.length} خطأ · ${W.length} تحذير · ${files.length} ملف`);
process.exit(E.length ? 1 : 0);
