// Scratch cost-feed mock for contract testing only. Not part of the app.
// Serves schema-valid sentinel values so the owner app's adapter can be verified
// end-to-end without the real cost-control app. Requires x-api-key: demo-owner-key.
const http = require('http');
const KEY = process.env.OWNER_API_KEY || 'demo-owner-key';
const today = new Date().toISOString().slice(0, 10);
const feed = {
  source: 'cost-control',
  generated: new Date().toISOString(),
  period: { from: '2026-10-26', to: today },
  rate: { egp_per_kwd: 160 },
  totals: {
    from: '2026-10-26', to: today, branch: null,
    purchases: 123456.7, usage: 111111.1, waste: 22222.2,
    revenue: 333333.3, cogs: 101010.1, units: 999,
    gross_profit: 232323.2, margin: 0.42,
    byDish: [
      { name: 'طبق اختبار أ', type: 'tray', qty: 10, revenue: 1000, cost: 600, profit: 400 },
      { name: 'طبق اختبار ب', type: 'meal', qty: 20, revenue: 2000, cost: 900, profit: 1100 },
    ],
  },
  branches: [
    { branch: 1, branch_name: 'فرع ١', cur: 'EGP', purchases: 50000, usage: 45000, waste: 2000, revenue: 100000, cogs: 90000, gross_profit: 10000, margin: 0.10 },
    { branch: 5, branch_name: 'فرع ٥', cur: 'KWD', purchases: 500, usage: 450, waste: 20, revenue: 2000, cogs: 900, gross_profit: 1100, margin: 0.55 },
  ],
  low_stock: [{ item: 'بهارات سمك', qty: 0, min: 3 }],
  dishes: [{ id: 1, name: 'طبق اختبار أ', type: 'tray', price: 520, portions: 1, cost: 338.2, profit: 181.8, margin: 0.35 }],
};
const variance = [
  { item: 'سمك اختبار', unit: 'كجم', theoretical: 100, actual: 250, waste: 5, variance: 150, variance_cost: 99999 },
  { item: 'جمبري اختبار', unit: 'كجم', theoretical: 50, actual: 40, waste: 2, variance: -10, variance_cost: -2000 },
];
const MODE = process.env.MOCK_MODE || 'ok';
const server = http.createServer((req, res) => {
  if (req.headers['x-api-key'] !== KEY) { res.writeHead(401); res.end('{}'); return; }
  const u = new URL(req.url, 'http://x');
  let body = u.pathname === '/api/owner-feed' ? JSON.parse(JSON.stringify(feed))
    : u.pathname === '/api/variance' ? JSON.parse(JSON.stringify(variance))
    : u.pathname === '/api/price-alerts' ? []
    : null;
  if (u.pathname === '/api/owner-feed') {
    if (MODE === 'badshape') delete body.totals;
    if (MODE === 'badperiod') body.period = { from: '2020-01-01', to: '2020-02-01' };
    if (MODE === 'badcur') body.branches = [{ branch: 1, cur: 'USD', purchases: 1, revenue: 1, margin: 0.5 }];
    if (MODE === 'partial') body.branches = { branch: 1 };
    if (MODE === 'badperiod') body.period = { from: '2020-01-01', to: '2020-02-01' };
    if (MODE === 'badcur') body.branches[0].cur = 'USD';
  }
  if (!body) { res.writeHead(404); res.end('{}'); return; }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
});
server.listen(3003, () => console.log('mock feed on :3003'));
