const { Device, Account, Settings, Event, Driver, Command, Site } = require('../models');
const ApiError = require('../utils/ApiError');
const config = require('../config');
const { contains, paging, pageResult, isId } = require('../utils/query');
const presenters = require('../services/presenters');
const commands = require('../services/commandService');
const audit = require('../services/audit');
const live = require('../services/live');

const DAY = 24 * 60 * 60 * 1000;

async function list(req, res) {
  const q = req.query;
  const filter = {};
  const text = contains(q.q);
  if (text) {
    const owners = await Account.find({ $or: [{ email: text }, { name: text }] }).select('_id').limit(500);
    filter.$or = [{ deviceId: text }, { name: text }, { owner: { $in: owners.map((o) => o._id) } }];
  }
  if (['safe', 'warning', 'critical'].includes(q.state)) filter.currentState = q.state;
  if (isId(q.owner)) filter.owner = q.owner;
  if (isId(q.site)) filter.site = q.site;
  if (q.status === 'online' || q.status === 'offline') {
    const fresh = await Site.find({ lastSyncAt: { $gte: new Date(Date.now() - config.onlineWindowMs) } }).select('_id');
    const ids = fresh.map((s) => s._id);
    if (q.status === 'online') Object.assign(filter, { online: true, site: isId(q.site) ? q.site : { $in: ids } });
    else filter.$and = [{ $or: [{ online: { $ne: true } }, { site: { $nin: ids } }] }];
  }
  const p = paging(q, { defaultLimit: 24 });
  const [devices, total] = await Promise.all([
    Device.find(filter).sort({ name: 1, _id: 1 }).skip(p.skip).limit(p.limit)
      .populate('site', 'siteId name lastSyncAt').populate('owner', 'name email suspended'),
    Device.countDocuments(filter),
  ]);
  const since = new Date(Date.now() - 7 * DAY);
  const counts = await Event.aggregate([
    { $match: { device: { $in: devices.map((d) => d._id) }, detectedAt: { $gte: since } } },
    { $group: { _id: '$device', n: { $sum: 1 }, last: { $max: '$detectedAt' } } },
  ]);
  const by = new Map(counts.map((c) => [String(c._id), c]));
  const items = devices.map((d) => ({
    ...presenters.device(d),
    owner: d.owner && { id: d.owner.id, name: d.owner.name, email: d.owner.email, suspended: d.owner.suspended },
    events7d: by.get(d.id)?.n || 0,
    lastEventAt: by.get(d.id)?.last || null,
  }));
  res.json(pageResult(items, total, p));
}

async function loadDevice(id) {
  if (!isId(id)) throw ApiError.notFound('Vehicle unit not found');
  const d = await Device.findById(id).populate('site', 'siteId name lastSyncAt').populate('owner', 'name email suspended');
  if (!d) throw ApiError.notFound('Vehicle unit not found');
  return d;
}

async function get(req, res) {
  const d = await loadDevice(req.params.id);
  const since = new Date(Date.now() - 30 * DAY);
  const ownerFilter = { site: d.site._id, ownerRemoteId: d.ownerRemoteId };
  const [settings, drivers, recent, byType, daily, pending] = await Promise.all([
    Settings.findOne(ownerFilter).lean(),
    Driver.find(ownerFilter).sort({ isPrimary: -1, displayName: 1 }).lean(),
    Event.find({ device: d._id }).sort({ detectedAt: -1 }).limit(15).lean(),
    Event.aggregate([{ $match: { device: d._id, detectedAt: { $gte: since } } }, { $group: { _id: '$eventType', n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    Event.aggregate([
      { $match: { device: d._id, detectedAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$detectedAt', timezone: config.timeZone } }, n: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Command.find({ device: d._id, status: { $in: ['pending', 'sent'] } }).sort({ createdAt: -1 }).lean(),
  ]);
  res.json({
    ...presenters.device(d),
    owner: d.owner && { id: d.owner.id, name: d.owner.name, email: d.owner.email, suspended: d.owner.suspended },
    settings: settings ? { values: settings.values, revision: settings.revision } : null,
    drivers: drivers.map(({ _id, __v, ...x }) => ({ ...x, id: String(_id) })),
    recentEvents: recent.map(({ _id, __v, photo, ...e }) => ({ ...e, id: String(_id) })),
    stats: { byType: byType.map((t) => ({ type: t._id, n: t.n })), daily: daily.map((x) => ({ day: x._id, n: x.n })) },
    pendingCommands: pending.map(({ _id, ...c }) => ({ ...c, id: String(_id) })),
  });
}

async function rename(req, res) {
  const d = await loadDevice(req.params.id);
  const name = String(req.body?.name || '').trim();
  if (!name || name.length > 60) throw ApiError.badRequest('Name must be 1 to 60 characters');
  d.name = name;
  await d.save();
  await commands.forDevice(req, d, 'rename_device', { name }, `Rename ${d.deviceId} to "${name}"`);
  audit(req, 'device.rename', { targetType: 'device', targetId: d.id, summary: `Renamed ${d.deviceId} to "${name}"` });
  live.broadcast('change', { kind: 'device', id: d.id });
  res.json(presenters.device(d));
}

async function setDetection(req, res) {
  const d = await loadDevice(req.params.id);
  if (typeof req.body?.enabled !== 'boolean') throw ApiError.badRequest('enabled must be true or false');
  const enabled = req.body.enabled;
  if (enabled && !presenters.device(d).online) throw ApiError.conflict('The vehicle unit is offline');
  await commands.forDevice(req, d, 'set_detection', { enabled }, `${enabled ? 'Start' : 'Stop'} detection on ${d.deviceId}`);
  audit(req, 'device.detection', { targetType: 'device', targetId: d.id, summary: `${enabled ? 'Started' : 'Stopped'} detection on ${d.deviceId}` });
  res.status(202).json({ message: 'Sent to the vehicle unit', enabled });
}

// The same limits the units apply (backend/src/models/constants.js).
const SETTINGS_RULES = {
  earThreshold: { min: 0.2, max: 0.3 },
  earSustainSec: { min: 1, max: 10 },
  headPoseThresholdDeg: { min: 20, max: 45 },
  headPitchThresholdDeg: { min: 20, max: 45 },
  headPoseSustainSec: { min: 1, max: 10 },
  emotionSustainSec: { min: 1, max: 10 },
  ackWindowSec: { min: 5, max: 30 },
  alertSensitivity: { min: 1, max: 5 },
  videoRecordingEnabled: 'boolean',
};
const NOTIFY_KEYS = ['push', 'sound', 'smsFallback', 'whatsapp', 'escalationPush'];

function validSettings(body) {
  const out = {};
  const errors = {};
  for (const [k, rule] of Object.entries(SETTINGS_RULES)) {
    if (body[k] === undefined) continue;
    if (rule === 'boolean') {
      if (typeof body[k] !== 'boolean') errors[k] = 'Must be on or off';
      else out[k] = body[k];
    } else {
      const v = Number(body[k]);
      if (!Number.isFinite(v) || v < rule.min || v > rule.max) errors[k] = `Must be between ${rule.min} and ${rule.max}`;
      else out[k] = v;
    }
  }
  if (body.notifications !== undefined) {
    const n = body.notifications;
    if (!n || typeof n !== 'object') errors.notifications = 'Invalid';
    else {
      out.notifications = {};
      for (const k of NOTIFY_KEYS) if (typeof n[k] === 'boolean') out.notifications[k] = n[k];
    }
  }
  if (Object.keys(errors).length) throw ApiError.badRequest(Object.values(errors)[0], errors);
  if (!Object.keys(out).length) throw ApiError.badRequest('Nothing to change');
  return out;
}

async function updateSettings(req, res) {
  const d = await loadDevice(req.params.id);
  if (!d.ownerRemoteId) throw ApiError.conflict('This vehicle unit has no owner');
  const values = validSettings(req.body?.values || {});
  await commands.forDevice(req, d, 'update_settings', { values }, `Change alert settings for ${d.owner?.email || d.deviceId}`);
  audit(req, 'device.settings', { targetType: 'device', targetId: d.id, summary: `Changed alert settings: ${Object.keys(values).join(', ')}` });
  res.status(202).json({ message: 'Sent to the vehicle unit', values });
}

async function unlink(req, res) {
  const d = await loadDevice(req.params.id);
  await commands.forDevice(req, d, 'unlink_device', {}, `Unlink ${d.deviceId} from ${d.owner?.email || 'its owner'}`);
  audit(req, 'device.unlink', { targetType: 'device', targetId: d.id, summary: `Unlinked ${d.deviceId} from ${d.owner?.email || 'its owner'}` });
  res.status(202).json({ message: 'The unit will be unlinked at its next sync' });
}

module.exports = { list, get, rename, setDetection, updateSettings, unlink, validSettings };
