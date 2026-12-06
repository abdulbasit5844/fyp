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
  },
  { timestamps: true }
);

adminSchema.plugin(toJSON);

adminSchema.methods.setPassword = async function setPassword(plain) {
  if (typeof plain !== 'string' || plain.length < 10) throw new Error('Password must be at least 10 characters');
  this.passwordHash = await bcrypt.hash(plain, 12);
};
adminSchema.methods.checkPassword = function checkPassword(plain) {
  return bcrypt.compare(String(plain), this.passwordHash);
};

module.exports = mongoose.model('Admin', adminSchema);
