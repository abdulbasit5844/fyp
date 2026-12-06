require('dotenv').config();

const env = process.env.NODE_ENV || 'development';

const config = {
  env,
  port: Number(process.env.PORT) || 3000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dms',
  mqttUrl: process.env.MQTT_URL || 'mqtt://127.0.0.1:1883',
  rtspPort: Number(process.env.RTSP_PORT) || 8554, // MediaMTX on the Pi (live view)
  jwt: {
    secret: process.env.JWT_SECRET,
    accessTtl: '24h', // FR5.2
    refreshTtlMs: 7 * 24 * 60 * 60 * 1000, // FR5.3
  },
  clipsDir: process.env.CLIPS_DIR || '/var/lib/dms/clips',
  tls: { cert: process.env.TLS_CERT, key: process.env.TLS_KEY },
  firebaseServiceAccount: process.env.FIREBASE_SERVICE_ACCOUNT,
  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID,
    authToken: process.env.TWILIO_AUTH_TOKEN,
    from: process.env.TWILIO_FROM,
  },
  // WhatsApp via a linked account (QR code in the app). Off in tests.
  whatsapp: {
    enabled: process.env.WHATSAPP !== 'off' && env !== 'test',
    authDir: process.env.WHATSAPP_AUTH_DIR || require('path').join(__dirname, '..', '..', 'whatsapp-auth'),
  },
  // Phone notifications through the free ntfy app (works on a free Apple
  // account, rings with the screen off). Each owner gets a private random topic.
  ntfy: {
    url: (process.env.NTFY_URL || 'https://ntfy.sh').replace(/\/+$/, ''),
    enabled: process.env.NTFY !== 'off' && env !== 'test',
  },
  // Approximate location from nearby Wi-Fi networks / the IP address when there
  // is no GPS fix. Google's API is used when a key is set, else the free BeaconDB.
  geolocation: {
    enabled: process.env.GEOLOCATION !== 'off' && env !== 'test',
    googleKey: process.env.GOOGLE_GEOLOCATION_API_KEY,
  },
  // Central admin dashboard: this unit pushes its records there and picks up
  // admin commands (suspend an account, rename a car, ...). Off without both.
  dashboard: {
    url: (process.env.DASHBOARD_URL || '').replace(/\/+$/, ''),
    key: process.env.DASHBOARD_SYNC_KEY || '',
    intervalMs: Number(process.env.DASHBOARD_SYNC_INTERVAL_MS) || 30000,
  },
  // Gmail by default; EMAIL_PASS is a Google app password, not the account password.
  email: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT) || 465,
  },
};

if (!config.jwt.secret || config.jwt.secret === 'change-me') {
  if (env === 'production') throw new Error('JWT_SECRET must be set in production');
  config.jwt.secret = 'dev-only-secret';
}

config.dashboard.enabled = Boolean(config.dashboard.url && config.dashboard.key) && env !== 'test';

module.exports = config;
