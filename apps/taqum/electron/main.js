'use strict';
const path = require('path');
require('./fh-desktop').run({
  appName: 'taqum-hr', title: 'طاقم - الموارد البشرية', port: 4700,
  serverEntry: path.join(__dirname, '..', 'server.js'),
  dbEnv: 'TAQUUM_DB', dbName: 'taqum.db', bg: '#F3EEE2',
});
