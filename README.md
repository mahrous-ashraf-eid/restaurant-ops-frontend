# Hub (هب): restaurant operations suite

Seven small web apps that run one restaurant: a point of sale, a warehouse, cost tracking, a double-entry ledger, HR, an owner dashboard, and a gateway that signs you into all of them. Arabic-first and right-to-left throughout, with one design token file and one sign-on shared by every app.

The demo restaurant in every screenshot is Nour El Bahr (نور البحر), a made-up tenant that ships with the suite.

It is built for the people who actually run a branch: the cashier at the counter, the storekeeper receiving stock, whoever watches food cost, the accountant, HR, and the owner who wants one screen instead of six reports.

> **This is a demo install.** Every number, name, price and employee in it is generated demo data. It runs on localhost or a LAN over plain HTTP and has no production hardening. See [Before a real restaurant uses this](#before-a-real-restaurant-uses-this).

## The seven apps

| App | Port | What it does | Who signs in |
|---|---|---|---|
| Hub (`hub/`) | 4600 | One sign-in for the whole suite. Users, roles, per-app and per-branch permissions, password resets, and a dashboard of the items that need a decision today. | Everyone. Owner and admin manage users here. |
| Cashier (`apps/cashier`) | 4601 | The point of sale: open a shift, take orders on tables or takeaway, bills, payments, shift close, table calls, notifications, ESC/POS receipts, and an offline outbox for a bad connection. | Cashier, hall manager |
| Warehouse (`apps/warehouse`) | 4602 | Stock by item and lot: receipts, issues, transfers, waste, stock counts, suppliers, purchase requests, movement history and low-stock alerts. | Storekeeper |
| Cost (`apps/cost`) | 4603 | Dish and meal costs, cost adjustments, stock balances and movement, sales, profit and loss, variance, and theoretical against actual cost. | Cost control |
| Accounts (`apps/accounts`) | 4604 | A double-entry ledger: journal, sales, purchases and payroll postings, branch isolation, trial balance. | Finance |
| Owner (`apps/owner`) | 4605 | The owner dashboard: overview, finance, cost monitoring, analytics, branch comparison, orders and delivery, customers and suppliers, alerts, HR, quality, inventory. | Owner |
| Taqum, the HR app (`apps/taqum`) | 4606 | Employees, weekly roster and shifts, attendance, leave and approvals, payslips, kiosk PIN sign-in, and WebAuthn passkeys. | HR |

The hub is the only entry point: it signs one cookie per app (`fh_sess_cashier`, `fh_sess_owner`, ...) and each app verifies that cookie itself with the shared key.

## Requirements and how to run it

- Node.js 22.13 or newer. The suite uses the built-in `node:sqlite`, so there is no database server to install. I ran it on 22.23.5.
- Ports 4600 to 4606 free on the machine.

```bash
git clone https://github.com/mahrous-ashraf-eid/restaurant-ops-frontend.git
cd restaurant-ops-frontend
npm install          # installs the root package and the cashier dependencies
npm start            # starts all seven apps on 4600..4606
```

Then, in a second terminal, load the demo data:

```bash
npm run seed
```

Open http://127.0.0.1:4600 and sign in. The first run prints the generated passwords in the `npm start` window and writes them to `data/credentials.txt` (that file and the whole `data/` folder are git-ignored).

Run the seed a second time after the apps are up if you want payroll rows to reach the ledger: the HR app pushes them after it starts, and the ledger books them on the next seed pass.

Other commands that exist in `package.json`:

| Command | What it does |
|---|---|
| `npm run verify` | Checks the seeded numbers without writing anything |
| `npm run check:apps` | Checks that every app answers |
| `npm run test:dishes` | Cashier dish tests (`node --test`) |
| `npm run test:branch` | Branch isolation test for the ledger |
| `npm run test:migrate` | Cashier migration access test |

On Windows and macOS there are one-click launchers in the repo root: `START-SUITE-WINDOWS.bat` and `start.sh`. Both just run `launcher.cjs`, which checks the Node version, checks that the ports are free, starts the seven apps, waits for them to report ready, and opens the browser on the hub. Nothing is hardcoded twice: the launcher is the only place that knows the ports.

## Repository layout

```
restaurant-ops-frontend/
├── launcher.cjs              starts all seven apps, checks Node and the ports
├── start.sh                  macOS / Linux launcher
├── START-SUITE-WINDOWS.bat   Windows launcher
├── hub/                      gateway: sign-in, users, permissions, dashboard
├── apps/
│   ├── cashier/              React 18 + Vite, Express server, ESC/POS printing
│   ├── warehouse/            plain JS + node:http
│   ├── cost/                 plain JS + node:http
│   ├── accounts/             plain JS + node:http
│   ├── owner/                plain JS + node:http
│   └── taqum/                HR, plain JS + Express
├── shared/                   design tokens, shared CSS/JS, session signer, role map,
│                             CSRF and link guards, migration helpers, fonts
├── kit/                      small server-side helpers (backup, keys, base CSS)
├── scripts/                  demo seed, checks, sweeps, packaging
├── tests/                    shared fixtures and tests
├── data/                     SQLite files, backups and credentials (git-ignored)
├── logs/                     per-app logs written by the launcher
└── screenshots/              the images used in this README
```

Each app keeps its own SQLite database in `data/`, its own server and its own front end. Data moves between apps as HTTP events, not by one app reading another's tables.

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

The owner dashboard is the only app that reads the others, and it does that over small JSON feeds protected by a per-consumer key.

## How the shared parts work

**Sign-on built from scratch.** `shared/sso.cjs` signs a base64url JSON payload with HMAC-SHA256 using `crypto.createHmac` and verifies it with `crypto.timingSafeEqual`. There is no JWT library and no auth package. Each app gets its own cookie (`fh_sess_cashier`, `fh_sess_owner`, ...) because cookies are not scoped by port, and one shared cookie meant that signing into one app killed the session in another. Sessions last eight hours, carry a random session id the gateway can revoke server-side, and carry a `token_version` that is bumped when a user's permissions, branches or active flag change, which invalidates every old session for that user.

**One role, six role vocabularies.** The gateway has one set of roles (owner, admin, hall manager, finance, cost control, HR, chef, cashier, backup). Each app has its own (`top`, `general_manager`, `storekeeper`, `kitchen`, ...). `shared/role-map.cjs` is the single table that translates between them, and any role it does not recognise falls back to the least privileged role in that app. A gateway `admin` can never become `owner` or `general_manager` in an app. Inside each app the same idea repeats at the UI level: every nav item maps to a feature and a view permission, so a hidden tab is a permission result, not a hardcoded `if`.

**A database per app.** The cashier, warehouse, cost, ledger, HR and owner apps each open their own SQLite file. Data moves between them as events over HTTP, not by one app reading another's tables; the single exception is a demo-mode probe that reads one settings row from the cashier database so each app can label a demo install as a demo. That kept the schemas small and lets one app change without a migration across the whole suite. The cashier has a compatibility layer (`sqlite-compat.cjs`) that uses `better-sqlite3` when it installs cleanly and the built-in `node:sqlite` otherwise, with the same files and the same SQL.

**A POS that survives a bad connection.** Sales that cannot reach the server go into a local outbox in the browser and sync when the connection returns. The header shows the offline state and the pending count, so the cashier never has to guess whether a sale was saved.

**Receipts as bytes.** `apps/cashier/server/escpos.js` builds ESC/POS for 80mm thermal printers. Arabic is sent as Windows-1256 single bytes and the ticket is laid out in fixed-width columns by reversing token order per line, because the printer's firmware does the shaping. The same byte buffer goes to a network printer on port 9100, a USB printer through the OS spooler, or a virtual printer used in tests that decodes CP1256 back to text to prove the stream.

**Passkeys in HR.** The HR app uses `@simplewebauthn/server` for employee WebAuthn registration and login with `userVerification: 'required'`, and `argon2id` for its passwords and kiosk PINs. The gateway and the other apps hash with scrypt (`N=16384, r=8, p=1`, per-user salt, timing-safe compare) and lock an account after repeated failed logins.

## The design system

The whole suite is themed from one file, `shared/fh-tokens.css`. It is 67 lines, it is variables only (no rules that change anything by being loaded), and it is copied byte for byte into each app's public folder. Every copy in the tree is identical to the source by MD5.

- **Four font sizes and no fifth:** 11px, 13px, 15px, 20px. Secondary hints, body and buttons, item name and price, then the total.
- **Three corner radii:** 10px buttons, 12px fields and tables, 14px cards.
- **One shadow** for the entire suite, not one per component.
- **One brand colour** (`#0E4B41`) plus a lifted variant that is only used on dark backgrounds because the base colour is unreadable there.
- **A 44px minimum tap target** (`--fh-tap`), applied to every button, input, select and clickable row.

Those numbers are not decoration. They are what makes seven apps built at different times look like one product: the same header height, the same corner radius on every card, the same touch size on a tablet in a kitchen. `shared/fh-ui.css` sits on top of the tokens with the shared shell (side rail, header, notification corner, three themes: light, medium, dark) and `shared/fh-ui.js` carries the language and theme switches.

## Screenshots

Every screenshot below comes from a fresh demo install: `npm install`, `npm start`, then `npm run seed`. The names, orders, prices and employees in them are generated by `scripts/seed-demo.js`. Nothing here is a real customer, a real order or a real employee.

| File | What it shows |
|---|---|
| `screenshots/cashier-notif-badge-118a1559.png` | The cashier home screen: the four summary cards with their «من أين الرقم؟» source pills, and the bell in the header carrying a red badge with the number of open notifications. |
| `screenshots/cashier-notif-panel-ebaf9db0.png` | The panel that opens from the bell: three notifications, each one a rule the system is currently reporting, above the table-calls section. |
| `screenshots/cashier-tables-final6-c1743253.png` | The floor plan: fifteen table tiles in six columns, every tile the same size, two occupied with their total and how long they have been open, one waiting to pay, and the seats and occupancy line above them. |
| `screenshots/cashier-bills-final4-21c6f8b2.png` | The invoices list: fifteen bills with receipt number, total, status, time, order type and customer, the filter row above them, and the count and total for the period. The app's own «البيانات التجريبية» switch is set to visible here; the default view hides seeded rows. |
| `screenshots/hub-home-final.png` | The gateway home for the engineer account: today's revenue and order count, the labour and item-cost cards, the top four items, and the «يحتاج قرارك» column with the items waiting on a decision. The header carries the branch selector and the bell with its open-alert count. |
| `screenshots/owner-analytics-final.png` | The owner app's analytics page on a fresh install: the period picker, the branch filter and the revenue chart. The chart is empty because the order log does not cover the previous period yet, and the page says so. |
| `screenshots/owner-compare-final.png` | The owner app's branch comparison: the branch filter, the order-value panel and the branch-rating panel with one bar per branch. The app's own demo-data switch is set to visible here, so the bars carry placeholder values and are marked as display-only. |
| `screenshots/warehouse-home-final.png` | The warehouse home: stock value, item count, items below the minimum, alerts, the day's receipts, issues and waste, the latest movements and the «يحتاج قرارك» column. Ten items are on file and no movement is recorded on a fresh install. |
| `screenshots/cost-summary-final.png` | The cost app's summary for the last seven days: sales, cost of goods sold, waste, gross profit, the food-cost percentage, labour and purchases. Every figure is zero on a fresh install, with no sales recorded for the day. |
| `screenshots/owner-overview-final.png` | The owner app's overview: today's revenue, food cost, prime cost and labour percentage, each card naming the app its number comes from, and the branch count below them. |
| `screenshots/owner-compare-dark-final.png` | The same branch comparison page in the dark theme: the same two panels and bars, drawn on the dark palette. |

## Before a real restaurant uses this

This repository is a demo, and the gap between it and a restaurant running its day on it is real:

- **It runs on HTTP on localhost or a LAN.** There is no TLS, no reverse proxy, no domain and no hosted deployment. Running it over a network as-is means session cookies and passwords travel unencrypted. It needs HTTPS, a real host and a proxy in front before anyone types a real password into it.
- **Every number in it is demo data.** `npm run seed` writes invented dishes, orders, staff and payroll. There is no real restaurant behind it, no real money, and no data import path from an existing system yet.
- **No production review.** There has been no penetration test, no load test, and no backup or restore drill outside the automatic copy the launcher makes into `data/backup` before it touches an existing database.
- **Printing is tested against the bundled virtual printer**, not against a shelf of real printer models.
- **The branch list is validated against a whitelist in the gateway and the ledger**, so adding a branch today means editing those lists, not only adding a row.
- **The interface is Arabic-first.** The cashier, ledger and owner apps carry an English translation layer; the warehouse, cost and HR apps are Arabic only.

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

Next steps, in order: move the branch list out of the code and into the database, finish the cost and owner feeds so a fresh install is not empty, then write the deployment notes for a single small server with TLS in front.

## The demo tenant

Every name, dish, order, price, shift and employee in this repository is generated demo data written by `scripts/seed-demo.js`. There is no real restaurant, no real order and no real money behind it.

The demo logins are generated on the first run and written to `data/credentials.txt` on the machine that runs it. That file, and the whole `data/` folder, are not committed.
