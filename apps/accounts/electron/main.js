'use strict';
const path = require('path');
require('./fh-desktop').run({
  appName: 'demo-accounting', title: 'دفتر نور البحر', port: 4800,
  serverEntry: path.join(__dirname, '..', 'server.js'),
  bootstrap: "require(process.argv[1]).start()",
  dbEnv: 'ACC_DB', dbName: 'accounts.db', bg: '#F3EEE2', roleChoice: true,
});
