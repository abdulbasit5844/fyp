// Takes a unit's sync request: merges its records into the central database
// and hands back the admin commands waiting for it.
//
// Accounts are merged by email, so one person with a unit in each of two cars
// is one account with two vehicles. Commands carry the id the unit itself
// uses, and are confirmed by the unit on its next sync.
const { Account, Device, Driver, Contact, Settings, Event, Alert, Clip, Command, Site } = require('../models');
const config = require('../config');
const live = require('./live');

const MAX_PER_KIND = 500;
const str = (v, max = 200) => (v == null ? undefined : String(v).slice(0, max));
const date = (v) => {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : undefined);
const list = (v) => (Array.isArray(v) ? v.slice(0, MAX_PER_KIND).filter((d) => d && typeof d === 'object' && d.id) : []);
const point = (p) => (p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? p : null);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const ROLE_RANK = { owner: 3, admin: 3, fleet_manager: 3, family: 2, guest: 1 };

// --- Accounts --------------------------------------------------------------

// The app's user records from one unit, linked into accounts by email.
async function upsertUsers(site, users) {
  const touched = [];
  for (const u of users) {
    const email = str(u.email, 254)?.toLowerCase().trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    const remoteId = String(u.id);
    const link = clean({
      site: site._id,
      remoteId,
      role: str(u.role, 30),
      ownerRemoteId: u.owner ? String(u.owner) : undefined,
      isActive: u.isActive !== false,
      suspended: u.suspended === true,
      lastLoginAt: date(u.lastLoginAt),
      createdAt: date(u.createdAt),
      syncedAt: new Date(),
    });

    // A record that used to be under another email (renamed on the unit) moves.
    await Account.updateMany(
      { email: { $ne: email }, links: { $elemMatch: { site: site._id, remoteId } } },
      { $pull: { links: { site: site._id, remoteId } } }
    );

    let account = await Account.findOne({ email });
    // A new account starts as the unit has it: no admin has decided anything yet,
    // so a user already suspended on the unit stays suspended.
    if (!account) {
      account = new Account({
        email, name: str(u.name, 100) || email, joinedAt: link.createdAt,
        suspended: link.suspended, ...(link.suspended && { suspendedAt: new Date(), suspendReason: 'Suspended on the vehicle unit' }),
      });
    }
    const i = account.links.findIndex((l) => l.site.equals(site._id) && l.remoteId === remoteId);
    if (i >= 0) account.links.splice(i, 1, link);
    else account.links.push(link);
    if (u.name) account.name = str(u.name, 100);
    await account.save();
    touched.push(account._id);
  }
  // Orphaned accounts (their only record moved away) go.
  await Account.deleteMany({ links: { $size: 0 } });
  return touched;
}

// Role, owner, join date and last login from all of an account's links;
// and keeps each unit in line with what admins decided (suspended, deleted).
async function refreshAccounts(ids) {
  for (const id of ids) {
    const account = await Account.findById(id);
    if (!account || !account.links.length) continue;
    let best = account.links[0];
    for (const l of account.links) if ((ROLE_RANK[l.role] || 0) > (ROLE_RANK[best.role] || 0)) best = l;
    account.role = ['admin', 'fleet_manager'].includes(best.role) ? 'owner' : best.role || 'owner';
    account.owner = null;
    if (best.ownerRemoteId && ['family', 'guest'].includes(best.role)) {
      const owner = await accountFor(best.site, best.ownerRemoteId);
      account.owner = owner || null;
    }
    const logins = account.links.map((l) => l.lastLoginAt).filter(Boolean);
    account.lastLoginAt = logins.length ? new Date(Math.max(...logins)) : account.lastLoginAt;
    const joins = account.links.map((l) => l.createdAt).filter(Boolean);
    if (joins.length) account.joinedAt = new Date(Math.min(...joins));
    await account.save();
    await enforce(account);
  }
}

// What admins decided wins over what a unit reports: a unit that missed a
// command (or a second car registered later) gets one.
async function enforce(account) {
  for (const l of account.links) {
    let type = null;
    if (account.pendingDelete) type = 'delete_user';
    else if (account.suspended && !l.suspended) type = 'suspend_user';
    else if (!account.suspended && l.suspended) type = 'unsuspend_user';
    if (!type) continue;
    const waiting = await Command.exists({
      site: l.site, account: account._id, status: { $in: ['pending', 'sent'] },
      type: { $in: ['delete_user', 'suspend_user', 'unsuspend_user'] },
    });
    if (waiting) continue;
    await Command.create({
      site: l.site,
      type,
      account: account._id,
      payload: { userId: l.remoteId, ...(type === 'suspend_user' && { reason: account.suspendReason || '' }) },
      summary: `${type === 'delete_user' ? 'Delete' : type === 'suspend_user' ? 'Suspend' : 'Re-enable'} ${account.email} (keeping the unit in line)`,
      createdByName: 'Dashboard',
    });
  }
}

const accountCache = new Map();
async function accountFor(siteId, remoteId) {
  if (!remoteId) return null;
  const key = `${siteId}:${remoteId}`;
  if (accountCache.has(key)) return accountCache.get(key);
  const a = await Account.findOne({ links: { $elemMatch: { site: siteId, remoteId: String(remoteId) } } }).select('_id');
  const id = a?._id || null;
  accountCache.set(key, id);
  return id;
}

// --- Other records ---------------------------------------------------------

async function upsertMany(Model, site, docs, shape) {
  if (!docs.length) return 0;
  const ops = [];
  for (const d of docs) {
    const remoteId = String(d.id);
    const ownerRemoteId = d.owner ? String(d.owner) : undefined;
    const fields = clean({
      ...(await shape(d)),
      ownerRemoteId,
      owner: await accountFor(site._id, ownerRemoteId),
      remoteCreatedAt: date(d.createdAt),
      remoteUpdatedAt: date(d.updatedAt),
    });
    ops.push({ updateOne: { filter: { site: site._id, remoteId }, update: { $set: fields }, upsert: true } });
  }
  await Model.bulkWrite(ops, { ordered: false });
  return ops.length;
}

async function idFor(Model, site, remoteId) {
  if (!remoteId) return null;
  const doc = await Model.findOne({ site: site._id, remoteId: String(remoteId) }).select('_id');
  return doc?._id || null;
}

const SHAPES = {
  devices: (d) => ({
    deviceId: str(d.deviceId, 100),
    name: str(d.name, 100),
    online: bool(d.online),
    lastSeenAt: date(d.lastSeenAt),
    currentState: str(d.currentState, 20),
    stateUpdatedAt: date(d.stateUpdatedAt),
    monitoring: bool(d.monitoring),
    identity: str(d.identity, 20),
    driverPresent: bool(d.driverPresent),
    detectionEnabled: bool(d.detectionEnabled),
    activeDriverName: d.activeDriverName ? str(d.activeDriverName, 100) : null,
    lastLocation: point(d.lastLocation),
    pipelineVersion: str(d.pipelineVersion, 50),
  }),
  drivers: (d) => ({
    displayName: str(d.displayName, 100),
    isPrimary: bool(d.isPrimary),
    isAuthorized: bool(d.isAuthorized),
    enrolled: bool(d.enrolled),
    photo: typeof d.photo === 'string' ? d.photo.slice(0, 300000) : null,
    lastVerifiedAt: date(d.lastVerifiedAt),
  }),
  contacts: (d) => ({
    name: str(d.name, 100),
    phone: str(d.phone, 30),
    email: str(d.email, 254),
    relationship: str(d.relationship, 50),
    priority: num(d.priority),
  }),
  settings: (d) => ({
    values: d.values && typeof d.values === 'object' ? d.values : {},
    revision: num(d.revision),
  }),
  clips: (d) => ({
    eventRemoteId: d.event ? String(d.event) : undefined,
    status: str(d.status, 20),
    sizeBytes: num(d.sizeBytes),
    durationSec: num(d.durationSec),
  }),
};

function eventShape(site) {
  return async (d) => ({
    device: await idFor(Device, site, d.device),
    deviceRemoteId: d.device ? String(d.device) : undefined,
    driverRemoteId: d.driver ? String(d.driver) : undefined,
    driverName: d.driverName ? str(d.driverName, 100) : undefined,
    eventType: str(d.eventType, 40),
    severity: str(d.severity, 20),
    status: str(d.status, 20),
    description: str(d.description, 200),
    signals: d.signals && typeof d.signals === 'object' ? d.signals : undefined,
    ...(typeof d.photo === 'string' && d.photo && { photo: d.photo.slice(0, 600000), hasPhoto: true }),
    location: point(d.location) ? clean({
      lat: d.location.lat, lng: d.location.lng, accuracyM: num(d.location.accuracyM),
      source: str(d.location.source, 10), area: str(d.location.area, 100),
    }) : undefined,
    detectedAt: date(d.detectedAt),
    acknowledgedAt: date(d.acknowledgedAt),
    acknowledgedVia: str(d.acknowledgedVia, 20),
    escalatedAt: date(d.escalatedAt),
    resolvedAt: date(d.resolvedAt),
  });
}

function alertShape(site) {
  return async (d) => ({
    event: await idFor(Event, site, d.event),
    eventRemoteId: d.event ? String(d.event) : undefined,
    alertType: str(d.alertType, 20),
    channel: str(d.channel, 20),
    deliveryStatus: str(d.deliveryStatus, 20),
    error: d.error ? str(d.error, 300) : undefined,
    attempts: num(d.attempts),
    sentAt: date(d.sentAt),
  });
}

// Records that arrived before the record they point at (e.g. an event before
// its device in a large first sync) are linked up afterwards.
async function linkLoose(site) {
  for (const Model of [Device, Driver, Contact, Settings, Event, Alert, Clip]) {
    const loose = await Model.find({ site: site._id, owner: null, ownerRemoteId: { $exists: true } }).select('ownerRemoteId').limit(1000);
    for (const d of loose) {
      const owner = await accountFor(site._id, d.ownerRemoteId);
      if (owner) await Model.updateOne({ _id: d._id }, { owner });
    }
  }
  const events = await Event.find({ site: site._id, device: null, deviceRemoteId: { $exists: true } }).select('deviceRemoteId').limit(1000);
  for (const e of events) {
    const device = await idFor(Device, site, e.deviceRemoteId);
    if (device) await Event.updateOne({ _id: e._id }, { device });
  }
  const alerts = await Alert.find({ site: site._id, event: null, eventRemoteId: { $exists: true } }).select('eventRemoteId').limit(1000);
  for (const a of alerts) {
    const event = await idFor(Event, site, a.eventRemoteId);
    if (event) await Alert.updateOne({ _id: a._id }, { event });
  }
}

// --- Deletions on the unit ---------------------------------------------------

const MODELS = { devices: Device, drivers: Driver, contacts: Contact, settings: Settings, events: Event, alerts: Alert, clips: Clip };

// With a full list of ids, whatever the unit no longer has is removed here too.
async function reconcile(site, ids) {
  let removed = 0;
  for (const [kind, Model] of Object.entries(MODELS)) {
    if (!Array.isArray(ids[kind])) continue;
    const keep = ids[kind].map(String);
    const r = await Model.deleteMany({ site: site._id, remoteId: { $nin: keep } });
    removed += r.deletedCount;
  }
  if (Array.isArray(ids.users)) {
    const keep = ids.users.map(String);
    const r = await Account.updateMany(
      { 'links.site': site._id },
      { $pull: { links: { site: site._id, remoteId: { $nin: keep } } } }
    );
    removed += r.modifiedCount;
    await Account.deleteMany({ links: { $size: 0 } });
  }
  return removed;
}

// --- Commands --------------------------------------------------------------

async function removeUserData(site, remoteId) {
  await Promise.all(Object.values(MODELS).map((M) => M.deleteMany({ site: site._id, ownerRemoteId: remoteId })));
  await Account.updateMany({ 'links.site': site._id }, { $pull: { links: { site: site._id, remoteId } } });
  await Account.deleteMany({ links: { $size: 0 } });
}

async function applyResults(site, results) {
  let applied = 0;
  for (const r of Array.isArray(results) ? results.slice(0, 200) : []) {
    if (!r || typeof r.id !== 'string' || !/^[a-f\d]{24}$/i.test(r.id)) continue;
    const cmd = await Command.findOne({ _id: r.id, site: site._id, status: { $in: ['pending', 'sent'] } });
    if (!cmd) continue;
    cmd.status = r.ok ? 'done' : 'failed';
    cmd.error = r.ok ? undefined : str(r.error || 'The unit could not do this', 300);
    cmd.result = r.data && typeof r.data === 'object' ? r.data : undefined;
    cmd.doneAt = new Date();
    // The password hash is not kept once the unit has it.
    if (cmd.type === 'reset_password') {
      cmd.payload = { userId: cmd.payload?.userId };
      cmd.markModified('payload');
    }
    await cmd.save();
    applied += 1;
    if (!r.ok) continue;
    // Reflect it here at once instead of waiting for the unit's next full list.
    const p = cmd.payload || {};
    if (cmd.type === 'delete_user' && p.userId) await removeUserData(site, String(p.userId));
    if (cmd.type === 'unlink_device' && p.deviceRemoteId) {
      await Device.deleteOne({ site: site._id, remoteId: String(p.deviceRemoteId) });
    }
  }
  return applied;
}

// Commands for this unit: new ones, and ones handed over earlier but never
// confirmed (the unit may have gone offline). Gives up after a few tries.
async function nextCommands(site) {
  const now = Date.now();
  await Command.updateMany(
    { site: site._id, status: 'sent', attempts: { $gte: config.commandMaxAttempts }, sentAt: { $lt: new Date(now - config.commandRetryMs) } },
    { status: 'failed', error: 'The unit did not confirm this command', doneAt: new Date() }
  );
  const due = await Command.find({
    site: site._id,
    $or: [{ status: 'pending' }, { status: 'sent', sentAt: { $lt: new Date(now - config.commandRetryMs) } }],
  }).sort({ createdAt: 1 }).limit(50);
  if (due.length) {
    await Command.updateMany({ _id: { $in: due.map((c) => c._id) } }, { status: 'sent', sentAt: new Date(), $inc: { attempts: 1 } });
  }
  return due.map((c) => ({ id: c.id, type: c.type, payload: c.payload }));
}

// --- Entry point -----------------------------------------------------------

async function ingest(site, body, { ip } = {}) {
  accountCache.clear();
  const b = body && typeof body === 'object' ? body : {};
  const counts = {};

  const touched = await upsertUsers(site, list(b.users));
  counts.users = touched.length;
  for (const kind of ['devices', 'drivers', 'contacts', 'settings']) {
    counts[kind] = await upsertMany(MODELS[kind], site, list(b[kind]), SHAPES[kind]);
  }
  counts.events = await upsertMany(Event, site, list(b.events), eventShape(site));
  counts.alerts = await upsertMany(Alert, site, list(b.alerts), alertShape(site));
  counts.clips = await upsertMany(Clip, site, list(b.clips), SHAPES.clips);
  await linkLoose(site);

  const full = b.ids && typeof b.ids === 'object';
  counts.removed = full ? await reconcile(site, b.ids) : 0;
  counts.results = await applyResults(site, b.results);
  await refreshAccounts(touched);

  const update = {
    lastSyncAt: new Date(),
    lastIp: ip,
    version: str(b.info?.version, 50),
    $inc: { syncCount: 1 },
    lastError: null,
  };
  if (full) update.lastFullSyncAt = new Date();
  await Site.updateOne({ _id: site._id }, update);

  const changed = Object.values(counts).some((n) => n > 0);
  live.broadcast(changed ? 'sync' : 'heartbeat', { site: site.siteId, counts });
  const commands = await nextCommands(site);
  accountCache.clear();
  return { ok: true, counts, commands, serverTime: new Date().toISOString() };
}

module.exports = { ingest, enforce };
