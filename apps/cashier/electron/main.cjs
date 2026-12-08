'use strict';
const path = require('path');
require('./fh-desktop.cjs').run({
  appName: 'demo-cashier', title: 'كاشير نور البحر', port: 4610,
  serverEntry: path.join(__dirname, '..', 'server', 'index.js'),
  dbEnv: 'DB_PATH', dbName: 'demo.db', bg: '#F3EEE2', roleChoice: true,
  extraEnv: () => ({ FH_COST_URL: process.env.FH_COST_URL || '' }),
});
