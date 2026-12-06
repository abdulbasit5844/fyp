const { Event, Alert, Clip, Account } = require('../models');
const ApiError = require('../utils/ApiError');
const { contains, paging, pageResult, isId, dateParam } = require('../utils/query');
const commands = require('../services/commandService');
const audit = require('../services/audit');
const live = require('../services/live');

async function filterFrom(q) {
  const f = {};
  if (q.type) f.eventType = String(q.type);
  if (['warning', 'critical'].includes(q.severity)) f.severity = q.severity;
  if (q.status) f.status = String(q.status);
  if (q.review === 'unreviewed') f['review.verdict'] = null;
  else if (['confirmed', 'false_alarm'].includes(q.review)) f['review.verdict'] = q.review;
  if (q.escalated === 'true') f.escalatedAt = { $ne: null };
  if (isId(q.user)) f.owner = q.user;
  if (isId(q.device)) f.device = q.device;
  const from = dateParam(q.from);
  const to = dateParam(q.to);
  if (from || to) f.detectedAt = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  const text = contains(q.q);
  if (text) {
    const owners = await Account.find({ $or: [{ email: text }, { name: text }] }).select('_id').limit(500);
    f.$or = [{ description: text }, { driverName: text }, { owner: { $in: owners.map((o) => o._id) } }];
  }
  return f;
}

async function list(req, res) {
  const filter = await filterFrom(req.query);
  const p = paging(req.query, { defaultLimit: 30 });
  const [events, total] = await Promise.all([
    Event.find(filter).sort({ detectedAt: -1, _id: -1 }).skip(p.skip).limit(p.limit)
      .populate('owner', 'name email').populate('device', 'name deviceId').lean(),
    Event.countDocuments(filter),
  ]);
  const items = events.map(({ _id, __v, photo, ...e }) => ({
    ...e,
    id: String(_id),
    owner: e.owner && { id: String(e.owner._id), name: e.owner.name, email: e.owner.email },
    device: e.device && { id: String(e.device._id), name: e.device.name, deviceId: e.device.deviceId },
  }));
  res.json(pageResult(items, total, p));
}

async function loadEvent(id, select) {
  if (!isId(id)) throw ApiError.notFound('Event not found');
  const e = await Event.findById(id).select(select);
  if (!e) throw ApiError.notFound('Event not found');
  return e;
}

async function get(req, res) {
  const e = await loadEvent(req.params.id, '+photo');
  await e.populate([{ path: 'owner', select: 'name email' }, { path: 'device', select: 'name deviceId' }, { path: 'site', select: 'siteId name' }]);
  const [alerts, clip] = await Promise.all([
    Alert.find({ event: e._id }).sort({ remoteCreatedAt: 1 }).lean(),
    Clip.findOne({ site: e.site._id, eventRemoteId: e.remoteId }).lean(),
  ]);
  res.json({
    ...e.toJSON(),
    alerts: alerts.map(({ _id, __v, ...a }) => ({ ...a, id: String(_id) })),
    clip: clip ? { status: clip.status, sizeBytes: clip.sizeBytes, durationSec: clip.durationSec } : null,
  });
}

// Closes the alert on the unit too (the app shows it resolved).
async function resolve(req, res) {
  const e = await loadEvent(req.params.id);
  if (e.status === 'resolved') throw ApiError.conflict('This event is already resolved');
  await commands.forEvent(req, e, 'resolve_event', {}, `Resolve a ${e.eventType} event`);
  e.status = 'resolved';
  e.resolvedAt = new Date();
  await e.save();
  audit(req, 'event.resolve', { targetType: 'event', targetId: e.id, summary: `Resolved ${e.eventType} event` });
  live.broadcast('change', { kind: 'event', id: e.id });
  res.json(e);
}

async function review(req, res) {
  const e = await loadEvent(req.params.id);
  const { verdict, note } = req.body || {};
  if (![null, 'confirmed', 'false_alarm'].includes(verdict ?? null)) throw ApiError.badRequest('verdict must be confirmed, false_alarm or null');
  if (note !== undefined && (typeof note !== 'string' || note.length > 1000)) throw ApiError.badRequest('The note can be up to 1000 characters');
  e.review = {
    verdict: verdict ?? null,
    note: note !== undefined ? note.trim() : e.review?.note,
    by: req.admin._id,
    byName: req.admin.name,
    at: new Date(),
  };
  await e.save();
  audit(req, 'event.review', { targetType: 'event', targetId: e.id, summary: `Reviewed ${e.eventType} event: ${verdict || 'no verdict'}` });
  live.broadcast('change', { kind: 'event', id: e.id });
  res.json(e);
}

async function alerts(req, res) {
  const q = req.query;
  const f = {};
  if (['pending', 'sent', 'failed'].includes(q.status)) f.deliveryStatus = q.status;
  if (q.channel) f.channel = String(q.channel);
  if (['alert', 'escalation'].includes(q.type)) f.alertType = q.type;
  if (isId(q.user)) f.owner = q.user;
  const p = paging(q, { defaultLimit: 30 });
  const [rows, total] = await Promise.all([
    Alert.find(f).sort({ remoteCreatedAt: -1, _id: -1 }).skip(p.skip).limit(p.limit)
      .populate('owner', 'name email').populate('event', 'eventType severity detectedAt').lean(),
    Alert.countDocuments(f),
  ]);
  const items = rows.map(({ _id, __v, ...a }) => ({
    ...a,
    id: String(_id),
    owner: a.owner && { id: String(a.owner._id), name: a.owner.name, email: a.owner.email },
    event: a.event && { id: String(a.event._id), eventType: a.event.eventType, severity: a.event.severity, detectedAt: a.event.detectedAt },
  }));
  res.json(pageResult(items, total, p));
}

module.exports = { list, get, resolve, review, alerts };
