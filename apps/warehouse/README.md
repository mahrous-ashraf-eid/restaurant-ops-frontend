# Nour El Bahr warehouse (المخزن)
Standalone app, Node 22+, no dependencies, SQLite (node:sqlite). Demo data only.
Run: `PORT=3007 node server.js` (first start seeds demo data; demo user accounts are created only for the WH_PW_* passwords you set yourself — no password is generated and no password file is written. Without them the owner adds users from the users screen.)
Link to cost: set `COST_URL` and `COST_KEY` (key for source "warehouse"; the cost app needs `cost-patch/apply.py` applied and `COST_KEY_WAREHOUSE` set). Other apps read `GET /api/feed` and `GET /api/stock` with header `X-FH-Key` (keys: WH_KEY_COST / WH_KEY_OWNER / WH_KEY_ACCOUNTS / WH_KEY_CASHIER, 24-120 chars).
Tests: `node tests/test.js` (roles, abuse, concurrency), `node tests/integration-test.js` (needs patched cost app, COST_DIR), `node tests/ui-shots.js outdir` (real Chrome, every tab, every role).

## Roles (enforced on the server)
- المالك: everything + users + keys
- أمين مخزن: receive, issue, waste, count, POs, suppliers, items, audit
- موظف مخزن: view, receive, issue only (single issue capped at 5000 EGP; no waste, count, PO, supplier, item, users)
- مراجع: read only + audit

## Flows
Receive (lots with expiry, supplier, fish temperature, optional PO) -> central stock. Issue to branch uses earliest expiry first, never an expired lot, and queues a push to the cost app (idempotent, retried). Waste needs a reason. Count books variance and adjusts stock.
Branch stock lives in the cost app (cashier sales deduct there); the warehouse only reads it.

## Real vs demo
Real: server-side roles, sessions, audit, FEFO, expiry/temperature rules, idempotent push to cost, tested against a copy of the cost app.
Demo: all items, quantities, prices, suppliers, users. Not checked: HTTPS/hosting (set HTTPS=1 behind TLS), real devices, barcode scanners, printers, load beyond local tests.

## Restoring a backup (Windows)
1. Sign in as the owner, open "Backup (نسخة احتياطية)", press the download button to keep a copy (or use a file from the backups folder).
2. In the same screen choose the backup file, type RESTORE, press the restore button. A safety copy of the current data is saved first, and the file is checked before it is accepted.
3. Close the black window of the program, then double-click start.bat again. The backup is applied at start-up. The previous data stays in the folder as *.before-restore-*.
