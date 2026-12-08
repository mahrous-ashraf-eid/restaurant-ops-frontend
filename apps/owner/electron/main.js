'use strict';
const path = require('path');
require('./fh-desktop').run({
  appName: 'demo-owner', title: 'لوحة المالك - نور البحر', port: 8090,
  serverEntry: path.join(__dirname, '..', 'server.js'),
  dbEnv: 'OWNER_DB', dbName: 'owner.db', bg: '#F3EEE2',
});
