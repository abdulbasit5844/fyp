// End to end: this unit's backend syncing with the real admin dashboard
// (dashboard/server, started as a separate process with its own database).
// Covers merging accounts by email across two units, stats and search, and
// every admin command carried out on the unit.
process.env.MQTT_URL = 'disabled';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');

// Not execFileSync: a blocked event loop stops the in-memory MongoDB's log pipe being read.
const run = async (args, opts) => (await promisify(execFile)('node', args, opts)).stdout;
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

const DASH = path.join(__dirname, '..', '..', 'dashboard', 'server');
const haveDashboard = fs.existsSync(path.join(DASH, 'node_modules', 'express'));

const createApp = require('../src/app');
const bridge = require('../src/realtime/mqttBridge');
const sync = require('../src/services/dashboardSync');
const { User, Device, SafetyEvent, SystemConfig, EmergencyContact } = require('../src/models');

let piMongo; let dashMongo; let piServer; let dash; let piBase; let dashBase;
let cookie; let siteKey; let adminPassword;

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function call(base, method, url, { token, body, headers, cookie: c } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(c && { Cookie: c }),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}
const pi = (m, u, o) => call(piBase, m, u, o);
const admin = (m, u, o = {}) => call(dashBase, m, u, { cookie, ...o });
const edge = (deviceId, kind, payload) => bridge.handleMessage(`dms/${deviceId}/${kind}`, Buffer.from(JSON.stringify(payload)));
const syncNow = async () => {
  const r = await sync.cycle();
  assert.equal(r.ok, true);
  return r;
};

before(async () => {
  if (!haveDashboard) return;
  piMongo = await MongoMemoryServer.create();
  dashMongo = await MongoMemoryServer.create();
  await mongoose.connect(piMongo.getUri());
  await mongoose.syncIndexes();
  piServer = createApp().listen(0);
  piBase = `http://127.0.0.1:${piServer.address().port}`;

  const env = { ...process.env, NODE_ENV: 'development', MONGODB_URI: `${dashMongo.getUri()}dms_admin`, MQTT_URL: '' };
  const out = await run(['scripts/create-admin.js', 'boss@dashboard.test', 'Boss'], { cwd: DASH, env });
  adminPassword = out.match(/Password: (\S+)/)[1];
  siteKey = (await run(['scripts/create-unit.js', 'pi-site-1', 'Test unit'], { cwd: DASH, env })).match(/DASHBOARD_SYNC_KEY=(\S+)/)[1];

  const port = await freePort();
  dash = spawn('node', ['src/server.js'], { cwd: DASH, env: { ...env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  dash.stderr.on('data', (d) => process.stderr.write(`[dashboard] ${d}`));
  dashBase = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${dashBase}/api/health`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  sync.setTarget(dashBase, siteKey);
});

after(async () => {
  if (!haveDashboard) return;
  dash?.kill();
  piServer?.close();
  await mongoose.disconnect();
  await piMongo?.stop();
  await dashMongo?.stop();
});

const s = {}; // shared between steps
const opts = { skip: !haveDashboard && 'dashboard/server has no node_modules (npm install there)' };

test('a unit with an owner, a family member, a car, drivers, contacts and events syncs', opts, async () => {
  let r = await pi('POST', '/api/auth/register', { body: { name: 'Muneeb Khan', email: 'Owner@Fleet.com', password: 'password123' } });
  assert.equal(r.status, 201);
  s.token = r.body.accessToken;
  s.ownerPi = r.body.user.id;
  await edge('pi-car-1', 'status', { online: true, state: 'safe' });
  r = await pi('POST', '/api/devices', { token: s.token, body: { deviceId: 'pi-car-1', name: 'Corolla' } });
  assert.equal(r.status, 201);
  s.devicePi = r.body.id;
  await edge('pi-car-1', 'status', { online: true, state: 'safe', location: { lat: 33.6, lng: 73.0 } });
  r = await pi('POST', '/api/users/members', { token: s.token, body: { name: 'Sara', email: 'sara@fleet.com', password: 'password123' } });
  assert.equal(r.status, 201);
  s.familyPi = r.body.id;
  await pi('POST', '/api/contacts', { token: s.token, body: { name: 'Dad', phone: '+923001112223', priority: 1 } });
  r = await pi('POST', '/api/contacts', { token: s.token, body: { name: 'Uncle', phone: '+923001112224', priority: 2 } });
  s.contactPi = r.body.id;
  await pi('POST', '/api/drivers', { token: s.token, body: { displayName: 'Muneeb' } });
  const now = Date.now();
  await edge('pi-car-1', 'event', { eventId: 'd1', type: 'drowsiness', severity: 'critical', detectedAt: new Date(now - 60000).toISOString(), signals: { ear: 0.17 } });
  await edge('pi-car-1', 'event/escalate', { eventId: 'd1', location: { lat: 33.68, lng: 73.04 } });
  await edge('pi-car-1', 'event', { eventId: 'p1', type: 'looking_down', severity: 'warning', detectedAt: new Date(now - 30000).toISOString() });
  await edge('pi-car-1', 'event', { eventId: 'u1', type: 'unverified_driver', severity: 'critical', detectedAt: new Date(now).toISOString() });
  await SafetyEvent.updateOne({ edgeEventId: 'u1' }, { photo: '/9j/4AAQSkZJRgABAQ' });

  const first = await syncNow();
  assert.ok(first.sent >= 8, `sent ${first.sent}`);
  // Nothing new: the next cycle sends nothing but still checks in.
  assert.equal((await syncNow()).sent, 0);
});

test('admin sign-in: wrong password refused, session cookie works', opts, async () => {
  let r = await call(dashBase, 'POST', '/api/auth/login', { body: { email: 'boss@dashboard.test', password: 'nope' } });
  assert.equal(r.status, 401);
  assert.equal((await call(dashBase, 'GET', '/api/users')).status, 401);
  r = await call(dashBase, 'POST', '/api/auth/login', { body: { email: 'BOSS@dashboard.test', password: adminPassword } });
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly/i);
  assert.match(set, /SameSite=Strict/i);
  cookie = set.split(';')[0];
  assert.equal((await admin('GET', '/api/auth/me')).body.admin.email, 'boss@dashboard.test');
});

test('accounts are searchable by email or name and show their car and stats', opts, async () => {
  let r = await admin('GET', '/api/users?q=owner@fleet');
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 1);
  const u = r.body.items[0];
  assert.equal(u.email, 'owner@fleet.com');
  assert.equal(u.devices, 1);
  assert.equal(u.devicesOnline, 1);
  assert.equal(u.events30d, 3);
  assert.equal(u.critical30d, 2);
  assert.ok(u.risk.score > 0);
  s.owner = u.id;

  assert.equal((await admin('GET', '/api/users?q=MUNEEB')).body.total, 1);
  assert.equal((await admin('GET', '/api/users?q=sara')).body.items[0].role, 'family');
  assert.equal((await admin('GET', '/api/users?q=nobody-here')).body.total, 0);
  assert.equal((await admin('GET', '/api/users?q=.*')).body.total, 0); // regex characters are literal
  assert.equal((await admin('GET', '/api/users?role=family')).body.total, 1);

  r = await admin('GET', `/api/users/${s.owner}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.devices.length, 1);
  assert.equal(r.body.devices[0].name, 'Corolla');
  assert.equal(r.body.drivers.length, 1);
  assert.equal(r.body.contacts.length, 2);
  assert.equal(r.body.family.length, 1);
  assert.equal(r.body.stats.total, 3);
  assert.equal(r.body.stats.escalated, 2); // the drowsiness alert, and the unknown driver (owner told on WhatsApp)
  assert.equal(r.body.settings.length, 1);
  assert.equal(r.body.settings[0].values.phoneTopic, undefined); // the private topic stays on the unit
  s.device = r.body.devices[0].id;

  // A family member's page shows the owner's car.
  const sara = (await admin('GET', '/api/users?q=sara')).body.items[0];
  assert.equal(sara.devices, 1); // the owner's car
  assert.equal(sara.events30d, 3);
  s.family = sara.id;
  r = await admin('GET', `/api/users/${sara.id}`);
  assert.equal(r.body.devices.length, 1);
  assert.equal(r.body.vehiclesVia.email, 'owner@fleet.com');
  assert.ok(r.body.stats.risk.score > 0);

  r = await admin('GET', '/api/search?q=corolla');
  assert.equal(r.body.devices.length, 1);
  assert.equal(r.body.devices[0].owner.email, 'owner@fleet.com');
});

test('the same email on a second unit is one account with two cars', opts, async () => {
  let r = await admin('POST', '/api/admin/sites', { body: { siteId: 'pi-site-2', name: 'Second car' } });
  assert.equal(r.status, 201);
  s.key2 = r.body.key;
  assert.equal((await admin('POST', '/api/admin/sites', { body: { siteId: 'pi-site-2' } })).status, 409);
  const unit2 = (body) => call(dashBase, 'POST', '/api/sync', { token: s.key2, body });
  r = await unit2({
    users: [{ id: 'a'.repeat(24), email: 'OWNER@fleet.com', name: 'Muneeb Khan', role: 'owner', isActive: true, createdAt: '2026-01-01T00:00:00Z' }],
    devices: [{ id: 'b'.repeat(24), deviceId: 'pi-car-2', name: 'Civic', owner: 'a'.repeat(24), online: true }],
    events: [{ id: 'c'.repeat(24), owner: 'a'.repeat(24), device: 'b'.repeat(24), eventType: 'fatigue', severity: 'warning', status: 'resolved', detectedAt: new Date().toISOString() }],
  });
  assert.equal(r.status, 200);
  r = await admin('GET', '/api/users?q=owner@fleet.com');
  assert.equal(r.body.total, 1);
  assert.equal(r.body.items[0].devices, 2);
  assert.equal(r.body.items[0].units, 2);
  r = await admin('GET', `/api/users/${s.owner}`);
  assert.deepEqual(r.body.devices.map((d) => d.name).sort(), ['Civic', 'Corolla']);
  assert.equal(r.body.recentEvents[0].device.name, 'Civic');

  assert.equal((await call(dashBase, 'POST', '/api/sync', { token: 'pi-site-2.wrong', body: {} })).status, 401);
  assert.equal((await call(dashBase, 'POST', '/api/sync', { body: {} })).status, 401);
});

test('overview stats count everything', opts, async () => {
  const r = await admin('GET', '/api/stats/overview?days=7');
  assert.equal(r.status, 200);
  assert.equal(r.body.totals.accounts, 2);
  assert.equal(r.body.totals.devices, 2);
  assert.equal(r.body.totals.sites, 2);
  assert.equal(r.body.events.total, 4);
  assert.equal(r.body.events.escalated, 2);
  assert.equal(r.body.daily.length, 7);
  assert.equal(r.body.daily.reduce((n, d) => n + d.warning + d.critical, 0), 4);
  assert.equal(r.body.byType.length, 4);
  assert.equal(r.body.topRisk[0].email, 'owner@fleet.com');
  assert.ok(r.body.heatmap.length >= 1);
});

test('suspending an account signs it out on the unit and blocks sign-in until re-enabled', opts, async () => {
  let r = await admin('POST', `/api/users/${s.owner}/suspend`, { body: { reason: 'Unpaid' } });
  assert.equal(r.status, 200);
  r = await admin('GET', '/api/admin/commands?status=open');
  assert.equal(r.body.total, 2); // one per unit
  await syncNow();
  r = await pi('POST', '/api/auth/login', { body: { email: 'owner@fleet.com', password: 'password123' } });
  assert.equal(r.status, 403);
  assert.match(r.body.error, /suspended/);
  assert.equal((await pi('GET', '/api/devices', { token: s.token })).status, 401);
  r = await admin('GET', `/api/users/${s.owner}`);
  assert.equal(r.body.links.find((l) => l.site.siteId === 'pi-site-1').suspended, true);
  assert.equal(r.body.pendingCommands.length, 1); // the second unit has not synced yet

  await admin('POST', `/api/users/${s.owner}/unsuspend`);
  await syncNow();
  r = await pi('POST', '/api/auth/login', { body: { email: 'owner@fleet.com', password: 'password123' } });
  assert.equal(r.status, 200);
  s.token = r.body.accessToken;
});

test('a unit that missed a suspension is brought back in line', opts, async () => {
  await admin('POST', `/api/users/${s.family}/suspend`);
  // The admin cancels the queued command, but the account stays suspended:
  // the next sync shows the unit disagrees, so the dashboard queues it again.
  const open = (await admin('GET', '/api/admin/commands?status=open')).body.items;
  const cmd = open.find((c) => c.type === 'suspend_user' && c.summary.includes('sara'));
  assert.equal((await admin('POST', `/api/admin/commands/${cmd.id}/cancel`)).status, 200);
  await User.updateOne({ _id: s.familyPi }, { name: 'Sara K' }); // any change makes the unit send the account
  await syncNow();
  assert.equal((await User.findById(s.familyPi)).suspended, true);
  await admin('POST', `/api/users/${s.family}/unsuspend`);
  await syncNow();
  assert.equal((await User.findById(s.familyPi)).suspended, false);
});

test('an account already suspended on the unit stays suspended when the dashboard first sees it', opts, async () => {
  // Regression: the new dashboard account started as active, so the dashboard
  // sent the unit a command to re-enable it.
  const u = new User({ name: 'Already Suspended', email: 'already.suspended@unit.test', role: 'owner', suspended: true });
  await u.setPassword('Password123!');
  await u.save();
  await syncNow();
  const found = (await admin('GET', '/api/users?q=already.suspended')).body.items[0];
  assert.equal(found.suspended, true);
  const open = (await admin('GET', '/api/admin/commands?status=open')).body.items;
  assert.equal(open.some((c) => c.summary.includes('already.suspended')), false, 'dashboard queued a command');
  await syncNow();
  assert.equal((await User.findById(u._id)).suspended, true);
  // Clean up: the next full sync removes it from the dashboard.
  await User.deleteOne({ _id: u._id });
  sync.reset();
  await syncNow();
  assert.equal((await admin('GET', '/api/users?q=already.suspended')).body.items.length, 0);
});

test('password reset: the new password works on the unit, the old one does not', opts, async () => {
  const r = await admin('POST', `/api/users/${s.family}/reset-password`);
  assert.equal(r.status, 200);
  assert.ok(r.body.temporaryPassword.length >= 12);
  await syncNow();
  assert.equal((await pi('POST', '/api/auth/login', { body: { email: 'sara@fleet.com', password: 'password123' } })).status, 401);
  assert.equal((await pi('POST', '/api/auth/login', { body: { email: 'sara@fleet.com', password: r.body.temporaryPassword } })).status, 200);
  // The hash is not kept or shown once the unit has it.
  const cmds = (await admin('GET', '/api/admin/commands')).body.items;
  assert.ok(cmds.every((c) => c.payload === undefined));
});

test('car management: rename, alert settings, detection', opts, async () => {
  let r = await admin('PATCH', `/api/devices/${s.device}`, { body: { name: 'Family Corolla' } });
  assert.equal(r.status, 200);
  r = await admin('PATCH', `/api/devices/${s.device}/settings`, { body: { values: { earThreshold: 0.9 } } });
  assert.equal(r.status, 400);
  r = await admin('PATCH', `/api/devices/${s.device}/settings`, { body: { values: { earThreshold: 0.22, ackWindowSec: 20, notifications: { whatsapp: false } } } });
  assert.equal(r.status, 202);
  r = await admin('POST', `/api/devices/${s.device}/detection`, { body: { enabled: true } });
  assert.equal(r.status, 202);
  await syncNow();
  const d = await Device.findById(s.devicePi);
  assert.equal(d.name, 'Family Corolla');
  assert.equal(d.detectionEnabled, true);
  const cfg = await SystemConfig.findOne({ owner: s.ownerPi });
  assert.equal(cfg.earThreshold, 0.22);
  assert.equal(cfg.ackWindowSec, 20);
  assert.equal(cfg.notifications.whatsapp, false);
  assert.equal(cfg.notifications.push, true); // the others are kept
  r = await admin('GET', `/api/devices/${s.device}`);
  assert.equal(r.body.settings.values.earThreshold, 0.22);
  assert.equal(r.body.detectionEnabled, true);
  assert.equal(r.body.pendingCommands.length, 0);

  r = await admin('GET', '/api/devices?status=online');
  assert.equal(r.body.total, 2); // both units synced within the last 90 s
});

test('events: filter, review and resolve (also on the unit)', opts, async () => {
  let r = await admin('GET', '/api/events?type=looking_down');
  assert.equal(r.body.total, 1);
  const ev = r.body.items[0];
  assert.equal((await admin('GET', '/api/events?q=owner@fleet')).body.total, 4);
  assert.equal((await admin('GET', '/api/events?severity=critical')).body.total, 2);
  r = await admin('GET', '/api/events?type=unverified_driver');
  r = await admin('GET', `/api/events/${r.body.items[0].id}`);
  assert.equal(r.body.photo, '/9j/4AAQSkZJRgABAQ');
  r = await admin('GET', `/api/events/${(await admin('GET', '/api/events?escalated=true&type=drowsiness')).body.items[0].id}`);
  assert.ok(r.body.location.lat);

  r = await admin('PATCH', `/api/events/${ev.id}/review`, { body: { verdict: 'false_alarm', note: 'Looking at the radio' } });
  assert.equal(r.status, 200);
  assert.equal((await admin('GET', '/api/events?review=false_alarm')).body.total, 1);
  assert.equal((await admin('PATCH', `/api/events/${ev.id}/review`, { body: { verdict: 'maybe' } })).status, 400);

  r = await admin('POST', `/api/events/${ev.id}/resolve`);
  assert.equal(r.status, 200);
  assert.equal((await admin('POST', `/api/events/${ev.id}/resolve`)).status, 409);
  await syncNow();
  assert.equal((await SafetyEvent.findOne({ edgeEventId: 'p1' })).status, 'resolved');
  r = await admin('GET', `/api/events/${ev.id}`);
  assert.equal(r.body.status, 'resolved');
  assert.equal(r.body.review.verdict, 'false_alarm'); // the unit's update keeps the review

  r = await admin('GET', '/api/alerts');
  assert.equal(r.status, 200);
});

test('records deleted on the unit disappear from the dashboard', opts, async () => {
  assert.equal((await pi('DELETE', `/api/contacts/${s.contactPi}`, { token: s.token })).status, 204);
  sync.reset(); // the next sync sends the full id lists
  await syncNow();
  const r = await admin('GET', `/api/users/${s.owner}`);
  assert.equal(r.body.contacts.length, 1);
});

test('viewers can look but not change anything', opts, async () => {
  let r = await admin('POST', '/api/admin/admins', { body: { name: 'Viewer', email: 'viewer@dashboard.test', role: 'viewer' } });
  assert.equal(r.status, 201);
  r = await call(dashBase, 'POST', '/api/auth/login', { body: { email: 'viewer@dashboard.test', password: r.body.password } });
  const viewer = r.headers.get('set-cookie').split(';')[0];
  assert.equal((await call(dashBase, 'GET', '/api/users', { cookie: viewer })).status, 200);
  assert.equal((await call(dashBase, 'POST', `/api/users/${s.owner}/suspend`, { cookie: viewer })).status, 403);
  assert.equal((await call(dashBase, 'GET', '/api/admin/audit', { cookie: viewer })).body.total > 5, true);
});

test('admin passwords: change, recovery code and reset by another admin', opts, async () => {
  const email = 'forgetful@dashboard.test';
  const login = (password) => call(dashBase, 'POST', '/api/auth/login', { body: { email, password } });
  const session = (r) => r.headers.get('set-cookie').split(';')[0];
  const me = async (c) => (await call(dashBase, 'GET', '/api/auth/me', { cookie: c })).status;
  const reset = (body) => call(dashBase, 'POST', '/api/auth/reset-password', { body: { email, ...body } });

  let r = await admin('POST', '/api/admin/admins', { body: { name: 'Forgetful', email, role: 'admin' } });
  const { id } = r.body.admin;
  const first = r.body.password;
  const here = session(await login(first));
  const elsewhere = session(await login(first));

  // Changing it needs the current one, keeps this browser in and signs the others out.
  const change = (currentPassword) => call(dashBase, 'POST', '/api/auth/password', { cookie: here, body: { currentPassword, newPassword: 'second-password' } });
  assert.equal((await change('nope')).status, 400);
  r = await change(first);
  assert.equal(r.status, 200);
  const current = session(r);
  assert.equal(await me(current), 200);
  assert.equal(await me(here), 401);
  assert.equal(await me(elsewhere), 401);

  // Recovery code: needs the password to create, and is never sent back later.
  const newCode = (currentPassword) => call(dashBase, 'POST', '/api/auth/recovery-code', { cookie: current, body: { currentPassword } });
  assert.equal((await newCode('nope')).status, 400);
  r = await newCode('second-password');
  assert.equal(r.status, 201);
  const { code } = r.body;
  assert.match(code, /^([0-9A-Z]{5}-){3}[0-9A-Z]{5}$/);
  const listed = JSON.stringify((await admin('GET', '/api/admin/admins')).body);
  assert.ok(!/hash|sessionVersion/i.test(listed));

  // Forgot password: wrong details look the same; a short password does not use the code up.
  r = await reset({ code: 'AAAAA-AAAAA-AAAAA-AAAAA', newPassword: 'third-password' });
  const unknown = await reset({ email: 'nobody@dashboard.test', code, newPassword: 'third-password' });
  assert.deepEqual([r.status, r.body], [unknown.status, unknown.body]);
  assert.equal(r.status, 400);
  assert.equal((await reset({ email: { $gt: '' }, code: { $gt: '' }, newPassword: 'third-password' })).status, 400);
  assert.equal((await reset({ code, newPassword: 'short' })).status, 400);
  // Five wrong sign-ins lock the account; the code also unlocks it. Typed without dashes, in lower case.
  for (let i = 0; i < 5; i++) await login('wrong');
  assert.equal((await login('second-password')).status, 423);
  assert.equal((await reset({ code: code.replace(/-/g, ' ').toLowerCase(), newPassword: 'third-password' })).status, 200);
  assert.equal(await me(current), 401);
  assert.equal((await login('second-password')).status, 401);
  const third = session(await login('third-password'));
  assert.equal((await reset({ code, newPassword: 'fourth-password' })).status, 400, 'a code works once');

  // Another admin resets it: old password, sessions and recovery code all stop working.
  const spare = (await call(dashBase, 'POST', '/api/auth/recovery-code', { cookie: third, body: { currentPassword: 'third-password' } })).body.code;
  r = await admin('POST', `/api/admin/admins/${id}/reset-password`);
  assert.equal(r.status, 200);
  assert.equal(await me(third), 401);
  assert.equal((await login('third-password')).status, 401);
  assert.equal((await login(r.body.password)).status, 200);
  assert.equal((await reset({ code: spare, newPassword: 'fourth-password' })).status, 400);

  // Not for yourself, and not for viewers.
  const self = (await admin('GET', '/api/auth/me')).body.admin.id;
  assert.equal((await admin('POST', `/api/admin/admins/${self}/reset-password`)).status, 400);
  r = await admin('POST', '/api/admin/admins', { body: { name: 'Viewer 2', email: 'viewer2@dashboard.test', role: 'viewer' } });
  r = await call(dashBase, 'POST', '/api/auth/login', { body: { email: 'viewer2@dashboard.test', password: r.body.password } });
  assert.equal((await call(dashBase, 'POST', `/api/admin/admins/${id}/reset-password`, { cookie: session(r) })).status, 403);
  await admin('DELETE', `/api/admin/admins/${id}`);
});

test('unlinking a car and deleting accounts reach the unit', opts, async () => {
  let r = await admin('DELETE', `/api/devices/${s.device}`);
  assert.equal(r.status, 202);
  await syncNow();
  assert.equal(await Device.countDocuments({ deviceId: 'pi-car-1' }), 0);
  assert.equal((await admin('GET', `/api/devices/${s.device}`)).status, 404);

  r = await admin('DELETE', `/api/users/${s.family}`, { body: { confirm: 'wrong' } });
  assert.equal(r.status, 400);
  r = await admin('DELETE', `/api/users/${s.family}`, { body: { confirm: 'sara@fleet.com' } });
  assert.equal(r.status, 202);
  await syncNow();
  assert.equal(await User.countDocuments({ email: 'sara@fleet.com' }), 0);
  assert.equal((await admin('GET', `/api/users/${s.family}`)).status, 404);

  // The owner: removed with all their data from this unit at once; the
  // account stays (marked as being deleted) until the second unit confirms.
  r = await admin('DELETE', `/api/users/${s.owner}`, { body: { confirm: 'owner@fleet.com' } });
  assert.equal(r.status, 202);
  await syncNow();
  assert.equal(await User.countDocuments({ email: 'owner@fleet.com' }), 0);
  assert.equal(await SafetyEvent.countDocuments(), 0);
  assert.equal(await EmergencyContact.countDocuments(), 0);
  r = await admin('GET', `/api/users/${s.owner}`);
  assert.equal(r.body.pendingDelete, true);
  assert.equal(r.body.devices.length, 1); // the Civic on the second unit

  const unit2 = (body) => call(dashBase, 'POST', '/api/sync', { token: s.key2, body });
  r = await unit2({});
  const del = r.body.commands.find((c) => c.type === 'delete_user');
  assert.ok(del);
  await unit2({ results: [{ id: del.id, ok: true }] });
  assert.equal((await admin('GET', `/api/users/${s.owner}`)).status, 404);
  assert.equal((await admin('GET', '/api/stats/overview')).body.totals.accounts, 0);
});
