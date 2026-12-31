# Nour El Bahr — Restaurant Operations Suite

Seven connected web apps that run one restaurant branch: a point of sale, a warehouse, cost control, a double-entry ledger, HR, an owner dashboard, and a gateway that signs you into all of them.

**Status: under active development, not published.** This repository is a presentation page only.

> Source code is proprietary and not published. Available on request.

---

## The problem

A restaurant branch normally runs on six or seven disconnected tools. The cashier closes a shift, someone retypes the total into a spreadsheet, the storekeeper keeps stock in another file, the accountant rebuilds the day from receipts, HR tracks attendance separately, and the owner waits for a report that is already a day old. Every hand-off is a place where the numbers stop matching.

This suite is built as one product instead of six: one sign-in, one design language, one flow of events between the apps, and an owner screen that reads the other apps instead of asking a person to.

## What the system does

| App | What it does |
|---|---|
| **Hub** | The only entry point. Users, roles, per-app and per-branch permissions, password resets, and a dashboard of the items that need a decision today. |
| **Cashier (POS)** | Open a shift, take orders on tables or takeaway, bills, split payments, shift close, table calls, ESC/POS thermal receipts, and an offline outbox that holds sales until the connection returns. |
| **Warehouse** | Stock by item and lot: receipts with expiry and temperature, issues to branches, transfers, waste, counts, suppliers, purchase requests, movement history, low-stock alerts. |
| **Cost control** | Dish and meal costs, cost adjustments, stock balances, sales, profit and loss, variance, and theoretical against actual food cost. |
| **Accounts** | A double-entry ledger: journal, sales, purchases and payroll postings, branch isolation, trial balance. |
| **Owner dashboard** | One screen for revenue, food cost, prime cost, labour percentage, branch comparison, orders and delivery, alerts, quality, HR and inventory. |
| **Taqum (HR)** | Employees, weekly roster, attendance, leave and approvals, payslips, kiosk PIN sign-in and WebAuthn passkeys. |

The features that carry the design:

- **Seven apps, one sign-on.** The hub signs a session for every app the user is allowed into. No second login, no shared password across apps.
- **One database per app, in WAL mode.** Each app opens its own SQLite file with `journal_mode = WAL`, so a cashier writing a bill never blocks the ledger, and one app can change without a migration across the suite.
- **Live owner dashboard.** The owner app reads the other apps over small JSON feeds protected by per-consumer keys, so a sale reaches the owner screen without a report being built.
- **Role-based permissions as data.** One gateway role set is translated per app; every nav item maps to a feature and a view permission, so a hidden tab is a permission result rather than a hardcoded check.
- **Cross-app consistency checks.** The hub dashboard and the check scripts compare what the apps believe about the same day: open shifts, stock below minimum, pending approvals, payroll that has not reached the ledger. Items that disagree are raised as decisions instead of being silently reconciled.
- **Arabic-first, right to left**, with one design token file that fixes four font sizes, three corner radii, one shadow, one brand colour and a 44px minimum tap target across all seven apps.

## Stack

| Layer | What it is |
|---|---|
| Cashier UI | React 18, Vite 5, 21 screen components |
| Other apps | Plain JavaScript, HTML and CSS, no build step |
| Server | Node.js 22.13+ with built-in `node:sqlite`; Express in the cashier and the HR app, `node:http` in the other four |
| Data | One SQLite database per app, WAL mode |
| Auth | `node:crypto` for the HMAC sessions and scrypt password hashes; `argon2id` and WebAuthn in the HR app |
| Desktop / mobile shells | Electron per app, Capacitor for the cashier |
| Fonts | Cairo, IBM Plex Sans Arabic and Noto Sans Arabic, self-hosted |

## Architecture

```
browser -> hub :4600  (login, users, permissions, dashboard)
              |  signs one cookie per app: fh_sess_<app>
              +-> cashier :4601   -> cashier.db
              +-> warehouse :4602 -> warehouse.db
              +-> cost :4603      -> cost.db
              +-> accounts :4604  -> accounts.db
              +-> owner :4605     -> owner.db
              +-> taqum :4606     -> taqum.db
```

Data moves between apps as HTTP events, not by one app reading another's tables: cashier and warehouse feed cost, HR feeds accounts, and the owner app reads all of them.

## Three design decisions

**1. One signed cookie per app, built from `node:crypto`.** The first version signed one cookie for the whole suite. Because cookies are not scoped by port, signing into the cashier killed the owner session on the same host. Each app now gets its own cookie (`fh_sess_cashier`, `fh_sess_owner`, ...) holding a base64url payload signed with HMAC-SHA256 and compared with `crypto.timingSafeEqual`. The payload carries a session id the gateway can revoke and a token version that is bumped when a user's permissions or branches change, which invalidates every old session for that user without touching the others.

**2. A database per app, and events instead of shared tables.** A single schema across seven apps would have made every change a migration for the whole suite. Each app owns its file and its migrations, and the integration is a small set of versioned events over HTTP. The trade-off is that cross-app numbers can be briefly behind, so the apps show the source of every figure and the hub raises a decision when two apps disagree instead of hiding the gap.

**3. One role vocabulary translated into six, with a least-privilege fallback.** The gateway has one set of roles; each app has its own. A single table maps between them, and any role it does not recognise falls back to the least privileged role in that app. A gateway `admin` can never become `owner` or `general_manager` inside an app. The same idea repeats in the UI: nav items are gated by the same permission the server enforces, so what a user sees and what the API allows cannot drift apart.

## Screenshots

All screenshots come from a local demo install filled by the demo seed script: 4 branches, 14 days of paid orders, 25 employees per branch and generated payroll. Every name, dish, price, bill and employee is generated demo data. No real customer, employee or financial data appears in any of them.

| Screenshot | What it shows |
|---|---|
| `screenshots/01-single-sign-on.png` | The hub sign-in: one form for the whole suite, on the suite's own theme. 1366×768 |
| `screenshots/02-hub-dashboard.png` | The hub home for an engineer account with a cashier shift open: today's revenue, order count and average ticket, labour cost from the HR feed, dish cost percentage, top items, and the "needs your decision" column that pulls open shifts, stock below minimum and pending approvals from the other apps. 1366×768 |
| `screenshots/03-cashier-pos.png` | The cashier's bills list from the seeded data: 100 bills with receipt number, total, status, time and order type, the filter row, and the period count and total. 1366×768 |
| `screenshots/04-warehouse.png` | The warehouse home: stock value, item count, items below minimum, today's receipts, issues and waste, the latest movements, and the decision column. 1366×768 |
| `screenshots/05-cost-control.png` | Cost control for the last seven days: sales, cost of goods sold, waste, gross profit, food cost percentage, labour and purchases, each card naming the app its number comes from. 1366×768 |
| `screenshots/06-accounts.png` | The ledger's day book: operating revenue, VAT due, cash movement, net sales, and the revenue-against-cost panel with the prime cost line. 1366×768 |
| `screenshots/07-hr.png` | Taqum's employee list: 101 employees across the demo branches with code, name, branch, job title, salary and status. 1366×768 |

## What is not in this repository

- **No source code.** This repository contains a README, a licence and screenshots only.
- **No real data.** The suite runs on a demo tenant; nothing here comes from a real restaurant.
- **No production deployment.** The demo install runs on localhost over plain HTTP; a real install needs HTTPS, a host and a proxy in front before anyone types a real password.

## Licence

All rights reserved. Copyright (c) 2026 Mahrous Eid. See [LICENSE](LICENSE).
