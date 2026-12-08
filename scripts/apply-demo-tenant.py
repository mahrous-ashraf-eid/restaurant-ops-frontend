#!/usr/bin/env python3
"""Apply the demo tenant to this suite.

Replaces the tenant name that shipped in the source tree with a neutral demo tenant,
regenerates the demo menu, the demo catalogue the owner app seeds from, and the logo
artwork, and prints how many occurrences of the old name are left (must be 0).

Safe to run more than once: every step is a no-op on a tree that already has the demo
tenant applied, and the generated files are deterministic.

    python3 scripts/apply-demo-tenant.py            # apply
    python3 scripts/apply-demo-tenant.py --check    # report only, change nothing

Requirements: Python 3.9+ and Pillow (`pip install pillow`) for the artwork step.
Everything else is the standard library.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ---------------------------------------------------------------- tenant config
CONFIG_PATH = os.path.join(ROOT, 'scripts', '.tenant-source.json')

NEW_AR = 'نور البحر'
NEW_EN = 'Nour El Bahr'
OLD_AR = []
OLD_EN = []
CITY_PRE = []
CITY_MAP = []
TEXT_EXTRA = []
SUITE_DIR = None
MENU_FILE = None
DISPLAY_OLD = []
IDENT_TOKENS = []
REAL_DISHES = []
IDENT_RULES = []


def load_config(path):
    """The names this tree was built from live in a local config file, not in this file,
    so the published tree never carries them."""
    global NEW_AR, NEW_EN, OLD_AR, OLD_EN, CITY_PRE, CITY_MAP, TEXT_EXTRA
    global SUITE_DIR, MENU_FILE, DISPLAY_OLD
    EXTRA_SKIP.add(os.path.abspath(path))
    with open(path, encoding='utf-8') as fh:
        cfg = json.load(fh)
    OLD_AR = list(cfg.get('old_ar', []))
    OLD_EN = list(cfg.get('old_en', []))
    NEW_AR = cfg.get('new_ar', NEW_AR)
    NEW_EN = cfg.get('new_en', NEW_EN)
    CITY_PRE = [tuple(x) for x in cfg.get('city_prefix', [])]
    CITY_MAP = [tuple(x) for x in cfg.get('city_map', [])]
    TEXT_EXTRA = [tuple(x) for x in cfg.get('text_extra', [])]
    DISPLAY_OLD = list(cfg.get('display_old', OLD_AR + OLD_EN))
    global IDENT_TOKENS, IDENT_RULES
    IDENT_TOKENS = list(cfg.get('identifier_tokens', []))
    global REAL_DISHES
    REAL_DISHES = list(cfg.get('real_dishes', []))
    IDENT_RULES = [(re.compile(a), b) for a, b in cfg.get('identifier_rules', [])]
    if cfg.get('suite_dir'):
        SUITE_DIR = re.compile(re.escape(cfg['suite_dir']))
    names = [n for n in OLD_EN if n.strip()] or ['\x00never\x00']
    MENU_FILE = re.compile('(?:%s)[- ]?menu\.json' % '|'.join(re.escape(n) for n in names))


# the name of the published repo; also replaces the source folder name
REPO_NAME = 'restaurant-ops-frontend'

SKIP_DIRS = {'.git', 'node_modules', 'dist', 'build', 'logs', 'backups'}
SKIP_EXT = {'.png', '.jpg', '.jpeg', '.webp', '.ico', '.pdf', '.woff2', '.ttf', '.db', '.zip'}

GREEN = (14, 75, 65)
WHITE = (255, 255, 255)
GOLD = (217, 164, 65)

# ---------------------------------------------------------------- demo menu data
CATEGORIES = ['المشويات', 'المقليات', 'الصواني', 'الشوربة', 'الأرز', 'المقبلات', 'أسماك اليوم', 'المشروبات']
ITEMS = [
    ('سمك بلطي مشوي', 180, 'المشويات', False), ('سمك بوري مشوي', 210, 'المشويات', False),
    ('سمك دنيس مشوي', 320, 'المشويات', False), ('جمبري مشوي', 380, 'المشويات', False),
    ('كاليماري مشوي', 240, 'المشويات', False), ('سيجادة سمك مشوية', 290, 'المشويات', False),
    ('سمك بلطي مقلي', 170, 'المقليات', False), ('سمك بوري مقلي', 200, 'المقليات', False),
    ('جمبري مقلي', 360, 'المقليات', False), ('كاليماري مقلي', 230, 'المقليات', False),
    ('بطاطس مقلية', 60, 'المقليات', False), ('طعمية بحري', 55, 'المقليات', False),
    ('صينية سمك مشكل', 850, 'الصواني', True), ('صينية جمبري مشوي', 1100, 'الصواني', True),
    ('صينية سي فود', 1250, 'الصواني', True), ('صينية عائلية', 950, 'الصواني', True),
    ('صينية كاليماري', 780, 'الصواني', True), ('شوربة سي فود', 95, 'الشوربة', False),
    ('شوربة جمبري', 85, 'الشوربة', False), ('شوربة سمك', 75, 'الشوربة', False),
    ('أرز صيادية', 70, 'الأرز', False), ('أرز بالجمبري', 110, 'الأرز', False),
    ('أرز سادة', 40, 'الأرز', False), ('سلطة خضراء', 45, 'المقبلات', False),
    ('طحينة', 35, 'المقبلات', False), ('بابا غنوج', 40, 'المقبلات', False),
    ('مخلل مشكل', 25, 'المقبلات', False), ('سمك اليوم', 0, 'أسماك اليوم', False),
    ('جمبري جامبو اليوم', 0, 'أسماك اليوم', False), ('استاكوزا اليوم', 0, 'أسماك اليوم', False),
    ('مياه معدنية', 15, 'المشروبات', False), ('مياه غازية', 25, 'المشروبات', False),
    ('عصير ليمون', 35, 'المشروبات', False), ('شاي', 20, 'المشروبات', False),
    ('قهوة تركي', 30, 'المشروبات', False), ('عصير مانجو', 45, 'المشروبات', False),
    ('رنجة مشوية', 260, 'المشويات', False), ('فيليه سمك مشوي', 240, 'المشويات', False),
    ('سردين مقلي', 150, 'المقليات', False), ('مكرونة سي فود', 160, 'المقبلات', False),
]
BRANCHES = [
    ('b1', 'فرع ١', 'Branch 1', 'EGP', True),
    ('b2', 'فرع ٢', 'Branch 2', 'EGP', True),
    ('b3', 'فرع ٣', 'Branch 3', 'EGP', True),
    ('b4', 'فرع ٤', 'Branch 4', 'EGP', True),
    ('b5', 'فرع ٥', 'Branch 5', 'KWD', False),
    ('b6', 'فرع ٦', 'Branch 6', 'KWD', False),
]


def rel(p):
    return os.path.relpath(p, ROOT)


EXTRA_SKIP = set()


def walk_text_files():
    me = os.path.abspath(__file__)
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            path = os.path.join(dirpath, name)
            if os.path.abspath(path) == me or os.path.abspath(path) in EXTRA_SKIP:
                continue  # never rewrite this script's own literals or its source config
            if os.path.splitext(name)[1].lower() in SKIP_EXT:
                continue
            yield path


# ---------------------------------------------------------------- 0. identifiers
def step_identifiers(apply):
    """The old brand also lives in internal identifiers (cookie names, database file
    names, link protocol names). They are renamed to a neutral prefix."""
    changed = hits = 0
    for path in walk_text_files():
        try:
            text = open(path, encoding='utf-8').read()
        except (UnicodeDecodeError, OSError):
            continue
        original = text
        for rx, repl in IDENT_RULES:
            text, n = rx.subn(repl, text)
            hits += n
        if text != original:
            changed += 1
            if apply:
                open(path, 'w', encoding='utf-8').write(text)
    print('  identifiers: %d files %s, %d identifiers renamed to demo-*'
          % (changed, 'changed' if apply else 'would change', hits))
    return changed, hits


# ---------------------------------------------------------------- 1. text
def step_text(apply):
    changed, hits, kept = 0, 0, 0
    for path in walk_text_files():
        try:
            text = open(path, encoding='utf-8').read()
        except (UnicodeDecodeError, OSError):
            continue
        original = text

        # the menu file is renamed to demo-menu.json; keep every reference to it in step
        if MENU_FILE is not None:
            text, n = MENU_FILE.subn('demo-menu.json', text)
            hits += n

        # the source folder name is a package name and a path; make it the repo name
        if SUITE_DIR is not None:
            text, n = SUITE_DIR.subn(REPO_NAME, text)
            hits += n

        for old, new in TEXT_EXTRA:
            if old in text:
                hits += text.count(old)
                text = text.replace(old, new)

        for old in CITY_PRE:
            if old[0] in text:
                hits += text.count(old[0])
                text = text.replace(*old)
        for old, new in CITY_MAP:
            if old in text:
                hits += text.count(old)
                text = text.replace(old, new)
        for old in OLD_AR:
            if old in text:
                hits += text.count(old)
                text = text.replace(old, NEW_AR)
        for old in OLD_EN:
            if old in text:
                hits += text.count(old)
                text = text.replace(old, NEW_EN)

        if text != original:
            changed += 1
            if apply:
                open(path, 'w', encoding='utf-8').write(text)
    return changed, hits, kept


IDENT = re.compile('|'.join(re.escape(t) for t in IDENT_TOKENS) or '\x00never\x00', re.I)
CLIENT_PATH = re.compile(r'^(hub|kit)/|/public/|^apps/cashier/src/|^apps/cost/frontend/|/mobile/www/')


def count_old():
    """Occurrences of the old tenant name as a display string (must be 0)."""
    left = 0
    files = 0
    for path in walk_text_files():
        try:
            text = open(path, encoding='utf-8').read()
        except (UnicodeDecodeError, OSError):
            continue
        n = sum(text.count(o) for o in DISPLAY_OLD)
        if n:
            files += 1
            left += n
    return files, left


def count_identifiers():
    """Contract identifiers kept on purpose, and any that reach a browser bundle."""
    total = 0
    files = 0
    client = []
    for path in walk_text_files():
        try:
            text = open(path, encoding='utf-8').read()
        except (UnicodeDecodeError, OSError):
            continue
        n = len(IDENT.findall(text))
        if not n:
            continue
        files += 1
        total += n
        parts = os.path.relpath(path, ROOT).replace(os.sep, '/')
        if CLIENT_PATH.search(parts):
            client.append(rel(path))
    return files, total, client


# ---------------------------------------------------------------- 1b. scripts
GATE_SCRIPT = os.path.join('scripts', 'gate-review.cjs')
PW_FALLBACK = re.compile(r"(process\.env\.(?:HUB_PW|HUB_USER)\s*\|\|\s*)'[^']*'")
PW_GUARD = "if (!HUB_PW) { console.error('HUB_PW is required: set HUB_PW before running the gate'); process.exit(3); }"


def step_scripts(apply):
    """Remove credential fallbacks: a script that runs against a live install must be told
    the password, never default to one that ships in the tree."""
    path = os.path.join(ROOT, GATE_SCRIPT)
    if not os.path.exists(path):
        print('  scripts: %s not found, skipped' % GATE_SCRIPT)
        return True
    text = open(path, encoding='utf-8').read()
    original = text
    removed = 0

    def drop(m):
        nonlocal removed
        removed += 1
        return m.group(1) + "''"

    text = PW_FALLBACK.sub(drop, text)

    if PW_GUARD not in text:
        lines = text.split('\n')
        for i, line in enumerate(lines):
            if 'HUB_PW =' in line:
                lines.insert(i + 1, PW_GUARD)
                text = '\n'.join(lines)
                break

    text = text.replace("argOf('root', '/tmp/fhH/" + NEW_EN + "-suite')", "argOf('root', '/tmp/fh-suite')")

    if text != original:
        if apply:
            open(path, 'w', encoding='utf-8').write(text)
        print('  scripts: %s %s (%d credential fallback%s removed)'
              % (GATE_SCRIPT, 'updated' if apply else 'would be updated',
                 removed, '' if removed == 1 else 's'))

    # the owner app seeds its demo catalogue from apps/owner/data/base.db, but its own
    # .gitignore hides every *.db, so the file never reaches the repo
    owner_ignore = os.path.join(ROOT, 'apps', 'owner', '.gitignore')
    if os.path.exists(owner_ignore):
        text = open(owner_ignore, encoding='utf-8').read()
        cleaned = re.sub(r'^!data/base\.db\s*\n?', '', text, flags=re.M)
        if '!data/base.seed.sql' not in cleaned:
            cleaned = cleaned + ('' if cleaned.endswith('\n') else '\n') \
                + '# the demo catalogue ships as text; the database is built from it on first run\n' \
                + '!data/\n!data/base.seed.sql\n'
        if cleaned != text:
            if apply:
                open(owner_ignore, 'w', encoding='utf-8').write(cleaned)
            print('  scripts: apps/owner/.gitignore keeps data/base.seed.sql')

    # the category tiles are generated neutral artwork now, so they ship with the repo
    cashier_ignore = os.path.join(ROOT, 'apps', 'cashier', '.gitignore')
    if os.path.exists(cashier_ignore):
        text = open(cashier_ignore, encoding='utf-8').read()
        if re.search(r'^public/img/\s*$', text, re.M):
            if apply:
                open(cashier_ignore, 'w', encoding='utf-8').write(
                    re.sub(r'^public/img/\s*\n', '', text, flags=re.M))
            print('  scripts: apps/cashier/.gitignore ships public/img')
    return True


# ---------------------------------------------------------------- 1c. test fixtures
FIXTURE_PATH = os.path.join('tests', 'fixtures', 'demo-logins.json')
FIXTURES = {
    'note': ('Invented test logins. Every value here is a throwaway fixture used by the test '
             'scripts in this repository, and none of them works on a real install: the apps '
             'create their own accounts and passwords at first run and write them to '
             'data/credentials.txt, which is not committed.'),
    'fixtures': [
        {'value': 'demo-owner-123', 'what': 'owner password the test sets on its own database',
         'where': 'apps/accounts/tests/branch-sync-test.js'},
        {'value': 'DemoAmin12345', 'what': 'storekeeper password the test sets',
         'where': 'apps/accounts/tests/e2e-chain-test.js'},
        {'value': 'demo1234', 'what': 'cost app password the test sets',
         'where': 'apps/accounts/tests/branch-sync-test.js'},
        {'value': 'acc-test-pass-1', 'what': 'ACC_OWNER_PASSWORD for the spawned ledger server',
         'where': 'apps/accounts/tests/*.test.js'},
        {'value': 'Long-pass-12345', 'what': 'password the ledger test creates for its users',
         'where': 'apps/accounts/tests/route-matrix.mjs'},
        {'value': 'Iso-pass-12345', 'what': 'password the branch-isolation test creates',
         'where': 'apps/accounts/tests/branch-isolation.mjs'},
        {'value': 'Fm-pass-12345', 'what': 'password the ledger test gives its finance user',
         'where': 'apps/accounts/tests/security-settings.test.js'},
    ],
}


def step_fixtures(apply):
    path = os.path.join(ROOT, FIXTURE_PATH)
    body = json.dumps(FIXTURES, ensure_ascii=False, indent=2) + '\n'
    current = open(path, encoding='utf-8').read() if os.path.exists(path) else None
    if current == body:
        return True
    if apply:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, 'w', encoding='utf-8').write(body)
    print('  fixtures: %s %s' % (FIXTURE_PATH, 'written' if apply else 'would be written'))
    return True


# ---------------------------------------------------------------- 1e. package names
NODE_ENGINE = '>=22.13'


def step_pkg_names(apply):
    """npm package names and the engines field: a package name is not a protocol identifier."""
    changed = 0
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            if name not in ('package.json', 'package-lock.json'):
                continue
            path = os.path.join(dirpath, name)
            text = open(path, encoding='utf-8').read()
            original = text
            if name == 'package.json':
                try:
                    data = json.loads(text)
                except ValueError:
                    continue
                if dirpath == ROOT:
                    want = REPO_NAME
                else:
                    want = 'restaurant-ops-' + os.path.basename(dirpath)
                dirty = False
                if data.get('name') != want:
                    data['name'] = want
                    dirty = True
                eng = data.get('engines') or {}
                if eng.get('node') != NODE_ENGINE:
                    eng['node'] = NODE_ENGINE
                    data['engines'] = eng
                    dirty = True
                if dirty:
                    text = json.dumps(data, ensure_ascii=False, indent=2) + '\n'
            if text != original:
                changed += 1
                if apply:
                    open(path, 'w', encoding='utf-8').write(text)
    print('  package names: %d files %s (engines.node %s)'
          % (changed, 'changed' if apply else 'would change', NODE_ENGINE))
    return True


# ---------------------------------------------------------------- 2. menu
def build_menu(brand):
    menu = {
        'note': 'DEMO menu data. Invented dishes and prices for a demo tenant; not a real menu.',
        'brand': brand,
        'branches': {},
    }
    for b_index, (code, name_ar, name_en, currency, visible) in enumerate(BRANCHES):
        products, offers = [], []
        if visible:
            for i, (nm, price, cat, tray) in enumerate(ITEMS, start=1):
                products.append({
                    'sku': str((b_index + 1) * 100 + i),
                    'name': nm,
                    'price': float(price),
                    'category': cat,
                    'is_tray': tray,
                    'daily_price': cat == 'أسماك اليوم',
                    'offer_only': False,
                    'description': '',
                })
            for i in range(1, 4):
                offers.append({'sku': (b_index + 1) * 100 + i,
                               'price': float(max(0, ITEMS[i - 1][1] - 20)),
                               'days': '6,0,1,2,3', 'h_from': 12, 'h_to': 24,
                               'channels': 'delivery,pickup'})
        menu['branches'][code] = {'name': name_ar, 'currency': currency,
                                  'visible': visible, 'products': products, 'offers': offers}
    return menu


def step_menu(apply):
    docs = os.path.join(ROOT, 'apps', 'cashier', 'docs')
    new_path = os.path.join(docs, 'demo-menu.json')
    olds = []
    if os.path.isdir(docs):
        olds = [os.path.join(docs, n) for n in sorted(os.listdir(docs))
                if n.endswith('-menu.json') and n != 'demo-menu.json']
    if olds and not os.path.isfile(new_path):
        if apply:
            os.rename(olds[0], new_path)
        print('  menu file renamed: %s -> demo-menu.json' % os.path.basename(olds[0]))
    if not os.path.isfile(new_path):
        print('  WARNING: %s not found, menu not generated' % rel(new_path))
        return False
    brand = {'gold': '#E8B429', 'background': '#080607', 'card': '#15120D', 'border': '#2A2418'}
    try:
        brand = json.load(open(new_path, encoding='utf-8')).get('brand', brand)
    except Exception:
        pass
    menu = build_menu(brand)
    if apply:
        with open(new_path, 'w', encoding='utf-8') as fh:
            json.dump(menu, fh, ensure_ascii=False, indent=1)
    visible = sum(1 for b in menu['branches'].values() if b['visible'])
    print('  menu: %d branches, %d items per visible branch (%d visible)'
          % (len(menu['branches']), len(ITEMS), visible))
    return True


# ---------------------------------------------------------------- 3. owner catalogue
def step_owner_db(apply):
    path = os.path.join(ROOT, 'apps', 'owner', 'data', 'base.db')
    if not os.path.isfile(path):
        print('  WARNING: %s missing, owner app will not seed' % rel(path))
        return False
    if not apply:
        print('  owner catalogue: would rewrite %s' % rel(path))
        return True
    db = sqlite3.connect(path)
    cur = db.cursor()
    cols = {t: [r[1] for r in cur.execute('PRAGMA table_info(%s)' % t)] for t in
            ('branches', 'categories', 'products', 'offers', 'settings')}
    # branches
    ids = [r[0] for r in cur.execute('SELECT id FROM branches ORDER BY id')]
    for i, bid in enumerate(ids):
        name_ar = BRANCHES[i][1] if i < len(BRANCHES) else 'فرع %d' % (i + 1)
        name_en = BRANCHES[i][2] if i < len(BRANCHES) else 'Branch %d' % (i + 1)
        sets, vals = [], []
        slug = BRANCHES[i][0] if i < len(BRANCHES) else 'b%d' % (i + 1)
        for col, val in (('slug', slug), ('name_ar', name_ar), ('name_en', name_en),
                         ('name', name_ar)):
            if col in cols['branches']:
                sets.append('%s=?' % col)
                vals.append(val)
        if sets:
            cur.execute('UPDATE branches SET %s WHERE id=?' % ', '.join(sets), vals + [bid])
    # categories
    cat_ids = [r[0] for r in cur.execute('SELECT id FROM categories ORDER BY id')]
    for i, cid in enumerate(cat_ids):
        name = CATEGORIES[i % len(CATEGORIES)]
        sets, vals = [], []
        for col in ('name_ar', 'name_en', 'name'):
            if col in cols['categories']:
                sets.append('%s=?' % col)
                vals.append(name)
        if sets:
            cur.execute('UPDATE categories SET %s WHERE id=?' % ', '.join(sets), vals + [cid])
    # products: a synthetic catalogue. Name, description, price, cost and image are all
    # overwritten, so no dish text from the source tree survives in the binary.
    prod_ids = [r[0] for r in cur.execute('SELECT id FROM products ORDER BY id')]
    for i, pid in enumerate(prod_ids):
        name, _src_price, cat, tray = ITEMS[i % len(ITEMS)]
        price = float(120 + (i % 12) * 20)
        sets, vals = [], []
        for col in ('name_ar', 'name_en', 'name'):
            if col in cols['products']:
                sets.append('%s=?' % col)
                vals.append(name)
        for col in ('descr', 'description'):
            if col in cols['products']:
                sets.append('%s=?' % col)
                vals.append('طبق تجريبي لبيانات العرض')
        for col in ('price', 'base_price'):
            if col in cols['products']:
                sets.append('%s=?' % col)
                vals.append(price)
        if 'cost' in cols['products']:
            sets.append('cost=?')
            vals.append(round(price * 0.6, 2))
        if 'img' in cols['products']:
            sets.append('img=?')
            vals.append('/img/cat/tray.jpg')
        if sets:
            cur.execute('UPDATE products SET %s WHERE id=?' % ', '.join(sets), vals + [pid])
    # offers, coupons and promos carry old dish or branch names: empty them
    for table in ('offers', 'promos', 'coupons'):
        try:
            cur.execute('DELETE FROM %s' % table)
        except sqlite3.Error:
            pass
    # settings: the store name, and any other value that still names the source tenant
    if 'settings' in cols:
        kcol = 'k' if 'k' in cols['settings'] else 'key'
        vcol = 'v' if 'v' in cols['settings'] else 'value'
        for key in ('store_name', 'store_name_ar', 'store_name_en', 'brand_name',
                    'company_name', 'brand'):
            cur.execute('UPDATE settings SET %s=? WHERE %s=?' % (vcol, kcol), (NEW_AR, key))
        for old in DISPLAY_OLD:
            cur.execute('UPDATE settings SET %s=? WHERE %s LIKE ?' % (vcol, kcol),
                        (NEW_AR, '%' + old + '%'))

    # nothing outside the demo catalogue survives: no orders, users, messages or audit rows
    keep = {'branches', 'categories', 'products', 'settings', 'zones'}
    tables = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'")]
    purged = []
    for t in tables:
        if t in keep or t.startswith('sqlite_'):
            continue
        n = cur.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0]
        if n:
            cur.execute('DELETE FROM "%s"' % t)
            purged.append('%s(%d)' % (t, n))
    db.commit()
    cur.execute('VACUUM')

    # proof: every table with its row count, then a scan of every text cell
    counts = []
    leftovers = 0
    for t in sorted(tables):
        n = cur.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0]
        counts.append((t, n))
        cols_t = cols.get(t) or [r[1] for r in cur.execute('PRAGMA table_info("%s")' % t)]
        for row in cur.execute('SELECT * FROM "%s"' % t):
            for v in row:
                if isinstance(v, str):
                    leftovers += sum(v.count(o) for o in DISPLAY_OLD)

    # the same content as text, so a reviewer can read what ships instead of a binary
    dump_path = os.path.join(ROOT, 'apps', 'owner', 'data', 'base.seed.sql')
    with open(dump_path, 'w', encoding='utf-8') as fh:
        fh.write('-- demo catalogue for the owner app, generated by scripts/apply-demo-tenant.py\n')
        for line in db.iterdump():
            fh.write(line + '\n')
    db.close()

    # seed.js builds owner.db from base.db; make it build base.db itself from the text
    # seed first, so the binary never has to be committed
    seed_js = os.path.join(ROOT, 'apps', 'owner', 'seed.js')
    if os.path.exists(seed_js):
        src = open(seed_js, encoding='utf-8').read()
        if 'base.seed.sql' not in src:
            marker = "if (!fs.existsSync(SRC)) {"
            build = '''// الشجرة النظيفة مفيهاش base.db: بنبنيه من النسخة النصية base.seed.sql أول تشغيل
if (!fs.existsSync(SRC)) {
  const seedSql = path.join(__dirname, 'data', 'base.seed.sql');
  if (fs.existsSync(seedSql)) {
    const fresh = new DatabaseSync(SRC);
    fresh.exec(fs.readFileSync(seedSql, 'utf8'));
    fresh.close();
    console.log('built data/base.db from base.seed.sql');
  }
}

'''
            if marker in src:
                src = src.replace(marker, build + marker, 1)
                open(seed_js, 'w', encoding='utf-8').write(src)
                print('  scripts: apps/owner/seed.js builds base.db from base.seed.sql')

    os.remove(path)
    print('  owner catalogue: %s removed from the tree (built at first run from the text seed)'
          % rel(path))

    print('  owner catalogue: %d branches, %d categories, %d products rewritten in %s'
          % (len(ids), len(cat_ids), len(prod_ids), rel(dump_path)))
    if purged:
        print('  owner catalogue: emptied non-catalogue tables: %s' % ', '.join(purged))
    print('  owner catalogue: tables and rows now: %s'
          % ', '.join('%s=%d' % (t, n) for t, n in counts))
    print('  owner catalogue: old tenant name inside the file: %d cells' % leftovers)
    print('  owner catalogue: text copy written to %s' % rel(dump_path))
    return True


# ---------------------------------------------------------------- 4. artwork
def draw_mark(size, bg, fg, rounded=True):
    from PIL import Image, ImageDraw
    s = size
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if bg:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=bg)
    for i, yfrac in enumerate((0.38, 0.52, 0.66)):
        pts = []
        for x in range(int(s * 0.16), int(s * 0.84)):
            t = (x - s * 0.16) / (s * 0.68)
            y = s * yfrac + math.sin(t * math.pi * 2 + i * 0.6) * s * 0.055
            pts.append((x, y))
        d.line(pts, fill=fg, width=max(2, int(s * 0.035)), joint='curve')
    return img


def artwork_targets():
    out = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in ('node_modules', '.git')]
        for name in filenames:
            low = name.lower()
            if low.endswith(('.png', '.jpg', '.jpeg', '.ico', '.webp')) and (
                    'logo' in low or low in ('icon.png', 'icon.ico', 'favicon.ico')):
                out.append(os.path.join(dirpath, name))
    return sorted(out)


def step_artwork(apply):
    try:
        from PIL import Image
    except ImportError:
        print('  WARNING: Pillow not installed, artwork NOT replaced (pip install pillow)')
        return False
    targets = artwork_targets()
    for p in targets:
        if not apply:
            continue
        im = Image.open(p)
        size, mode = im.size, im.mode
        low = os.path.basename(p).lower()
        if low.endswith('.ico'):
            img, fmt = draw_mark(min(size), GREEN, WHITE), 'ICO'
        elif 'white' in low or 'night' in low or 'dark' in low:
            img, fmt = draw_mark(min(size), None, WHITE), 'PNG'
        elif 'gold' in low:
            img, fmt = draw_mark(min(size), None, GOLD), 'PNG'
        elif 'thermal' in low:
            img, fmt = draw_mark(min(size), WHITE, (0, 0, 0)), 'PNG'
        else:
            img, fmt = draw_mark(min(size), GREEN, WHITE), 'PNG'
        if size[0] != size[1]:
            canvas = Image.new('RGBA', size, (0, 0, 0, 0))
            side = min(size)
            canvas.alpha_composite(img.resize((side, side), Image.LANCZOS),
                                   ((size[0] - side) // 2, (size[1] - side) // 2))
            img = canvas
        if low.endswith('.jpg') or low.endswith('.jpeg'):
            img.convert('RGB').save(p, format='JPEG', quality=92)
        elif fmt == 'ICO':
            img.save(p, format='ICO', sizes=[(size[0], size[1])])
        elif mode == 'P':
            img.convert('RGB').convert('P', palette=Image.ADAPTIVE).save(p, format='PNG')
        elif mode == '1':
            img.convert('L').point(lambda v: 0 if v < 128 else 255, '1').save(p, format='PNG')
        else:
            img.save(p, format='PNG')
    print('  artwork: %d files %s' % (len(targets), 'replaced' if apply else 'would be replaced'))
    return True

# ---------------------------------------------------------------- 4b. category tiles
CAT_DIR = os.path.join('apps', 'cashier', 'public', 'img', 'cat')


def step_cat_images(apply):
    """The POS shows a photo per category; the originals are the tenant's own food photos,
    so they are replaced with flat tiles at the same pixel size."""
    from PIL import Image, ImageDraw
    d = os.path.join(ROOT, CAT_DIR)
    if not os.path.isdir(d):
        print('  category tiles: %s not found, skipped' % CAT_DIR)
        return True
    n = 0
    for name in sorted(os.listdir(d)):
        if not name.lower().endswith(('.jpg', '.jpeg')):
            continue
        p = os.path.join(d, name)
        size = Image.open(p).size
        img = Image.new('RGB', size, GREEN)
        ImageDraw.Draw(img).ellipse(
            [size[0] * 0.3, size[1] * 0.3, size[0] * 0.7, size[1] * 0.7], fill=GOLD)
        if apply:
            img.save(p, format='JPEG', quality=92)
        n += 1
    print('  category tiles: %d files %s' % (n, 'replaced' if apply else 'would be replaced'))
    return True


# ---------------------------------------------------------------- 4c. recipes
RECIPES = os.path.join('data', 'menu-recipes.json')
INGREDIENTS = ['سمك', 'جمبري', 'أرز', 'زيت', 'ليمون', 'بطاطس', 'دقيق', 'بهارات', 'بصل', 'طماطم']


def step_recipes(apply):
    """The cost app imports data/menu-recipes.json on first run. The file that shipped with
    the source tree was derived from the real menu, so it is regenerated from the demo
    catalogue: same schema, demo dish names and synthetic ingredients."""
    dishes = []
    for i, item in enumerate(ITEMS):
        name = item[0]
        price = float(120 + (i % 12) * 20)
        ing = {}
        for k in range(3 + (i % 3)):
            ing[INGREDIENTS[(i + k * 3) % len(INGREDIENTS)]] = round(0.1 + 0.05 * ((i + k) % 9), 2)
        dishes.append({'name': name, 'price': price, 'ingredients': ing})
    body = {'source': 'demo catalogue (generated, not the source menu)',
            'generated_at': 'scripts/apply-demo-tenant.py',
            'dishes': dishes}
    text = json.dumps(body, ensure_ascii=False, indent=1) + '\n'
    path = os.path.join(ROOT, RECIPES)
    current = open(path, encoding='utf-8').read() if os.path.exists(path) else None
    if current != text:
        if apply:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, 'w', encoding='utf-8').write(text)
        print('  recipes: %s %s (%d demo dishes)' % (RECIPES, 'written' if apply else 'would be written', len(dishes)))
    return True


# ---------------------------------------------------------------- 4d. UI strings
DISH_KEY = re.compile(r'^\s*\'(صينية|طاجن|شوربة|سمكة|سمك|جمبري|كاليماري|بلطي|بوري|دنيس|قاروص|'
                      r'أرز|رز|بطارخ|فسفور|سي فود|فيليه|مشوي|مقلي|فرن|صواني|كفتة|طعمية|بطاطس)')
DEMO_EN = {
    'سمك بلطي مشوي': 'Grilled fish', 'سمك بوري مشوي': 'Grilled mullet', 'سمك دنيس مشوي': 'Grilled sea bream',
    'جمبري مشوي': 'Grilled shrimp', 'كاليماري مشوي': 'Grilled calamari', 'سيجادة سمك مشوية': 'Grilled fish roll',
    'سمك بلطي مقلي': 'Fried fish', 'سمك بوري مقلي': 'Fried mullet', 'جمبري مقلي': 'Fried shrimp',
    'كاليماري مقلي': 'Fried calamari', 'بطاطس مقلية': 'Fried potatoes', 'طعمية بحري': 'Seafood fritters',
    'صينية سمك مشكل': 'Mixed fish tray', 'صينية جمبري مشوي': 'Grilled shrimp tray', 'صينية سي فود': 'Seafood tray',
    'صينية عائلية': 'Family tray', 'صينية كاليماري': 'Calamari tray', 'شوربة سي فود': 'Seafood soup',
    'شوربة جمبري': 'Shrimp soup', 'شوربة سمك': 'Fish soup', 'أرز صيادية': 'Sayadiya rice',
    'أرز بالجمبري': 'Shrimp rice', 'مشروب غازي': 'Soft drink', 'مياه معدنية': 'Mineral water',
}
LANGS = os.path.join('apps', 'owner', 'public', 'lang.js')
SCRIPTS = [os.path.join('apps', 'cashier', 'scripts', 'fh-walkthrough.mjs'),
           os.path.join('apps', 'cashier', 'scripts', 'fh-mgr-shots.mjs')]
CODES = os.path.join('apps', 'taqum', 'src', 'codes.js')


def step_ui_strings(apply):
    """The owner app's Arabic to English dictionary carried the whole real menu, and two
    cashier scripts tap real dish names. Both are rebuilt from the demo catalogue."""
    demo_names = [item[0] for item in ITEMS]
    changed = 0

    path = os.path.join(ROOT, LANGS)
    if os.path.exists(path):
        text = open(path, encoding='utf-8').read()
        out = []
        removed = 0
        for line in text.split('\n'):
            if DISH_KEY.match(line):
                key = line.strip().split("':")[0].strip("' ")
                if key not in demo_names:
                    removed += 1
                    continue
            out.append(line)
        text = '\n'.join(out)
        marker = '/* demo catalogue */'
        if marker not in text:
            lines = []
            for name in demo_names:
                en = DEMO_EN.get(name, name)
                lines.append("      '%s': '%s'," % (name, en))
            block = '    ' + marker + '\n' + '\n'.join(lines) + '\n'
            anchor_at = text.index('en: {')
            insert_at = text.index('\n', anchor_at) + 1
            text = text[:insert_at] + block + text[insert_at:]
        if text != open(path, encoding='utf-8').read():
            changed += 1
            if apply:
                open(path, 'w', encoding='utf-8').write(text)
            print('  ui strings: %s rebuilt from the demo catalogue (%d real menu lines removed)'
                  % (LANGS, removed))

    for rel_script in SCRIPTS:
        sp = os.path.join(ROOT, rel_script)
        if not os.path.exists(sp):
            continue
        text = open(sp, encoding='utf-8').read()
        original = text
        for i, name in enumerate(REAL_DISHES):
            if name in text:
                text = text.replace(name, demo_names[i % len(demo_names)])
        text = text.replace("=== 'بلطي'", "=== 'سمك بلطي مشوي'")
        if text != original:
            changed += 1
            if apply:
                open(sp, 'w', encoding='utf-8').write(text)
            print('  ui strings: %s uses demo dish names' % rel_script)

    cp = os.path.join(ROOT, CODES)
    if os.path.exists(cp):
        text = open(cp, encoding='utf-8').read()
        original = text
        text = re.sub(r"const KNOWN = \{[^}]*\};",
                      "const KNOWN = { b1: 'B1', b2: 'B2', b3: 'B3', b4: 'B4', b5: 'B5', b6: 'B6' };", text)
        text = re.sub(r"return '[A-Z]{3}'", "return 'DEM'", text)
        if text != original:
            changed += 1
            if apply:
                open(cp, 'w', encoding='utf-8').write(text)
            print('  ui strings: %s branch prefixes are neutral' % CODES)
    return changed



def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true', help='report only, change nothing')
    ap.add_argument('--config', default=CONFIG_PATH,
                    help='source names config (default: scripts/.tenant-source.json)')
    args = ap.parse_args()
    apply = not args.check

    if not os.path.exists(args.config):
        print('error: %s not found' % rel(args.config))
        print('  copy tenant-source.json to scripts/.tenant-source.json first: it holds the')
        print('  tenant names, city labels and installer names this tree was built from.')
        return 4
    load_config(args.config)

    print('demo tenant: %s / %s' % (NEW_AR, NEW_EN))
    print('mode: %s' % ('apply' if apply else 'check'))

    step_identifiers(apply)
    changed, hits, kept = step_text(apply)
    print('  text: %d files %s, %d strings, %d contract identifiers left alone'
          % (changed, 'changed' if apply else 'would change', hits, kept))
    step_scripts(apply)
    step_pkg_names(apply)
    step_fixtures(apply)
    step_menu(apply)
    step_owner_db(apply)
    artwork_ok = step_artwork(apply)
    step_cat_images(apply)
    step_recipes(apply)
    step_ui_strings(apply)

    files, left = count_old()
    id_files, id_total, id_client = count_identifiers()
    print()
    print('old tenant name as a display string: %d occurrences in %d files' % (left, files))
    print('contract identifiers kept on purpose: %d occurrences in %d files'
          % (id_total, id_files))
    if id_client:
        print('  WARNING: identifiers reach a browser-facing folder:')
        for p in id_client[:10]:
            print('   ', p)
    if left:
        print('  the tree is NOT clean; see the files listed above')
        return 1
    if id_client:
        return 1
    if not artwork_ok:
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
