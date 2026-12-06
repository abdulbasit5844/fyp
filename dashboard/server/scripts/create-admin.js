// Creates a dashboard admin (or gives an existing one a new password) and
// prints the generated password once.
//   npm run create-admin -- admin@example.com "Admin Name"
const crypto = require('crypto');
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const { Admin } = require('../src/models');

(async () => {
  const [email, ...nameParts] = process.argv.slice(2);
  if (!email) {
    console.error('Usage: npm run create-admin -- <email> [name]');
    process.exit(1);
  }
  await connectDB();
  const password = crypto.randomBytes(12).toString('base64url');
  let admin = await Admin.findOne({ email: email.toLowerCase() });
  const existed = Boolean(admin);
  if (!admin) admin = new Admin({ email, name: nameParts.join(' ') || 'Administrator', role: 'admin' });
  await admin.setPassword(password);
  admin.lockUntil = null;
  await admin.save();
  console.log(`${existed ? 'New password for' : 'Created admin'} ${admin.email}`);
  console.log(`Password: ${password}`);
  await mongoose.disconnect();
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
