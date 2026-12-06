// IPv4 first: with a private IPv6 address on the Pi, Node tries a service's
// IPv6 address first and times out on networks with no IPv6 internet (ntfy,
// WhatsApp and email all failed with "fetch failed").
require('dns').setDefaultResultOrder('ipv4first');

const fs = require('fs');
const http = require('http');
const https = require('https');
const mongoose = require('mongoose');
const config = require('./config');
const connectDB = require('./config/db');
const createApp = require('./app');
const wsHub = require('./realtime/wsHub');
const bridge = require('./realtime/mqttBridge');
const whatsapp = require('./services/whatsappService');
const notify = require('./services/notificationService');
const networkLocation = require('./services/networkLocation');
const dashboardSync = require('./services/dashboardSync');

async function main() {
  await connectDB();
  const app = createApp();

  const useTls = config.tls.cert && config.tls.key;
  const server = useTls
    ? https.createServer({ cert: fs.readFileSync(config.tls.cert), key: fs.readFileSync(config.tls.key) }, app)
    : http.createServer(app);

  wsHub.attach(server);
  bridge.connect();
  whatsapp.init();
  notify.startRetryWorker(); // escalation messages that waited for the internet
  networkLocation.start(); // Wi-Fi / IP location while there is no GPS module
  dashboardSync.start(); // central admin dashboard, when DASHBOARD_URL / DASHBOARD_SYNC_KEY are set

  server.listen(config.port, () => {
    console.log(`[server] ${useTls ? 'https' : 'http'}://0.0.0.0:${config.port} (${config.env})`);
  });

  const shutdown = async () => {
    console.log('[server] shutting down');
    server.close();
    notify.stopRetryWorker();
    networkLocation.stop();
    dashboardSync.stop();
    await bridge.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[server] failed to start:', err);
  process.exit(1);
});
