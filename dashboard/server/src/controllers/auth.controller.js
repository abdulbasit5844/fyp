const { Admin } = require('../models');
const ApiError = require('../utils/ApiError');
const { setSession, clearSession } = require('../middleware/auth');
const audit = require('../services/audit');

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

async function login(req, res) {
  const { email, password } = req.body || {};
  if (!email || !password) throw ApiError.badRequest('Enter your email and password');
  const admin = await Admin.findOne({ email: String(email).toLowerCase().trim() }).select('+passwordHash +failedLogins +lockUntil');
  if (admin?.lockUntil && admin.lockUntil > Date.now()) {
    const mins = Math.ceil((admin.lockUntil - Date.now()) / 60000);
    throw ApiError.locked(`Too many failed attempts. Try again in ${mins} min.`);
  }
  if (!admin || !(await admin.checkPassword(password))) {
    if (admin) {
      admin.failedLogins += 1;
      if (admin.failedLogins >= MAX_FAILS) {
        admin.lockUntil = new Date(Date.now() + LOCK_MS);
        admin.failedLogins = 0;
      }
      await admin.save();
    }
    throw ApiError.unauthorized('Wrong email or password');
  }
  admin.failedLogins = 0;
  admin.lockUntil = null;
  admin.lastLoginAt = new Date();
  await admin.save();
  setSession(res, admin);
  req.admin = admin;
  audit(req, 'admin.login', { targetType: 'admin', targetId: admin.id, summary: `${admin.email} signed in` });
  res.json({ admin });
}

function logout(req, res) {
  clearSession(res);
  res.status(204).end();
}

function me(req, res) {
  res.json({ admin: req.admin });
}

async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body || {};
  const admin = await Admin.findById(req.admin._id).select('+passwordHash');
  if (!(await admin.checkPassword(currentPassword || ''))) throw ApiError.badRequest('Your current password is wrong');
  try {
    await admin.setPassword(newPassword);
  } catch (e) {
    throw ApiError.badRequest(e.message);
  }
  await admin.save();
  setSession(res, admin); // this browser stays signed in, all others are signed out
  audit(req, 'admin.password', { targetType: 'admin', targetId: admin.id, summary: 'Changed own password' });
  res.json({ message: 'Password changed' });
}

// A code to keep somewhere safe, for "Forgot password?". Replaces any earlier one.
async function createRecoveryCode(req, res) {
  const admin = await Admin.findById(req.admin._id).select('+passwordHash');
  if (!(await admin.checkPassword(req.body?.currentPassword || ''))) throw ApiError.badRequest('Your current password is wrong');
  const code = admin.newRecoveryCode();
  await admin.save();
  audit(req, 'admin.recovery', { targetType: 'admin', targetId: admin.id, summary: 'Created a recovery code' });
  res.status(201).json({ code, admin });
}

// "Forgot password?": email and recovery code instead of the old password.
async function resetPassword(req, res) {
  const { email, code, newPassword } = req.body || {};
  if (!email || !code) throw ApiError.badRequest('Enter your email and recovery code');
  // Checked before the code, so a password that is too short does not use the code up.
  if (typeof newPassword !== 'string' || newPassword.length < 10) throw ApiError.badRequest('Password must be at least 10 characters');
  // Found and used up in one step: a code works once, even for two requests at the same time.
  const admin = await Admin.findOneAndUpdate(
    { email: String(email).toLowerCase().trim(), recoveryHash: Admin.hashRecoveryCode(code) },
    { $unset: { recoveryHash: 1 }, $set: { recoveryCreatedAt: null } },
    { new: true }
  );
  if (!admin) throw ApiError.badRequest('Wrong email or recovery code');
  await admin.setPassword(newPassword);
  admin.failedLogins = 0;
  admin.lockUntil = null;
  await admin.save();
  req.admin = admin;
  audit(req, 'admin.password', { targetType: 'admin', targetId: admin.id, summary: `${admin.email} reset their password with a recovery code` });
  res.json({ message: 'Password changed' });
}

module.exports = { login, logout, me, changePassword, createRecoveryCode, resetPassword };
