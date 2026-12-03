// Sets a new password for an account, for an owner who forgot theirs (owners
// have nobody above them in the app). Run on the Pi, in ~/dms/backend:
//   npm run reset-password -- someone@example.com
// It prints a new random password, unlocks the account and signs out its other devices.
require('dotenv').config();
const crypto = require('crypto');
const mongoose = require('mongoose');
const config = require('../src/config');
const { User } = require('../src/models');

(async () => {
  const email = String(process.argv[2] || '').toLowerCase().trim();
  if (!email) {
    console.error('Usage: npm run reset-password -- someone@example.com [new-password]');
    process.exit(2);
  }
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
  const user = await User.findOne({ email }).select('+passwordHash +refreshTokens +failedLoginAttempts +lockUntil');
  if (!user) {
    console.error(`No account with the email ${email}`);
    process.exit(1);
  }
  // Letters and digits that cannot be confused with each other (no 0/O, 1/l/I).
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const password = process.argv[3] || `Dms-${Array.from(crypto.randomBytes(10), (b) => alphabet[b % alphabet.length]).join('')}`;
  await user.setPassword(password);
  user.refreshTokens = [];
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();
  console.log(`New password for ${user.email} (${user.role}): ${password}`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
