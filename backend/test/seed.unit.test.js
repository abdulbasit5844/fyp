// Unit tests for the seed data generator (scripts/seed.js): enough users, every
// record valid for its model, the links between records consistent, and the
// same data on every run. No database needed.
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const models = require('../src/models');
const { build, SEED_EMAIL } = require('../scripts/seed');

const data = build('$2a$10$abcdefghijklmnopqrstuv0123456789012345678901234567890');
const ids = (list) => new Set(list.map((x) => String(x._id)));

test('at least 100 users, mostly owners, with family members and guests', () => {
  assert.ok(data.users.length >= 100, `${data.users.length} users`);
  const roles = data.users.reduce((m, u) => ({ ...m, [u.role]: (m[u.role] || 0) + 1 }), {});
  assert.ok(roles.owner > roles.family && roles.family > 0 && roles.guest > 0, JSON.stringify(roles));
  assert.equal(new Set(data.users.map((u) => u.email)).size, data.users.length, 'emails must be unique');
  for (const u of data.users) assert.match(u.email, SEED_EMAIL); // how seed:clear finds them
});

test('every generated record passes its model\'s validation', () => {
  const check = (Model, list) => {
    for (const doc of list) {
      const err = new Model(doc).validateSync();
      assert.equal(err, undefined, `${Model.modelName}: ${err?.message}`);
    }
  };
  check(models.User, data.users);
  check(models.Device, data.devices);
  check(models.DriverProfile, data.drivers);
  check(models.EmergencyContact, data.contacts);
  check(models.SystemConfig, data.configs);
  check(models.SafetyEvent, data.events);
  check(models.AlertLog, data.alerts);
});

test('links are consistent: family belongs to an owner, cars/events/alerts to existing records', () => {
  const users = ids(data.users);
  const owners = new Set(data.users.filter((u) => u.role === 'owner').map((u) => String(u._id)));
  for (const u of data.users.filter((x) => x.role !== 'owner')) assert.ok(owners.has(String(u.owner)), 'member without owner');
  const devices = ids(data.devices);
  const drivers = ids(data.drivers);
  const events = ids(data.events);
  for (const d of data.devices) assert.ok(owners.has(String(d.owner)));
  for (const e of data.events) {
    assert.ok(users.has(String(e.owner)) && devices.has(String(e.device)));
    if (e.driver) assert.ok(drivers.has(String(e.driver)));
  }
  for (const a of data.alerts) assert.ok(events.has(String(a.event)));
  assert.equal(new Set(data.devices.map((d) => d.deviceId)).size, data.devices.length, 'deviceIds must be unique');
  assert.equal(new Set(data.events.map((e) => e.edgeEventId)).size, data.events.length, 'edgeEventIds must be unique');
});

test('each owner has alert settings, exactly one primary driver and 1 to 5 contacts', () => {
  for (const owner of data.users.filter((u) => u.role === 'owner')) {
    const o = String(owner._id);
    assert.equal(data.configs.filter((c) => String(c.owner) === o).length, 1);
    assert.equal(data.drivers.filter((d) => String(d.owner) === o && d.isPrimary).length, 1);
    const n = data.contacts.filter((c) => String(c.owner) === o).length;
    assert.ok(n >= 1 && n <= 5, `${n} contacts`);
  }
});

test('events look real: in the past, mixed types, drowsiness mostly at night, critical ones answered or escalated', () => {
  const now = Date.now();
  assert.ok(data.events.length > 500);
  for (const e of data.events) assert.ok(e.detectedAt.getTime() <= now);
  const types = new Set(data.events.map((e) => e.eventType));
  for (const t of ['drowsiness', 'inattention', 'looking_down', 'yawning', 'fatigue']) assert.ok(types.has(t), t);
  const drowsy = data.events.filter((e) => e.eventType === 'drowsiness');
  const night = drowsy.filter((e) => { const h = e.detectedAt.getHours(); return h >= 22 || h <= 5; });
  assert.ok(night.length / drowsy.length > 0.6, `${night.length}/${drowsy.length} at night`);
  for (const e of data.events.filter((x) => x.severity === 'critical' && x.status !== 'active')) {
    assert.ok(e.acknowledgedAt || e.escalatedAt, 'critical event neither acknowledged nor escalated');
  }
  for (const e of data.events.filter((x) => x.escalatedAt)) {
    assert.ok(data.alerts.some((a) => String(a.event) === String(e._id) && a.alertType === 'escalation'), 'escalation without messages');
  }
});

test('every record counts as just changed, so the dashboard sync picks it up', () => {
  // Regression: backdated updatedAt kept seeded users and events off the dashboard
  // of a unit that had synced before.
  const recent = Date.now() - 60000;
  for (const list of [data.users, data.devices, data.events, data.alerts]) {
    for (const x of list) assert.ok(!x.updatedAt || x.updatedAt.getTime() > recent, 'backdated updatedAt');
  }
});

test('the same data on every run', () => {
  // build() continues the random sequence, so compare two fresh processes' worth via a re-require.
  delete require.cache[require.resolve('../scripts/seed')];
  const again = require('../scripts/seed').build('x');
  assert.deepEqual(again.users.map((u) => u.email), data.users.map((u) => u.email));
  assert.equal(again.events.length, data.events.length);
});
