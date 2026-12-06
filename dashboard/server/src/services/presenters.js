// Shapes for the API: online status worked out from the unit's last sync,
// and a simple risk score from recent events.
const config = require('../config');

const siteOnline = (site) => Boolean(site?.lastSyncAt && Date.now() - new Date(site.lastSyncAt).getTime() < config.onlineWindowMs);

function device(d) {
  const j = typeof d.toJSON === 'function' ? d.toJSON() : { ...d, id: String(d._id) };
  const site = d.site && typeof d.site === 'object' && d.site.siteId ? d.site : null;
  const reachable = site ? siteOnline(site) : false;
  return {
    ...j,
    site: site ? { id: String(site._id), siteId: site.siteId, name: site.name, lastSyncAt: site.lastSyncAt, online: reachable } : j.site,
    // The unit reports its own camera unit online; that only counts while it is syncing.
    online: Boolean(d.online && reachable),
    lastContactAt: site?.lastSyncAt,
  };
}

// Weighted by how dangerous each kind of event is, as a rate: per vehicle and
// per week, so an owner with two cars, or a longer period, is not riskier just
// for driving more. Not a probability: a 0-100 indicator to sort drivers by.
// About 10 weighted points per car per week (e.g. two drowsiness alerts) is
// "medium"; 25+ (frequent critical alerts or escalations) is "high".
const WEIGHTS = {
  drowsiness: 5, fatigue: 4, looking_down: 3, inattention: 2, emotional_distress: 2,
  unverified_driver: 4, yawning: 0.5, unauthorized_occupant: 3, key_left_inside: 1,
};

function riskScore(counts, { vehicles = 1, days = 30 } = {}) {
  // counts: [{ eventType, severity, n, escalated }]
  let raw = 0;
  for (const c of counts) {
    const w = WEIGHTS[c.eventType] ?? 1;
    raw += c.n * w * (c.severity === 'critical' ? 1.5 : 1) + (c.escalated || 0) * 6;
  }
  const perCarWeek = raw / Math.max(1, vehicles) / Math.max(1, days / 7);
  const score = Math.round(100 * (1 - Math.exp(-perCarWeek / 25)));
  return { score, level: score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low' };
}

module.exports = { device, siteOnline, riskScore, WEIGHTS };
