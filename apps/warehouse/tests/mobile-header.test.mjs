// v2.22: static checks for two mobile defects (empty branch select squeezed to ~40px; assistant button covering last field).
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
test('header select keeps a readable min width on mobile', () => { assert.match(html, /@media\(max-width:600px\)\{[^}]*header select\{[^}]*min-width:\s*9\d+px/); });
test('page has bottom padding on mobile so the assistant button covers nothing', () => { assert.match(html, /@media\(max-width:720px\)\{body\{padding-bottom:\s*(9\d|1\d\d)px/); });
test('branch select never stays without a selected option', () => { assert.ok((app.match(/selectedIndex<0\)s\.selectedIndex=0/g) || []).length >= 2); });
