# restaurant-ops-frontend

A restaurant operations platform made of seven small web apps: point of sale, warehouse, cost tracking, double-entry ledger, HR, an owner dashboard, and a gateway page that signs you into all of them. Everything is Arabic-first (RTL) and every app draws from the same CSS token file.

This is a working demo install, not a hosted product. It runs locally on seven ports and ships with a seeded demo tenant.

## What I built and why

Most restaurant software I looked at was either one giant screen that does everything, or six separate products that do not share a login. I wanted to see what happens if you split the work into small apps that each own one job, and then put the shared parts (sign-on, roles, design tokens) in one place instead of six.

So I built:

- **A gateway** (`hub/`) that signs a user in once and decides which apps and branches that user may open.
- **Six apps** behind it: cashier, warehouse, cost, ledger (accounts), HR (Taqum) and owner dashboard.
- **A shared layer** (`shared/`) with the design tokens, the session signer, the role map and a few guards that every app loads.

The cashier is the only app written in React. The other five are vanilla JavaScript on purpose: they are tables, forms and reports, and I wanted to know what that costs without a framework. Both approaches sit behind the same design tokens, so they look like one product.

I wrote this to learn the parts of frontend work that do not show up in a tutorial: a design system that survives seven apps, permission checks that hold at the tab level, and a POS that stays usable on a slow tablet with a bad connection.

## Stack

| Layer | What it is |
|---|---|
| Cashier UI | React 18, Vite 5, 35 JSX files, 21 screen components |
| Other five apps | Plain JavaScript, HTML and CSS, no build step |
| Server | Node.js 22.13+ with built-in `node:sqlite`; Express in the cashier and the HR app, plain `node:http` in the other four |
| Data | One SQLite database per app |
| Auth | `node:crypto` for the HMAC sessions and the scrypt password hashes; `argon2id` and `@simplewebauthn` in the HR app |
| Desktop | Electron shell per app |
| Mobile | Capacitor shell for the cashier |
| Fonts | Cairo, IBM Plex Sans Arabic and Noto Sans Arabic, served locally |

## Architecture

```
  browser
     |
     v
  hub :4600 .........  login, users, permissions, dashboard
     |                  signs one cookie per app: fh_sess_<app>
     |
     +--> cashier    :4601 -->  cashier.db
     +--> warehouse  :4602 -->  warehouse.db
     +--> cost       :4603 -->  cost.db
     +--> accounts   :4604 -->  accounts.db
     +--> owner      :4605 -->  owner.db
     +--> taqum      :4606 -->  taqum.db

  feeds: cashier -> cost, warehouse -> cost, taqum -> accounts,
         and the other five -> owner
```

Each app verifies the session cookie itself with the shared key, so no app has to call the gateway on every request. The owner dashboard is the only app that reads the others, and it does that over small JSON feeds protected by a per-consumer key.

## The interesting parts

**Sign-on built from scratch.** `shared/sso.cjs` signs a base64url JSON payload with HMAC-SHA256 using `crypto.createHmac`, and verifies it with `crypto.timingSafeEqual`. There is no JWT library and no auth package. Each app gets its own cookie (`fh_sess_cashier`, `fh_sess_owner`, ...) because cookies are not scoped by port, and a single shared cookie meant that signing into one app killed the session in another. Sessions last eight hours, carry a random session id that the gateway can revoke server-side, and carry a `token_version` that gets bumped when a user's permissions, branches or active flag change, which invalidates every old session for that user.

**One role, six different role vocabularies.** The gateway has one set of roles (owner, admin, hall manager, finance, cost control, HR, chef, cashier, backup). Each app has its own roles (`top`, `general_manager`, `storekeeper`, `kitchen`, ...). `shared/role-map.cjs` is the single table that translates between them, and any role it does not recognise falls back to the least privileged role in that app. The rule encoded there is that a gateway `admin` can never become `owner` or `general_manager` in an app. Inside each app the same idea repeats at the UI level: every nav item is mapped to a feature and a view permission, so a hidden tab is a permission result, not a hardcoded `if`.

**A database per app.** The cashier, warehouse, cost, ledger, HR and owner apps each open their own SQLite file. Data moves between them as events over HTTP, not by one app reading another's tables; the single exception is a demo-mode probe that reads one settings row from the cashier database so each app can label a demo install as a demo. That kept the schemas small and let me change one app without a migration across the whole suite. The cashier has a compatibility layer (`sqlite-compat.cjs`) that uses `better-sqlite3` when it installs cleanly and the built-in `node:sqlite` otherwise, with the same files and the same SQL.

**A POS that survives a bad connection.** Sales that cannot reach the server go into a local outbox in the browser and sync when the connection returns. The header shows the offline state and the pending count, so the cashier never has to guess whether a sale was saved.

**Receipts as bytes.** `apps/cashier/server/escpos.js` builds ESC/POS for 80mm thermal printers. Arabic is sent as Windows-1256 single bytes and the ticket is laid out in fixed-width columns by reversing token order per line, because the printer's firmware does the shaping. The same byte buffer goes to a network printer on port 9100, a USB printer through the OS spooler, or a virtual printer used in tests that decodes CP1256 back to text to prove the stream.

**Passkeys in HR.** The HR app uses `@simplewebauthn/server` for employee WebAuthn registration and login with `userVerification: 'required'`, and `argon2id` for its passwords and kiosk PINs. The gateway and the other apps hash with scrypt (`N=16384, r=8, p=1`, per-user salt, timing-safe compare) and lock an account after repeated failed logins.

## The design system

The whole suite is themed from one file, `shared/fh-tokens.css`. It is 67 lines, it is variables only (no rules that change anything by being loaded), and it is copied byte for byte into each app's public folder. I checked the copies: every copy in the tree is identical to the source by MD5.

The decisions in it are deliberately few:

- **Four font sizes and no fifth:** 11px, 13px, 15px, 20px. Secondary hints, body and buttons, item name and price, then the total.
- **Three corner radii:** 10px buttons, 12px fields and tables, 14px cards.
- **One shadow** for the entire suite, not one per component.
- **One brand colour** (`#0E4B41`) plus a lifted variant that is only used on dark backgrounds because the base colour is unreadable there.
- **A 44px minimum tap target** (`--fh-tap`), applied to every button, input, select and clickable row.

Those numbers are not decoration. They are what makes seven apps built at different times look like one product: the same header height (56px), the same corner radius on every card, the same touch size on a tablet in a kitchen. `shared/fh-ui.css` sits on top of the tokens with the shared shell (side rail, header, notification corner, three themes: light, medium, dark) and `shared/fh-ui.js` carries the language and theme switches.

## Screenshots

Placeholders, filled in from a seeded demo install. See `screenshots-plan.md` for the exact screen, size and what has to be visible in each one.

| File | What it shows |
|---|---|
| `screenshots/cashier-pos.png` | Order screen with items, quantities, VAT and total |
| `screenshots/cashier-tables.png` | Floor plan with tables in use |
| `screenshots/cashier-shift.png` | Shift close summary with real totals |
| `screenshots/warehouse-stock.png` | Stock list with quantities and low-stock warnings |
| `screenshots/taqum-employees.png` | Employee list with today's attendance |
| `screenshots/accounts-journal.png` | Ledger journal entries |
| `screenshots/hub-permissions.png` | Role and app permission matrix |
| `screenshots/cashier-dark.png` | The same POS in the dark theme |
| `screenshots/owner-dashboard.png` | Owner dashboard with revenue, orders and margin |
| `screenshots/cost-summary.png` | Cost control summary with cost percentages |

## How to run it locally

You need Node.js 22.13 or newer (the suite uses the built-in `node:sqlite`; I ran it on 22.23.5), and ports 4600 to 4606 free.

```bash
git clone https://github.com/mahrous-ashraf-eid/restaurant-ops-frontend.git
cd restaurant-ops-frontend
npm install          # installs the cashier dependencies
npm start            # starts all seven apps on 4600..4606
```

Then, in a second terminal, load demo data:

```bash
npm run seed
```

Open http://127.0.0.1:4600 and sign in with the `owner` account. The first run prints the generated password in the `npm start` window and writes it to `data/credentials.txt` (that file and the whole `data/` folder are git-ignored).

Run the seed a second time after the apps are up if you want payroll rows to reach the ledger: the HR app pushes them after it starts, and the ledger books them on the next seed pass.

To check that the seed produced sane numbers without writing anything:

```bash
npm run verify
```

### The demo tenant

The repo ships a demo tenant, Nour El Bahr, with 40 invented dishes per branch. It was converted from the original source tree by `scripts/apply-demo-tenant.py`: that script renames the tenant in the code strings and in the internal identifiers (cookie names, database file names, link protocol names all use a neutral `demo-` prefix), regenerates the menu and the owner demo catalogue, replaces the logo artwork with a neutral mark at the same pixel size, and removes the credential fallback from the gate script. Running it again changes nothing, and `--check` only reports. The owner app's demo catalogue ships as readable SQL (`apps/owner/data/base.seed.sql`), and the app builds its database from it on first run, so no database file is committed. The script empties every table that is not part of the catalogue, so the seed holds 6 branches, 40 categories, 415 products, 10 delivery zones and 5 settings rows, and no orders, users or messages. The names it replaces live in `scripts/.tenant-source.json`, which is not committed.

Every password in the tree is an invented fixture: the test scripts create their own accounts, and `tests/fixtures/demo-logins.json` lists them. The real demo logins are generated on first run and written to `data/credentials.txt`, which is not committed.

## Status and what's next

Working today:

- All seven apps start from one launcher and sign in through the gateway.
- The cashier runs a full day: open shift, take orders on tables or takeaway, apply the tax rule, print, close the shift.
- Warehouse moves, cost tracking and the HR attendance flow each work inside their own app.
- The ledger keeps double-entry books and pulls sales, purchases and payroll from the other apps.
- The design tokens, themes and permission gating are applied across all seven apps.
- About 110 screens across the seven apps, counted from each app's nav definitions.

Still in progress:

- The cost and owner apps receive the sales feed: on a seeded install the owner dashboard has the full order history and the cost app has the sales rows it computes from, so both show real figures instead of empty panels. Panels that read a per-install key stay empty until the apps are paired.
- Dish recipes are data, not code: the cost app imports 40 demo recipes on first run (159 ingredient lines), so margin figures cover the dishes that have a recipe and stay blank for the rest.
- There is no hosted deployment. It runs on localhost or a LAN.
- Everything runs on generated demo data. There is no real restaurant behind it, no real money and no production hardening review.
- The interface is Arabic-first. The cashier, ledger and owner apps carry an English translation layer; the warehouse, cost and HR apps are Arabic only.
- The set of branch keys is validated against a whitelist in the gateway and the ledger, so adding a branch today means editing those lists, not only adding a row. That is the next structural change I want to make.
- Printing is tested against the bundled virtual printer, not against a shelf of real printer models.

Next steps, in order: move the branch list out of the code and into the database, finish the cost and owner feeds so a fresh install is not empty, then write the deployment notes for a single small server.
