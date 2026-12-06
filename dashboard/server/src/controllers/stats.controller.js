const mongoose = require('mongoose');
const { Account, Device, Event, Alert, Site, Command, Driver } = require('../models');
const config = require('../config');
const presenters = require('../services/presenters');

const DAY = 24 * 60 * 60 * 1000;

async function overview(req, res) {
  const days = [7, 14, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 14;
  const since = new Date(Date.now() - days * DAY);
  const prevSince = new Date(since.getTime() - days * DAY);
  const tz = config.timeZone;
  const fresh = new Date(Date.now() - config.onlineWindowMs);

  const onlineSites = await Site.find({ lastSyncAt: { $gte: fresh } }).select('_id');
  const [
    accounts, suspended, owners, devices, devicesOnline, sites, drivers,
    events, prevEvents, byType, daily, heat, delivery, channels, topOwners, recent, pending, unreviewed,
  ] = await Promise.all([
    Account.countDocuments(),
    Account.countDocuments({ suspended: true }),
    Account.countDocuments({ role: 'owner' }),
    Device.countDocuments(),
    Device.countDocuments({ online: true, site: { $in: onlineSites.map((s) => s._id) } }),
    Site.countDocuments(),
    Driver.countDocuments(),
    Event.aggregate([
      { $match: { detectedAt: { $gte: since } } },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        critical: { $sum: { $cond: [{ $eq: ['$severity', 'critical'] }, 1, 0] } },
        escalated: { $sum: { $cond: [{ $ifNull: ['$escalatedAt', false] }, 1, 0] } },
        acknowledged: { $sum: { $cond: [{ $ifNull: ['$acknowledgedAt', false] }, 1, 0] } },
        ackMs: { $avg: { $cond: [{ $ifNull: ['$acknowledgedAt', false] }, { $subtract: ['$acknowledgedAt', '$detectedAt'] }, null] } },
      } },
    ]),
    Event.countDocuments({ detectedAt: { $gte: prevSince, $lt: since } }),
    Event.aggregate([{ $match: { detectedAt: { $gte: since } } }, { $group: { _id: '$eventType', n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    Event.aggregate([
      { $match: { detectedAt: { $gte: since } } },
      { $group: {
        _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$detectedAt', timezone: tz } }, severity: '$severity' },
        n: { $sum: 1 },
      } },
    ]),
    Event.aggregate([
      { $match: { detectedAt: { $gte: since } } },
      { $group: {
        _id: { dow: { $dayOfWeek: { date: '$detectedAt', timezone: tz } }, hour: { $hour: { date: '$detectedAt', timezone: tz } } },
        n: { $sum: 1 },
      } },
    ]),
    Alert.aggregate([{ $match: { remoteCreatedAt: { $gte: since } } }, { $group: { _id: '$deliveryStatus', n: { $sum: 1 } } }]),
    Alert.aggregate([
      { $match: { remoteCreatedAt: { $gte: since } } },
      { $group: { _id: { channel: '$channel', status: '$deliveryStatus' }, n: { $sum: 1 } } },
    ]),
    Event.aggregate([
      { $match: { detectedAt: { $gte: since }, owner: { $ne: null } } },
      { $group: {
        _id: { owner: '$owner', eventType: '$eventType', severity: '$severity' },
        n: { $sum: 1 },
        escalated: { $sum: { $cond: [{ $ifNull: ['$escalatedAt', false] }, 1, 0] } },
      } },
    ]),
    Event.find().sort({ detectedAt: -1 }).limit(8).populate('owner', 'name email').populate('device', 'name deviceId').lean(),
    Command.countDocuments({ status: { $in: ['pending', 'sent'] } }),
    Event.countDocuments({ 'review.verdict': null, severity: 'critical' }),
  ]);

  // Every day in the range, so the chart has no gaps.
  const dayKeys = [];
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  for (let i = days - 1; i >= 0; i--) dayKeys.push(fmt.format(new Date(Date.now() - i * DAY)));
  const dailyRows = dayKeys.map((day) => ({
    day,
    warning: daily.find((d) => d._id.day === day && d._id.severity === 'warning')?.n || 0,
    critical: daily.find((d) => d._id.day === day && d._id.severity === 'critical')?.n || 0,
  }));

  // Risk ranking: worst owners first.
  const byOwner = new Map();
  for (const r of topOwners) {
    const k = String(r._id.owner);
    if (!byOwner.has(k)) byOwner.set(k, { rows: [], total: 0 });
    const o = byOwner.get(k);
    o.rows.push({ eventType: r._id.eventType, severity: r._id.severity, n: r.n, escalated: r.escalated });
    o.total += r.n;
  }
  const cars = await Device.aggregate([
    { $match: { owner: { $in: [...byOwner.keys()].map((k) => new mongoose.Types.ObjectId(k)) } } },
    { $group: { _id: '$owner', n: { $sum: 1 } } },
  ]);
  const carsBy = new Map(cars.map((c) => [String(c._id), c.n]));
  const ranked = [...byOwner.entries()]
    .map(([id, o]) => ({ id, events: o.total, risk: presenters.riskScore(o.rows, { vehicles: carsBy.get(id) || 1, days }) }))
    .sort((a, b) => b.risk.score - a.risk.score || b.events - a.events)
    .slice(0, 6);
  const people = await Account.find({ _id: { $in: ranked.map((r) => r.id) } }).select('name email').lean();
  const top = ranked.map((r) => ({ ...r, ...(people.find((p) => String(p._id) === r.id) || {}), _id: undefined }));

  const e = events[0] || { total: 0, critical: 0, escalated: 0, acknowledged: 0, ackMs: null };
  const sent = delivery.find((d) => d._id === 'sent')?.n || 0;
  const failed = delivery.find((d) => d._id === 'failed')?.n || 0;
  const channelMap = {};
  for (const c of channels) {
    const k = c._id.channel || 'other';
    channelMap[k] = channelMap[k] || { channel: k, sent: 0, failed: 0, pending: 0 };
    channelMap[k][c._id.status] = (channelMap[k][c._id.status] || 0) + c.n;
  }

  res.json({
    days,
    totals: {
      accounts, suspended, owners, devices, devicesOnline, sites, sitesOnline: onlineSites.length, drivers,
      pendingCommands: pending, unreviewedCritical: unreviewed,
    },
    events: {
      total: e.total,
      previous: prevEvents,
      critical: e.critical,
      escalated: e.escalated,
      acknowledged: e.acknowledged,
      ackRate: e.total ? e.acknowledged / e.total : null,
      avgAckSec: e.ackMs != null ? Math.round(e.ackMs / 1000) : null,
    },
    delivery: { sent, failed, pending: delivery.find((d) => d._id === 'pending')?.n || 0, rate: sent + failed ? sent / (sent + failed) : null },
    channels: Object.values(channelMap),
    byType: byType.map((t) => ({ type: t._id, n: t.n })),
    daily: dailyRows,
    // MongoDB: 1 = Sunday
    heatmap: heat.map((h) => ({ dow: h._id.dow - 1, hour: h._id.hour, n: h.n })),
    topRisk: top,
    recent: recent.map(({ _id, __v, photo, ...x }) => ({
      ...x, id: String(_id),
      owner: x.owner && { id: String(x.owner._id), name: x.owner.name, email: x.owner.email },
      device: x.device && { id: String(x.device._id), name: x.device.name, deviceId: x.device.deviceId },
    })),
  });
}

module.exports = { overview };
