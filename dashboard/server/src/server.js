require('dns').setDefaultResultOrder('ipv4first');

const mongoose = require('mongoose');
const config = require('./config');
const connectDB = require('./config/db');
const createApp = require('./app');

async function main() {
  await connectDB();
  await mongoose.syncIndexes();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[dashboard] http://0.0.0.0:${config.port} (${config.env})`);
  });
  const shutdown = async () => {
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[dashboard] failed to start:', err);
  process.exit(1);
});
