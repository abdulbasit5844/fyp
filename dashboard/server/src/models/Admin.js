const crypto = require('crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const toJSON = require('./plugins/toJSON');

// A person who signs in to the dashboard. Separate from app accounts.
const adminSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String, required: true, unique: true, lowercase: true, trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Invalid email address'],
    },
    passwordHash: { type: String, required: true, select: false, private: true },
    // admin: everything; viewer: can look but not change anything.
    role: { type: String, enum: ['admin', 'viewer'], default: 'admin' },
    failedLogins: { type: Number, default: 0, select: false, private: true },
    lockUntil: { type: Date, default: null, select: false, private: true },
    lastLoginAt: Date,
    // Goes up with every new password, which signs out all older sessions.
    sessionVersion: { type: Number, default: 0, private: true },
    // One-time code for "Forgot password?" (only its hash is kept).
    recoveryHash: { type: String, select: false, private: true },
    recoveryCreatedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

adminSchema.plugin(toJSON);

adminSchema.methods.setPassword = async function setPassword(plain) {
  if (typeof plain !== 'string' || plain.length < 10) throw new Error('Password must be at least 10 characters');
  this.passwordHash = await bcrypt.hash(plain, 12);
  this.sessionVersion = (this.sessionVersion || 0) + 1;
};
adminSchema.methods.checkPassword = function checkPassword(plain) {
  return bcrypt.compare(String(plain), this.passwordHash);
};

// The code is 100 random bits, so a fast hash is enough. Typed by hand from
// paper: case, spaces and dashes do not matter, and look-alikes are accepted.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base 32
adminSchema.statics.hashRecoveryCode = function hashRecoveryCode(code) {
  const clean = String(code).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return crypto.createHash('sha256').update(clean).digest('hex');
};
adminSchema.methods.newRecoveryCode = function newRecoveryCode() {
  const code = Array.from(crypto.randomBytes(20), (b) => ALPHABET[b % 32]).join('').match(/.{5}/g).join('-');
  this.recoveryHash = this.constructor.hashRecoveryCode(code);
  this.recoveryCreatedAt = new Date();
  return code;
};
adminSchema.methods.clearRecoveryCode = function clearRecoveryCode() {
  this.recoveryHash = null;
  this.recoveryCreatedAt = null;
};

module.exports = mongoose.model('Admin', adminSchema);
