'use strict';
const path = require('path');
require('./fh-desktop').run({
  appName: 'demo-cost', title: 'تكاليف نور البحر', port: 3003,
  serverEntry: path.join(__dirname, '..', 'backend', 'server.js'),
  dbEnv: 'COST_DB', dbName: 'cost.db', bg: '#F3EEE2', roleChoice: true,
  extraEnv: (dataDir) => ({ COST_BACKUP_DIR: path.join(dataDir, 'backups') }),
});
