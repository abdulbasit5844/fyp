const crypto = require('crypto');
const { Admin, AuditLog, Command } = require('../models');
const ApiError = require('../utils/ApiError');
const { paging, pageResult } = require('../utils/query');
const audit = require('../services/audit');

async function list(req, res) {
  res.json(await Admin.find().sort({ createdAt: 1 }));
}

// A new admin gets a generated password to change after signing in.
async function create(req, res) {
  const { name, email, role } = req.body || {};
  if (!name || !email) throw ApiError.badRequest('Name and email are required');
  const password = crypto.randomBytes(9).toString('base64url');
  const admin = new Admin({ name, email, role: role === 'viewer' ? 'viewer' : 'admin' });
  await admin.setPassword(password);
  await admin.save();
  audit(req, 'admin.create', { targetType: 'admin', targetId: admin.id, summary: `Added ${admin.role} ${admin.email}` });
  res.status(201).json({ admin, password });
}

// Another admin forgot their password: a new generated one, shown once. Their
// sessions end and their recovery code stops working.
async function resetPassword(req, res) {
  if (String(req.admin._id) === req.params.id) throw ApiError.badRequest('Change your own password under My account');
  const admin = await Admin.findById(req.params.id).catch(() => null);
  if (!admin) throw ApiError.notFound('Admin not found');
  const password = crypto.randomBytes(9).toString('base64url');
  await admin.setPassword(password);
  admin.failedLogins = 0;
  admin.lockUntil = null;
  admin.clearRecoveryCode();
  await admin.save();
  audit(req, 'admin.reset', { targetType: 'admin', targetId: admin.id, summary: `Reset the password of ${admin.email}` });
  res.json({ admin, password });
}

async function remove(req, res) {
  if (String(req.admin._id) === req.params.id) throw ApiError.badRequest('You cannot remove yourself');
  const admin = await Admin.findById(req.params.id).catch(() => null);
  if (!admin) throw ApiError.notFound('Admin not found');
  if (admin.role === 'admin' && (await Admin.countDocuments({ role: 'admin' })) <= 1) {
    throw ApiError.conflict('The last admin cannot be removed');
  }
  await admin.deleteOne();
  audit(req, 'admin.remove', { targetType: 'admin', targetId: admin.id, summary: `Removed ${admin.email}` });
  res.status(204).end();
}

async function auditLog(req, res) {
  const p = paging(req.query, { defaultLimit: 40 });
  const [items, total] = await Promise.all([
    AuditLog.find().sort({ createdAt: -1 }).skip(p.skip).limit(p.limit),
    AuditLog.countDocuments(),
  ]);
  res.json(pageResult(items, total, p));
}

async function commands(req, res) {
  const q = req.query;
  const f = {};
  if (q.status === 'open') f.status = { $in: ['pending', 'sent'] };
  else if (['pending', 'sent', 'done', 'failed', 'cancelled'].includes(q.status)) f.status = q.status;
  const p = paging(q, { defaultLimit: 40 });
  const [rows, total] = await Promise.all([
    Command.find(f).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).populate('site', 'siteId name').lean(),
    Command.countDocuments(f),
  ]);
  // Never send a password hash to the browser.
  const items = rows.map(({ _id, __v, payload, ...c }) => ({
    ...c,
    id: String(_id),
    site: c.site && { id: String(c.site._id), siteId: c.site.siteId, name: c.site.name },
  }));
  res.json(pageResult(items, total, p));
}

async function cancelCommand(req, res) {
  const cmd = await Command.findOne({ _id: req.params.id, status: 'pending' }).catch(() => null);
  if (!cmd) throw ApiError.conflict('Only a command the unit has not picked up yet can be cancelled');
  cmd.status = 'cancelled';
  cmd.doneAt = new Date();
  cmd.error = `Cancelled by ${req.admin.name}`;
  await cmd.save();
  audit(req, 'command.cancel', { targetType: 'command', targetId: cmd.id, summary: `Cancelled: ${cmd.summary}` });
  res.json({ ok: true });
}

module.exports = { list, create, resetPassword, remove, auditLog, commands, cancelCommand };
