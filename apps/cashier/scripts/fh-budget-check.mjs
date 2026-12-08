// fh-budget-check.mjs — performance budget guard (protocol check 3 + rule "guard every win").
// Run after `npm run build`. Exits 1 if any budget is exceeded.
// Budgets (tier S, dual-script Arabic+Latin UI): see PERF.md.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const dist = path.resolve('dist');
const failures = [];
const check = (name, actual, max, unit = 'KB') => {
  const a = actual / 1024, m = max / 1024;
  const ok = actual <= max;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${a.toFixed(1)}${unit} (budget ${m.toFixed(0)}${unit})`);
  if (!ok) failures.push(name);
};
const gz = (f) => zlib.gzipSync(fs.readFileSync(f)).length;
const sum = (files) => files.reduce((s, f) => s + fs.statSync(f).size, 0);
const walk = (dir, re) => fs.readdirSync(dir, { recursive: true }).map(String).filter(f => re.test(f)).map(f => path.join(dir, f));

const js = walk(path.join(dist, 'assets'), /\.js$/);
const css = walk(path.join(dist, 'assets'), /\.css$/);
check('initial JS (gzipped)', js.reduce((s, f) => s + gz(f), 0), 200 * 1024);
check('CSS (gzipped)', css.reduce((s, f) => s + gz(f), 0), 50 * 1024);
const fonts = walk(path.join(dist, 'fonts'), /\.woff2$/);
check('fonts total (dual-script budget)', sum(fonts), 160 * 1024);
const images = walk(dist, /\.(png|jpg|jpeg|webp|avif|gif|svg|ico)$/i);
let biggest = [0, ''];
for (const f of images) { const s = fs.statSync(f).size; if (s > biggest[0]) biggest = [s, f]; }
check('biggest image (' + path.basename(biggest[1]) + ')', biggest[0], 200 * 1024);

console.log(failures.length ? `\n${failures.length} budget(s) exceeded` : '\nall budgets green');
process.exit(failures.length ? 1 : 0);
