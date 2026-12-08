'use strict';
const path = require('path');
require('./fh-desktop').run({
  appName: 'demo-warehouse', title: 'مخزن نور البحر', port: 3007,
  serverEntry: path.join(__dirname, '..', 'server.js'),
  dbEnv: 'WH_DB', dbName: 'warehouse.db', bg: '#F3EEE2', roleChoice: true,
});
