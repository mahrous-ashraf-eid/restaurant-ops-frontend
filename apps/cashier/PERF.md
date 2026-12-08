# PERF.md — performance log (review protocol v2.1, tier S)

Budgets (tier S; dual-script Arabic+Latin UI noted where it changes a suggestion):
- Initial JS < 200KB gz · CSS < 50KB gz · fonts total < 160KB (dual-script; protocol suggests 100KB) · any image < 200KB · API P95 < 200ms
- Guard: `npm run budget` (scripts/fh-budget-check.mjs) — all green as of 2026-11-27.

## Baseline (2026-11-27, local production build, localhost)
- API P50/P95: home/summary 0.85/1.36ms · orders 1.34/1.49ms · products 1.10/1.64ms · reports/z 0.77/1.72ms · tables 0.63/0.85ms (10 reqs each, sorted)
- Bundle: JS 144.9KB gz · CSS 11.1KB gz · fonts 228KB (before fix 3) · logo-night.png 408KB (before fix 4)

## Attempt log
| Change | Before | After | Kept/reverted | Why |
|---|---|---|---|---|
| compression middleware (br/gzip) | no Content-Encoding on any response | JS bundle + CSS served br, API JSON gzip | kept | check 8; measured via response headers |
| immutable cache for /assets + /fonts, no-cache for HTML/sw.js | everything max-age=0 | assets/fonts `public, max-age=31536000, immutable`; HTML/sw.js `no-cache` | kept | check 18; hashed filenames make it safe |
| fonts: drop Inter latin-ext (85KB, unused glyph ranges) | 228KB total | 144KB total | kept | check 3/17; all 4 Tajawal weights verified used in src (400x2, 500x4, 600x8, 700x102, 800x118) |
| logo-night.png: 741x814 RGB -> 400px palette-256 | 408KB | 82KB | kept | budget guard catch; visually verified in dark mode, no banding |

Non-issues measured, no change made: customer-card "N+1" (bounded at ~11 queries for one detail view); route-level code splitting (single 144.9KB gz bundle already under budget; stop condition: budgets green).
