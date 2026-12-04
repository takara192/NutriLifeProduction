const mysql = require('mysql2/promise');
const { readFileSync } = require('node:fs');

const hasDatabaseConfig = Boolean(process.env.DB_HOST && process.env.DB_NAME && process.env.DB_USER);
if (!hasDatabaseConfig && (process.env.ACCOUNT_API_URL || process.env.NODE_ENV === 'production')) {
  throw new Error('The integrated nutrition service requires MySQL configuration.');
}
const useTls = process.env.DB_SSL === undefined ? process.env.NODE_ENV === 'production' : process.env.DB_SSL === 'true';
if (process.env.DB_SSL !== undefined && !['true', 'false'].includes(process.env.DB_SSL)) {
  throw new Error('DB_SSL must be true or false.');
}
if (process.env.NODE_ENV === 'production' && !useTls) {
  throw new Error('Production MySQL connections require TLS and certificate verification.');
}
const pool = hasDatabaseConfig ? mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD || '',
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL_SIZE || 5),
  decimalNumbers: true,
  dateStrings: true,
  ...(useTls ? { ssl: { rejectUnauthorized: true, verifyIdentity: true,
    ...(process.env.DB_SSL_CA_FILE ? { ca: readFileSync(process.env.DB_SSL_CA_FILE, 'utf8') } : {}),
  } } : {}),
}) : null;

module.exports = pool;
