// Sync with the central admin dashboard (dashboard/ in this repo).
//
// Every 30 s, while the internet is up, the unit sends what changed since the
// last sync: accounts, cars, drivers, emergency contacts, alert settings,
// events (with the driver photo), notification logs and clip metadata (the
// video stays here). Every 10 minutes it also sends the full list of ids, so
// records deleted here disappear there too. Where it got to is kept in the
// database, so after time offline it carries on from there.
//
// The dashboard answers with admin commands (suspend an account, reset its
// password, rename a car, ...). The unit carries them out and reports each
// result on the next request, which it sends straight away.
const config = require('../config');
const {
  User, Device, DriverProfile, EmergencyContact, SystemConfig, SafetyEvent, AlertLog, VideoClip, SyncState,
} = require('../models');
const bridge = require('../realtime/mqttBridge');
const ws = require('../realtime/wsHub');
const tickets = require('./streamTickets');
const clipStore = require('./clipStore');
const pkg = require('../../package.json');

const STATE_ID = 'dashboard';
const FULL_EVERY_MS = 10 * 60 * 1000;
const MAX_ROUNDS = 40; // requests per cycle while catching up
const TIMEOUT_MS = 30000;

const id = (v) => (v ? String(v._id || v) : null);
const iso = (d) => (d ? new Date(d).toISOString() : null);
const latLng = (p) => (p?.coordinates?.length === 2 ? { lat: p.coordinates[1], lng: p.coordinates[0] } : null);

const SETTINGS_FIELDS = [
  'earThreshold', 'earSustainSec', 'headPoseThresholdDeg', 'headPitchThresholdDeg', 'headPoseSustainSec',
  'emotionSustainSec', 'ackWindowSec', 'alertSensitivity', 'videoRecordingEnabled', 'ownerWhatsApp', 'notifications',
];

// What is sent of each kind of record, and how many per request.
const KINDS = {
  users: {
    model: User, limit: 200,
    shape: (u) => ({
      id: id(u), name: u.name, email: u.email, role: u.role, owner: id(u.owner), isActive: u.isActive,
      suspended: Boolean(u.suspended), lastLoginAt: iso(u.lastLoginAt), createdAt: iso(u.createdAt), updatedAt: iso(u.updatedAt),
    }),
  },
  devices: {
    model: Device, limit: 200,
    query: (q) => q.populate({ path: 'activeDriver', select: 'displayName' }),
    shape: (d) => ({
      id: id(d), deviceId: d.deviceId, name: d.name, owner: id(d.owner), online: d.online, lastSeenAt: iso(d.lastSeenAt),
      currentState: d.currentState, stateUpdatedAt: iso(d.stateUpdatedAt), monitoring: d.monitoring, identity: d.identity,
      driverPresent: d.driverPresent, detectionEnabled: d.detectionEnabled, activeDriverName: d.activeDriver?.displayName || null,
      lastLocation: latLng(d.lastLocation), pipelineVersion: d.pipelineVersion, createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt),
    }),
  },
  drivers: {
    model: DriverProfile, limit: 40, // with photos
    query: (q) => q.select('+faceEmbeddings'),
    shape: (d) => ({
      id: id(d), owner: id(d.owner), displayName: d.displayName, isPrimary: d.isPrimary, isAuthorized: d.isAuthorized,
      enrolled: (d.faceEmbeddings || []).length > 0, photo: d.photo || null, lastVerifiedAt: iso(d.lastVerifiedAt),
      createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt),
    }),
  },
  contacts: {
    model: EmergencyContact, limit: 200,
    shape: (c) => ({
      id: id(c), owner: id(c.owner), name: c.name, phone: c.phone, email: c.email, relationship: c.relationship,
      priority: c.priority, createdAt: iso(c.createdAt), updatedAt: iso(c.updatedAt),
    }),
  },
  settings: {
    model: SystemConfig, limit: 200,
    shape: (s) => {
      const o = s.toObject();
      return {
        id: id(s), owner: id(s.owner), revision: s.revision, createdAt: iso(s.createdAt), updatedAt: iso(s.updatedAt),
        values: Object.fromEntries(SETTINGS_FIELDS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])),
      };
    },
  },
  events: {
    model: SafetyEvent, limit: 40, // with photos
    query: (q) => q.select('+photo').populate({ path: 'driver', select: 'displayName' }),
    shape: (e) => ({
      id: id(e), owner: id(e.owner), device: id(e.device), driver: id(e.driver), driverName: e.driver?.displayName || null,
      eventType: e.eventType, severity: e.severity, status: e.status, description: e.description,
      signals: e.signals ? e.signals.toObject?.() ?? e.signals : null, photo: e.photo || null,
      location: e.location?.coordinates ? {
        ...latLng(e.location), accuracyM: e.location.accuracyM, source: e.location.source, area: e.location.area,
      } : null,
      detectedAt: iso(e.detectedAt), acknowledgedAt: iso(e.acknowledgedAt), acknowledgedVia: e.acknowledgedVia,
      escalatedAt: iso(e.escalatedAt), resolvedAt: iso(e.resolvedAt), createdAt: iso(e.createdAt), updatedAt: iso(e.updatedAt),
    }),
  },
  alerts: {
    model: AlertLog, limit: 300,
    shape: (a) => ({
      id: id(a), owner: id(a.owner), event: id(a.event), alertType: a.alertType, channel: a.channel,
      deliveryStatus: a.deliveryStatus, error: a.error, attempts: a.attempts, sentAt: iso(a.sentAt),
      createdAt: iso(a.createdAt), updatedAt: iso(a.updatedAt),
    }),
  },
  clips: {
    model: VideoClip, limit: 300,
    shape: (c) => ({
      id: id(c), owner: id(c.owner), event: id(c.event), status: c.status, sizeBytes: c.sizeBytes,
      durationSec: c.durationSec, createdAt: iso(c.createdAt), updatedAt: iso(c.updatedAt),
    }),
  },
};

// Records after the cursor, oldest first; ties on updatedAt broken by _id.
function afterCursor(cursor) {
  if (!cursor?.t) return {};
  const t = new Date(cursor.t);
  return { $or: [{ updatedAt: { $gt: t } }, { updatedAt: t, _id: { $gt: cursor.id } }] };
}

async function changes(kind, cursor) {
  const k = KINDS[kind];
  let q = k.model.find(afterCursor(cursor)).sort({ updatedAt: 1, _id: 1 }).limit(k.limit);
  if (k.query) q = k.query(q);
  const docs = await q;
  const last = docs[docs.length - 1];
  return {
    items: docs.map(k.shape),
    more: docs.length === k.limit,
    cursor: last ? { t: last.updatedAt.toISOString(), id: String(last._id) } : cursor,
  };
}

async function allIds() {
  const out = {};
  for (const [kind, k] of Object.entries(KINDS)) out[kind] = (await k.model.find().select('_id').lean()).map((d) => String(d._id));
  return out;
}

// --- Admin commands -----------------------------------------------------------

const done = (data) => ({ ok: true, ...(data && { data }) });
const fail = (error) => ({ ok: false, error });

async function deleteAccount(user) {
  if (user.role !== 'owner') { // family, guest: just the account
    await EmergencyContact.updateMany({ linkedUser: user._id }, { linkedUser: null });
    await User.deleteOne({ _id: user._id });
    ws.closeUser(user._id);
    return { removed: 'account' };
  }
  const owner = user._id;
  const devices = await Device.find({ owner });
  for (const d of devices) {
    bridge.clearRetained(d);
    tickets.revoke(owner, d.deviceId);
  }
  const clips = await VideoClip.find({ owner });
  for (const c of clips) await clipStore.removeFile(c.filePath).catch(() => 0);
  const family = await User.find({ owner }).select('_id');
  await Promise.all([
    VideoClip.deleteMany({ owner }),
    AlertLog.deleteMany({ owner }),
    SafetyEvent.deleteMany({ owner }),
    DriverProfile.deleteMany({ owner }),
    EmergencyContact.deleteMany({ owner }),
    SystemConfig.deleteMany({ owner }),
    Device.deleteMany({ owner }),
    User.deleteMany({ owner }),
  ]);
  await User.deleteOne({ _id: owner });
  for (const u of [user, ...family]) ws.closeUser(u._id);
  return { removed: 'account', devices: devices.length, family: family.length, clips: clips.length };
}

async function findDevice(p) {
  return p.deviceRemoteId && /^[a-f\d]{24}$/i.test(p.deviceRemoteId) ? Device.findById(p.deviceRemoteId) : null;
}

const HANDLERS = {
  async suspend_user(p) {
    const u = await User.findById(p.userId).select('+refreshTokens');
    if (!u) return done({ missing: true });
    u.suspended = true;
    u.suspendReason = String(p.reason || '').slice(0, 300);
    u.refreshTokens = []; // signs out the app everywhere
    await u.save();
    ws.closeUser(u._id);
    return done();
  },

  async unsuspend_user(p) {
    const u = await User.findById(p.userId);
    if (!u) return done({ missing: true });
    u.suspended = false;
    u.suspendReason = '';
    await u.save();
    return done();
  },

  // The dashboard sends only the bcrypt hash of the new password.
  async reset_password(p) {
    if (typeof p.passwordHash !== 'string' || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(p.passwordHash)) {
      return fail('Invalid password hash');
    }
    const u = await User.findById(p.userId).select('+passwordHash +refreshTokens +failedLoginAttempts +lockUntil');
    if (!u) return fail('The account is no longer on this unit');
    u.passwordHash = p.passwordHash;
    u.refreshTokens = [];
    u.failedLoginAttempts = 0;
    u.lockUntil = null;
    await u.save();
    ws.closeUser(u._id);
    return done();
  },

  async delete_user(p) {
    const u = await User.findById(p.userId);
    if (!u) return done({ missing: true });
    return done(await deleteAccount(u));
  },

  async unlink_device(p) {
    const d = await findDevice(p);
    if (!d) return done({ missing: true });
    await d.deleteOne();
    bridge.clearRetained(d);
    tickets.revoke(d.owner, d.deviceId);
    ws.broadcast(d.owner, 'device_removed', { id: d.id });
    return done();
  },

  async rename_device(p) {
    const name = String(p.name || '').trim().slice(0, 60);
    if (!name) return fail('Empty name');
    const d = await findDevice(p);
    if (!d) return fail('The vehicle unit is no longer paired');
    d.name = name;
    await d.save();
    ws.broadcast(d.owner, 'device', d.toJSON());
    return done();
  },

  async set_detection(p) {
    if (typeof p.enabled !== 'boolean') return fail('enabled must be true or false');
    const d = await findDevice(p);
    if (!d) return fail('The vehicle unit is no longer paired');
    if (p.enabled && !d.online) return fail('The vehicle unit is offline');
    d.detectionEnabled = p.enabled;
    if (!p.enabled) {
      d.monitoring = false;
      d.currentState = 'safe';
    }
    await d.save();
    bridge.publishDetection(d);
    ws.broadcast(d.owner, 'device', d.toJSON());
    return done();
  },

  async update_settings(p) {
    const owner = p.ownerRemoteId;
    if (!owner || !/^[a-f\d]{24}$/i.test(owner) || !(await User.exists({ _id: owner }))) return fail('The owner is no longer on this unit');
    const values = p.values && typeof p.values === 'object' ? p.values : {};
    const cfg = (await SystemConfig.findOne({ owner })) || new SystemConfig({ owner });
    const allowed = SETTINGS_FIELDS.filter((k) => k !== 'ownerWhatsApp' && values[k] !== undefined);
    for (const k of allowed) {
      if (k === 'notifications') cfg.notifications = { ...cfg.notifications.toObject(), ...values.notifications };
      else cfg[k] = values[k];
    }
    await cfg.save(); // schema limits apply; a bad value fails the command
    await bridge.publishConfigForOwner(owner);
    ws.broadcast(owner, 'config', cfg.toJSON());
    return done({ revision: cfg.revision });
  },

  async resolve_event(p) {
    const e = p.eventRemoteId && /^[a-f\d]{24}$/i.test(p.eventRemoteId) ? await SafetyEvent.findById(p.eventRemoteId) : null;
    if (!e) return done({ missing: true });
    if (e.status === 'resolved') return done();
    const wasActive = e.status === 'active';
    e.status = 'resolved';
    e.resolvedAt = new Date();
    await e.save();
    if (wasActive) { // silence the buzzer on the unit
      const d = await Device.findById(e.device);
      if (d) bridge.sendAck(d, e.edgeEventId);
    }
    ws.broadcast(e.owner, 'event_update', e.toJSON());
    return done();
  },
};

// Results already worked out, in case the dashboard offers a command again
// (e.g. the answer was lost): it is reported again, not done twice.
const recent = new Map();

async function execute(cmd) {
  if (recent.has(cmd.id)) return recent.get(cmd.id);
  const handler = HANDLERS[cmd.type];
  let result;
  try {
    result = handler ? await handler(cmd.payload || {}) : fail(`Unknown command ${cmd.type}`);
  } catch (e) {
    result = fail(e.message);
  }
  result = { id: cmd.id, ...result };
  recent.set(cmd.id, result);
  if (recent.size > 500) recent.delete(recent.keys().next().value);
  console.log(`[dashboard] ${cmd.type}: ${result.ok ? 'done' : `failed (${result.error})`}`);
  return result;
}

// --- The sync loop --------------------------------------------------------------

let target = { url: config.dashboard.url, key: config.dashboard.key };
let timer = null;
let running = null;
let results = []; // command results not yet reported
let lastFullAt = 0; // a full id list on the first sync after start

async function post(body) {
  const res = await fetch(`${target.url}/api/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${target.key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) throw new Error(json?.error || `dashboard answered ${res.status}`);
  return json || {};
}

async function cycle() {
  const state = (await SyncState.findById(STATE_ID)) || new SyncState({ _id: STATE_ID });
  const cursors = { ...(state.cursors || {}) };
  let sent = 0;
  let received = 0;
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const body = { info: { version: pkg.version } };
      const next = {};
      let more = false;
      for (const kind of Object.keys(KINDS)) {
        const c = await changes(kind, cursors[kind]);
        if (c.items.length) body[kind] = c.items;
        next[kind] = c.cursor;
        sent += c.items.length;
        more ||= c.more;
      }
      const full = !more && Date.now() - lastFullAt >= FULL_EVERY_MS;
      if (full) body.ids = await allIds();
      const reporting = results;
      results = [];
      if (reporting.length) body.results = reporting;

      let reply;
      try {
        reply = await post(body);
      } catch (e) {
        results = [...reporting, ...results]; // report them next time
        throw e;
      }
      Object.assign(cursors, next);
      if (full) lastFullAt = Date.now();
      state.cursors = cursors;
      state.markModified('cursors');
      state.lastOkAt = new Date();
      state.lastError = null;
      await state.save();

      const commands = Array.isArray(reply.commands) ? reply.commands : [];
      received += commands.length;
      for (const cmd of commands) if (cmd && typeof cmd.id === 'string') results.push(await execute(cmd));
      // Report results (and anything the commands changed) straight away.
      if (!more && !results.length) break;
    }
    return { ok: true, sent, commands: received };
  } catch (e) {
    state.lastError = e.message;
    await state.save().catch(() => {});
    throw e;
  }
}

let lastLoggedError = null;
function run() {
  if (!running) {
    running = cycle()
      .then((r) => {
        if (lastLoggedError) console.log('[dashboard] sync working again');
        lastLoggedError = null;
        return r;
      })
      .catch((e) => {
        // Expected while the internet is down; logged once per kind of failure.
        if (e.message !== lastLoggedError) console.log(`[dashboard] sync failed: ${e.message}`);
        lastLoggedError = e.message;
        return { ok: false, error: e.message };
      })
      .finally(() => { running = null; });
  }
  return running;
}

function start() {
  if (!config.dashboard.enabled || timer) return;
  console.log(`[dashboard] syncing with ${target.url} every ${config.dashboard.intervalMs / 1000} s`);
  setTimeout(run, 5000).unref();
  timer = setInterval(run, config.dashboard.intervalMs);
  timer.unref();
}

function stop() {
  clearInterval(timer);
  timer = null;
}

// Tests: point at a fake dashboard; forget what was sent.
function setTarget(url, key) { target = { url, key }; }
function reset() { results = []; lastFullAt = 0; recent.clear(); }

module.exports = { start, stop, run, cycle, execute, setTarget, reset, KINDS };
