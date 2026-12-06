require('dotenv').config();
const path = require('path');

const env = process.env.NODE_ENV || 'development';

const config = {
  env,
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dms_admin',
  jwtSecret: process.env.JWT_SECRET,
  sessionTtlSec: 12 * 60 * 60, // an admin signs in again after 12 h
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  timeZone: process.env.TZ_NAME || 'Asia/Karachi',
  // A unit counts as online while it has synced within this window (it syncs every 30 s).
  onlineWindowMs: 90 * 1000,
  // A command the unit took but did not confirm is offered again after this.
  commandRetryMs: 2 * 60 * 1000,
  commandMaxAttempts: 5,
  syncBodyLimit: '30mb', // events carry the driver photo
  publicDir: process.env.PUBLIC_DIR || path.join(__dirname, '..', '..', 'public'),
};

if (!config.jwtSecret || config.jwtSecret === 'change-me') {
  if (env === 'production') throw new Error('JWT_SECRET must be set in production');
  config.jwtSecret = 'dev-only-dashboard-secret';
}

module.exports = config;
