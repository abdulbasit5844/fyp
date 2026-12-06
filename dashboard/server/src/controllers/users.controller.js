const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { Account, Device, Driver, Contact, Settings, Event, Alert, Command } = require('../models');
const ApiError = require('../utils/ApiError');
const { contains, paging, pageResult, isId } = require('../utils/query');
const presenters = require('../services/presenters');
const commands = require('../services/commandService');
const audit = require('../services/audit');
const live = require('../services/live');

const DAY = 24 * 60 * 60 * 1000;

// Accounts the dashboard shows the vehicles of: an owner's own, or for a
// family member / guest, their owner's.
// (a.owner may be populated: always an id.)
const vehicleOwner = (a) => (['family', 'guest'].includes(a.role) && a.owner ? a.owner._id || a.owner : a._id);

async function risk(ownerIds, since) {
  const rows = await Event.aggregate([
    { $match: { owner: { $in: ownerIds }, detectedAt: { $gte: since } } },
    { $group: {
      _id: { owner: '$owner', eventType: '$eventType', severity: '$severity' },
      n: { $sum: 1 },
      escalated: { $sum: { $cond: [{ $ifNull: ['$escalatedAt', false] }, 1, 0] } },
    } },
  ]);
  const byOwner = new Map();
  for (const r of rows) {
    const k = String(r._id.owner);
    if (!byOwner.has(k)) byOwner.set(k, []);
    byOwner.get(k).push({ eventType: r._id.eventType, severity: r._id.severity, n: r.n, escalated: r.escalated });
  }
  return byOwner;
}

function statusFilter(status) {
  if (status === 'suspended') return { suspended: true, pendingDelete: false };
  if (status === 'active') return { suspended: false, pendingDelete: false };
  if (status === 'deleting') return { pendingDelete: true };
  return {};
}

async function list(req, res) {
  const q = req.query;
  const filter = { ...statusFilter(q.status) };
  const text = contains(q.q);
  if (text) filter.$or = [{ email: text }, { name: text }];
  if (['owner', 'family', 'guest'].includes(q.role)) filter.role = q.role;
  if (isId(q.site)) filter['links.site'] = q.site;

  const p = paging(q);
  const sort = { name: { name: 1 }, email: { email: 1 }, login: { lastLoginAt: -1 } }[q.sort] || { joinedAt: -1 };
  const [accounts, total] = await Promise.all([
    Account.find(filter).sort({ ...sort, _id: 1 }).skip(p.skip).limit(p.limit).populate('owner', 'name email').lean(),
    Account.countDocuments(filter),
  ]);

  const owners = accounts.map(vehicleOwner);
  const since = new Date(Date.now() - 30 * DAY);
  const [devices, events, risks] = await Promise.all([
    Device.find({ owner: { $in: owners } }).populate('site', 'siteId name lastSyncAt').lean(),
    Event.aggregate([
      { $match: { owner: { $in: owners }, detectedAt: { $gte: since } } },
      { $group: { _id: '$owner', n: { $sum: 1 }, critical: { $sum: { $cond: [{ $eq: ['$severity', 'critical'] }, 1, 0] } } } },
    ]),
    risk(owners, since),
  ]);
  const eventsBy = new Map(events.map((e) => [String(e._id), e]));

  const items = accounts.map((a) => {
    const owner = String(vehicleOwner(a));
    const own = devices.filter((d) => String(d.owner) === owner).map(presenters.device);
    return {
      id: String(a._id),
      email: a.email,
      name: a.name,
      role: a.role,
      owner: a.owner && { id: String(a.owner._id), name: a.owner.name, email: a.owner.email },
      suspended: a.suspended,
      pendingDelete: a.pendingDelete,
      units: a.links.length,
      appDisabled: a.links.some((l) => l.isActive === false),
      devices: own.length,
      devicesOnline: own.filter((d) => d.online).length,
      events30d: eventsBy.get(owner)?.n || 0,
      critical30d: eventsBy.get(owner)?.critical || 0,
      risk: presenters.riskScore(risks.get(owner) || [], { vehicles: own.length, days: 30 }),
      lastLoginAt: a.lastLoginAt,
      joinedAt: a.joinedAt || a.createdAt,
    };
  });
  res.json(pageResult(items, total, p));
}

async function loadAccount(id) {
  if (!isId(id)) throw ApiError.notFound('User not found');
  const a = await Account.findById(id);
  if (!a) throw ApiError.notFound('User not found');
  return a;
}

async function get(req, res) {
  const a = await loadAccount(req.params.id);
  await a.populate([{ path: 'owner', select: 'name email' }, { path: 'links.site', select: 'siteId name lastSyncAt' }]);
  const ownerId = vehicleOwner(a);
  const since = new Date(Date.now() - 30 * DAY);

  const [devices, drivers, contacts, settings, family, recent, byType, daily, totals, alerts, pending, risks] = await Promise.all([
    Device.find({ owner: ownerId }).populate('site', 'siteId name lastSyncAt').sort({ remoteCreatedAt: 1 }),
    Driver.find({ owner: ownerId }).select('+photo').sort({ isPrimary: -1, displayName: 1 }).lean(),
    Contact.find({ owner: ownerId }).sort({ priority: 1 }).lean(),
    Settings.find({ owner: ownerId }).populate('site', 'siteId name').lean(),
    Account.find({ owner: a._id }).select('name email role suspended').lean(),
    Event.find({ owner: ownerId }).sort({ detectedAt: -1 }).limit(10).populate('device', 'name deviceId').lean(),
    Event.aggregate([{ $match: { owner: ownerId, detectedAt: { $gte: since } } }, { $group: { _id: '$eventType', n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    Event.aggregate([
      { $match: { owner: ownerId, detectedAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$detectedAt', timezone: require('../config').timeZone } }, n: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Event.aggregate([
      { $match: { owner: ownerId } },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        critical: { $sum: { $cond: [{ $eq: ['$severity', 'critical'] }, 1, 0] } },
        escalated: { $sum: { $cond: [{ $ifNull: ['$escalatedAt', false] }, 1, 0] } },
        acknowledged: { $sum: { $cond: [{ $ifNull: ['$acknowledgedAt', false] }, 1, 0] } },
        falseAlarms: { $sum: { $cond: [{ $eq: ['$review.verdict', 'false_alarm'] }, 1, 0] } },
        first: { $min: '$detectedAt' },
        last: { $max: '$detectedAt' },
      } },
    ]),
    Alert.aggregate([{ $match: { owner: ownerId } }, { $group: { _id: '$deliveryStatus', n: { $sum: 1 } } }]),
    Command.find({ account: a._id, status: { $in: ['pending', 'sent'] } }).sort({ createdAt: -1 }).lean(),
    risk([ownerId], since),
  ]);

  const json = a.toJSON();
  res.json({
    ...json,
    links: a.links.map((l) => ({
      site: l.site && { id: String(l.site._id), siteId: l.site.siteId, name: l.site.name, online: presenters.siteOnline(l.site) },
      role: l.role, isActive: l.isActive, suspended: l.suspended, lastLoginAt: l.lastLoginAt, createdAt: l.createdAt,
    })),
    vehiclesVia: String(ownerId) === String(a._id) ? null : a.owner,
    devices: devices.map(presenters.device),
    drivers: drivers.map(({ _id, __v, ...d }) => ({ ...d, id: String(_id) })),
    contacts: contacts.map(({ _id, __v, ...c }) => ({ ...c, id: String(_id) })),
    settings: settings.map((s) => ({ id: String(s._id), site: s.site, values: s.values, revision: s.revision })),
    family: family.map(({ _id, ...f }) => ({ ...f, id: String(_id) })),
    stats: {
      ...(totals[0] || { total: 0, critical: 0, escalated: 0, acknowledged: 0, falseAlarms: 0 }),
      _id: undefined,
      byType: byType.map((t) => ({ type: t._id, n: t.n })),
      daily: daily.map((d) => ({ day: d._id, n: d.n })),
      alerts: Object.fromEntries(alerts.map((x) => [x._id || 'unknown', x.n])),
      risk: presenters.riskScore(risks.get(String(ownerId)) || [], { vehicles: devices.length, days: 30 }),
    },
    recentEvents: recent.map(({ _id, __v, photo, ...e }) => ({ ...e, id: String(_id), device: e.device && { id: String(e.device._id), name: e.device.name, deviceId: e.device.deviceId } })),
    pendingCommands: pending.map(({ _id, ...c }) => ({ ...c, id: String(_id) })),
  });
}

async function suspend(req, res) {
  const a = await loadAccount(req.params.id);
  if (a.pendingDelete) throw ApiError.conflict('This account is being deleted');
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  a.suspended = true;
  a.suspendedAt = new Date();
  a.suspendReason = reason;
  await a.save();
  await commands.forAccount(req, a, 'suspend_user', { reason }, `Suspend ${a.email}`);
  audit(req, 'user.suspend', { targetType: 'user', targetId: a.id, summary: `Suspended ${a.email}${reason ? `: ${reason}` : ''}` });
  live.broadcast('change', { kind: 'user', id: a.id });
  res.json(a);
}

async function unsuspend(req, res) {
  const a = await loadAccount(req.params.id);
  if (a.pendingDelete) throw ApiError.conflict('This account is being deleted');
  a.suspended = false;
  a.suspendedAt = null;
  a.suspendReason = '';
  await a.save();
  await commands.forAccount(req, a, 'unsuspend_user', {}, `Re-enable ${a.email}`);
  audit(req, 'user.unsuspend', { targetType: 'user', targetId: a.id, summary: `Re-enabled ${a.email}` });
  live.broadcast('change', { kind: 'user', id: a.id });
  res.json(a);
}

// Easy to read out or type: no 0/O, 1/l/I.
function temporaryPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

// The new password is made here and only its hash goes to the units; the
// admin passes it on to the user.
async function resetPassword(req, res) {
  const a = await loadAccount(req.params.id);
  if (a.pendingDelete) throw ApiError.conflict('This account is being deleted');
  const password = temporaryPassword();
  const passwordHash = await bcrypt.hash(password, 12);
  await commands.forAccount(req, a, 'reset_password', { passwordHash }, `Reset the password of ${a.email}`);
  audit(req, 'user.reset_password', { targetType: 'user', targetId: a.id, summary: `Reset the password of ${a.email}` });
  res.json({ temporaryPassword: password, units: a.links.length });
}

async function remove(req, res) {
  const a = await loadAccount(req.params.id);
  if (String(req.body?.confirm || '').toLowerCase() !== a.email) {
    throw ApiError.badRequest('Type the account email to confirm');
  }
  a.pendingDelete = true;
  a.deleteRequestedAt = new Date();
  await a.save();
  await commands.forAccount(req, a, 'delete_user', {}, `Delete ${a.email} and their data`);
  audit(req, 'user.delete', { targetType: 'user', targetId: a.id, summary: `Deleted ${a.email}` });
  live.broadcast('change', { kind: 'user', id: a.id });
  res.status(202).json({ message: 'The account will be deleted on each vehicle unit at its next sync', units: a.links.length });
}

module.exports = { list, get, suspend, unsuspend, resetPassword, remove, vehicleOwner, risk };
