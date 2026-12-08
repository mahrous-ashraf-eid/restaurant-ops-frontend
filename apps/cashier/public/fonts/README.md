Fonts: Tajawal (arabic + latin, weights 400/500/700/800) and Inter (latin + latin-ext, variable 400-700).
Source: Google Fonts, both under the SIL Open Font License 1.1. Self-hosted so the app works offline and makes no third-party requests.

Budget note (speed check 3/17): total 143KB exceeds the protocol 100KB suggestion with a stated reason - the UI is dual-script (Arabic Tajawal + Latin Inter, English mode included). Inter latin-ext (85KB, Eastern-European/Vietnamese glyphs) removed as unused; all four Tajawal weights (400/500/700/800) are used in the UI (font-weight usage counted in src/: 400x2, 500x4, 600x8, 700x102, 800x118).
