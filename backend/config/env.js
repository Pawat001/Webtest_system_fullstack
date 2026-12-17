require('dotenv').config();
const path = require('path');
const fs = require('fs');

const legacyJsonDbPath = path.resolve(process.cwd(), 'data', 'database.json');
const backendJsonDbPath = path.resolve(__dirname, '..', 'data', 'database.json');
const configuredJsonDbPath = process.env.JSON_DB_PATH
  ? path.resolve(process.cwd(), process.env.JSON_DB_PATH)
  : null;
// Keep the old default .env path working after moving the store under backend/.
const configuredPathIsLegacyDefault = configuredJsonDbPath &&
  path.relative(configuredJsonDbPath, legacyJsonDbPath) === '';

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 3000,
  dbDriver: process.env.DB_DRIVER || 'json',
  bootstrapAdminEmail: process.env.BOOTSTRAP_ADMIN_EMAIL || '',
  bootstrapAdminPassword: process.env.BOOTSTRAP_ADMIN_PASSWORD || '',
  bootstrapAdminName: process.env.BOOTSTRAP_ADMIN_NAME || 'ผู้ดูแลระบบ',
  bootstrapAdminDepartment: process.env.BOOTSTRAP_ADMIN_DEPARTMENT || 'ผู้ดูแลระบบ',
  jsonDbPath: configuredJsonDbPath &&
    (!configuredPathIsLegacyDefault || fs.existsSync(configuredJsonDbPath))
    ? configuredJsonDbPath
    : backendJsonDbPath,
  sql: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    database: process.env.DB_NAME || 'evaluation_audit_db',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || ''
  }
};

module.exports = env;
