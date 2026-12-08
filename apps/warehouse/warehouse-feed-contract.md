# Warehouse feed contract (read only) - warehouse-0.1-demo

Auth: header `X-FH-Key: <key>`. One key per consumer, set on the warehouse as WH_KEY_COST / WH_KEY_OWNER / WH_KEY_ACCOUNTS / WH_KEY_CASHIER (24-120 chars, A-Za-z0-9._-). The warehouse stores only a hash. A consumer key can call GET only on the two endpoints below; anything else returns 403, a wrong key 401. Base URL: the warehouse app (default port 3007). Send no cookies. Poll at most once a minute.

## GET /api/feed
Fields (all money in EGP, quantities in the item unit, `demo:true` until real data):
- source, version, demo, generated (ISO time)
- central.items[]: id, name, unit, category, qty, min_qty, avg_cost, value, low (bool), nearest_expiry (YYYY-MM-DD or null), expired_qty, perishable, lots
- central.total_value
- alerts[]: type (low|expired|expiring|cold|variance|sync), severity (high|mid), text (Arabic), item_id, lot_id when relevant
- today: receipts_value, issues_value, waste_value (UTC day)
- month: purchases_by_supplier[{supplier,value}] (for accounts: purchases received this month), issues_by_branch[{branch,value}], waste_by_reason[{reason,value}], count_variance_cost
- open_po[]: id, supplier, status (open|partial)

Example (trimmed output of a fresh demo DB; the month.purchases_by_supplier and issues_by_branch rows are illustrative because a fresh DB has none):
```json
{
 "source": "warehouse",
 "version": "warehouse-0.1-demo",
 "demo": true,
 "generated": "2026-11-27T12:56:28.978Z",
 "central": {
  "items": [
   {
    "id": 10,
    "name": "علب تغليف",
    "unit": "قطعة",
    "category": "تغليف",
    "qty": 500,
    "min_qty": 200,
    "avg_cost": 3,
    "value": 1500,
    "low": false,
    "nearest_expiry": null,
    "expired_qty": 0,
    "perishable": false,
    "lots": 1
   },
   {
    "id": 4,
    "name": "أرز",
    "unit": "كجم",
    "category": "جاف",
    "qty": 120,
    "min_qty": 30,
    "avg_cost": 32,
    "value": 3840,
    "low": false,
    "nearest_expiry": null,
    "expired_qty": 0,
    "perishable": false,
    "lots": 1
   }
  ],
  "total_value": 33440
 },
 "alerts": [
  {
   "type": "low",
   "severity": "mid",
   "item_id": 7,
   "text": "طحينة: الرصيد 4 كجم أقل من الحد 5"
  },
  {
   "type": "low",
   "severity": "mid",
   "item_id": 9,
   "text": "ليمون: الرصيد 8 كجم أقل من الحد 10"
  }
 ],
 "today": {
  "receipts_value": 0,
  "issues_value": 0,
  "waste_value": 0
 },
 "month": {
  "purchases_by_supplier": [
   {
    "supplier": "مزرعة الدلتا للأسماك",
    "value": 8400.0
   }
  ],
  "issues_by_branch": [
   {
    "branch": "فرع ١",
    "value": 3360.0
   }
  ],
  "waste_by_reason": [],
  "count_variance_cost": 0
 },
 "open_po": []
}
```

## GET /api/stock
Same central.items shape plus total_value. Cashier can use it to show or block items the warehouse has run out of. Branch stock is NOT here: it lives in the cost app (cashier sales deduct there).
```json
{
 "items": [
  {
   "id": 10,
   "name": "علب تغليف",
   "unit": "قطعة",
   "category": "تغليف",
   "qty": 500,
   "min_qty": 200,
   "avg_cost": 3,
   "value": 1500,
   "low": false,
   "nearest_expiry": null,
   "expired_qty": 0,
   "perishable": false,
   "lots": 1
  }
 ],
 "total_value": 33440
}
```

## Notes for each consumer
- Accounts: use month.purchases_by_supplier and today.receipts_value as purchase/payable inputs, month.waste_by_reason and count_variance_cost as losses. These are valuations at cost, not invoices.
- Owner: show central.total_value, alerts (high first), month.issues_by_branch. Label as demo while demo is true.
- Cashier: optional availability check from /api/stock. Never write to the warehouse.
- Cost: receives stock via the push (POST /api/events/warehouse-move on the cost app, see cost-patch README), not through this feed.
