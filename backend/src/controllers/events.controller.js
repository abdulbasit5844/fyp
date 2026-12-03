const { SafetyEvent, AlertLog, VideoClip } = require('../models');
const clipStore = require('../services/clipStore');
const ws = require('../realtime/wsHub');
const { EVENT_TYPES, SEVERITIES } = require('../models/constants');
const ApiError = require('../utils/ApiError');
const eventService = require('../services/eventService');

// The event-log filters shared by listing and deleting.
function logFilter(ownerId, q) {
  const filter = { owner: ownerId };
  if (EVENT_TYPES.includes(q.type)) filter.eventType = q.type;
  if (SEVERITIES.includes(q.severity)) filter.severity = q.severity;
  if (q.from || q.to) {
    filter.detectedAt = {};
    if (q.from) filter.detectedAt.$gte = new Date(q.from);
    if (q.to) filter.detectedAt.$lte = new Date(q.to);
  }
  return filter;
}

// FR7.1 – paginated log, newest first, with optional filters.
async function list(req, res) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const filter = logFilter(req.ownerId, req.query);

  const [items, total] = await Promise.all([
    SafetyEvent.find(filter)
      .sort({ detectedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate({ path: 'videoClip', select: 'status durationSec sizeBytes' })
      .populate({ path: 'driver', select: 'displayName' }),
    SafetyEvent.countDocuments(filter),
  ]);

  res.json({ items, page, limit, total, pages: Math.ceil(total / limit) });
}

// Events still waiting for the driver (drives the alert screen).
async function active(req, res) {
  const items = await SafetyEvent.find({ owner: req.ownerId, status: 'active' })
    .sort({ detectedAt: -1 })
    .populate({ path: 'driver', select: 'displayName' });
  res.json(items);
}

async function get(req, res) {
  const event = await SafetyEvent.findOne({ _id: req.params.id, owner: req.ownerId })
    .select('+photo')
    .populate('videoClip')
    .populate({ path: 'driver', select: 'displayName' });
  if (!event) throw ApiError.notFound('Event not found');
  const notifications = await AlertLog.find({ event: event._id })
    .populate({ path: 'recipientContact', select: 'name phone' })
    .sort({ createdAt: 1 });
  res.json({ ...event.toJSON(), notifications });
}

// FR6.2 – acknowledge from the app; cancels the escalation timer on the edge.
async function acknowledge(req, res) {
  const event = await SafetyEvent.findOne({ _id: req.params.id, owner: req.ownerId });
  if (!event) throw ApiError.notFound('Event not found');
  if (event.status !== 'active') throw ApiError.conflict(`Event is already ${event.status}`);
  res.json(await eventService.acknowledge(event, { via: 'mobile_app', userId: req.user._id }));
}

// How much the log takes: events and the video clips still on the Pi's disk.
async function storage(req, res) {
  const [events, clips] = await Promise.all([
    SafetyEvent.countDocuments({ owner: req.ownerId }),
    VideoClip.aggregate([
      { $match: { owner: req.ownerId, status: { $ne: 'deleted' } } },
      { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: { $ifNull: ['$sizeBytes', 0] } } } },
    ]),
  ]);
  res.json({ events, clips: clips[0]?.count ?? 0, clipBytes: clips[0]?.bytes ?? 0 });
}

const MAX_IDS = 500;

// Owner only. Deletes events from the log with their video clips (files on the
// Pi and records) and notification history. Body: { ids: [...] } for selected
// events, or { all: true, type?, severity? } for everything (matching the filters).
// Alerts still in progress are kept: the driver has not responded yet.
async function remove(req, res) {
  const { ids, all } = req.body || {};
  let filter;
  if (all === true) {
    filter = logFilter(req.ownerId, req.body);
  } else if (Array.isArray(ids) && ids.length > 0 && ids.length <= MAX_IDS && ids.every((id) => typeof id === 'string')) {
    filter = { owner: req.ownerId, _id: { $in: ids.filter((id) => /^[a-f\d]{24}$/i.test(id)) } };
  } else {
    throw ApiError.badRequest(`Send { ids: [...] } (1 to ${MAX_IDS}) or { all: true }`);
  }

  const matched = await SafetyEvent.find(filter).select('_id status');
  const keep = matched.filter((e) => e.status === 'active');
  const eventIds = matched.filter((e) => e.status !== 'active').map((e) => e._id);

  const clips = await VideoClip.find({ event: { $in: eventIds } });
  let bytesFreed = 0;
  for (const clip of clips) bytesFreed += await clipStore.removeFile(clip.filePath);

  await Promise.all([
    VideoClip.deleteMany({ event: { $in: eventIds } }),
    AlertLog.deleteMany({ event: { $in: eventIds } }),
  ]);
  const { deletedCount } = await SafetyEvent.deleteMany({ _id: { $in: eventIds } });

  ws.broadcast(req.ownerId, 'events_deleted', { ids: eventIds.map(String) });
  res.json({ deleted: deletedCount, clipsDeleted: clips.length, bytesFreed, keptActive: keep.length });
}

module.exports = { list, active, get, acknowledge, storage, remove };
