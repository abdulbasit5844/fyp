// Registers a vehicle unit (Pi backend) and prints its sync key, for the
// unit's backend/.env: DASHBOARD_URL and DASHBOARD_SYNC_KEY.
//   npm run create-unit -- pi-vision-01 "Muneeb's car"
//   npm run create-unit -- pi-vision-01 --rotate     (new key for an existing unit)
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const { Site } = require('../src/models');
const { newSiteKey } = require('../src/middleware/auth');

(async () => {
  const args = process.argv.slice(2);
  const rotate = args.includes('--rotate');
  const [siteId, ...nameParts] = args.filter((a) => a !== '--rotate');
  if (!siteId) {
    console.error('Usage: npm run create-unit -- <unit-id> [name] [--rotate]');
    process.exit(1);
  }
  await connectDB();
  let site = await Site.findOne({ siteId });
  if (site && !rotate) {
    console.error(`Unit ${siteId} already exists. Add --rotate for a new key.`);
    process.exit(1);
  }
  const { key, keyHash, keyHint } = newSiteKey(siteId);
  if (!site) site = new Site({ siteId, name: nameParts.join(' ') });
  site.keyHash = keyHash;
  site.keyHint = keyHint;
  await site.save();
  console.log(`DASHBOARD_SYNC_KEY=${key}`);
  await mongoose.disconnect();
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
