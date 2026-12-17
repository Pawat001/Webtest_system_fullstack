const path = require('path');
const express = require('express');
const env = require('./config/env');
const apiRoutes = require('./routes/api');
const { ensureDatabaseFile } = require('./repositories/jsonStore');
const { ensureBootstrapAdminAccount } = require('./services/systemService');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'frontend')));

app.use('/api', apiRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

ensureDatabaseFile();
ensureBootstrapAdminAccount();

app.listen(env.port, () => {
  console.log(`[${env.nodeEnv}] Server running at http://localhost:${env.port} (driver=${env.dbDriver})`);
});
