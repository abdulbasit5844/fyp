// Unit tests for the data models' own rules: validation, password handling,
// lockout and what is hidden from API responses. No database needed:
// documents are built in memory and checked with validateSync().
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { User, SystemConfig, EmergencyContact, SafetyEvent, Device, DriverProfile } = require('../src/models');
const { LIMITS } = require('../src/models/constants');

const id = () => new mongoose.Types.ObjectId();
const errors = (doc) => Object.keys(doc.validateSync()?.errors || {});

test('user: email is required, checked and lower-cased; role must be known', () => {
  assert.deepEqual(errors(new User({ name: 'A', passwordHash: 'x', email: 'Ali.Khan@Example.COM ' })), []);
  assert.equal(new User({ email: 'Ali.Khan@Example.COM ' }).email, 'ali.khan@example.com');
  assert.ok(errors(new User({ name: 'A', passwordHash: 'x', email: 'not-an-email' })).includes('email'));
  assert.ok(errors(new User({ name: 'A', passwordHash: 'x', email: 'a@b.co', role: 'superuser' })).includes('role'));
  assert.ok(errors(new User({ email: 'a@b.co' })).includes('name'));
});

test('user: passwords shorter than the minimum are refused; stored only as a bcrypt hash', async () => {
  const u = new User({ name: 'A', email: 'a@b.co' });
  await assert.rejects(u.setPassword('short'), /at least 8/);
  await u.setPassword('long-enough-1');
  assert.match(u.passwordHash, /^\$2[aby]\$12\$/); // bcrypt, cost 12
  assert.equal(await u.comparePassword('long-enough-1'), true);
  assert.equal(await u.comparePassword('long-enough-2'), false);
});

test('user: five failed sign-ins lock the account for 15 minutes; a good one clears the count', () => {
  const u = new User({ name: 'A', email: 'a@b.co', passwordHash: 'x' });
  for (let i = 0; i < LIMITS.maxFailedLogins - 1; i++) u.registerFailedLogin();
  assert.equal(u.isLocked, false);
  u.registerFailedLogin();
  assert.equal(u.isLocked, true);
  const minutes = (u.lockUntil - Date.now()) / 60000;
  assert.ok(minutes > 14.9 && minutes <= 15, `locked for ${minutes} min`);
  u.registerSuccessfulLogin();
  assert.equal(u.isLocked, false);
  assert.equal(u.failedLoginAttempts, 0);
  assert.ok(u.lastLoginAt instanceof Date);
});

test('user: password hash, refresh tokens and lockout never appear in API output', () => {
  const json = new User({ name: 'A', email: 'a@b.co', passwordHash: 'secret', failedLoginAttempts: 3, refreshTokens: [] }).toJSON();
  for (const k of ['passwordHash', 'refreshTokens', 'failedLoginAttempts', 'lockUntil', 'fcmTokens', '_id', '__v']) {
    assert.equal(k in json, false, `${k} leaked`);
  }
  assert.ok(json.id);
});

test('alert settings: every threshold stays within the SRS limits', () => {
  const owner = id();
  assert.deepEqual(errors(new SystemConfig({ owner })), []);
  const defaults = new SystemConfig({ owner });
  assert.equal(defaults.earThreshold, 0.25);
  assert.equal(defaults.ackWindowSec, 15);
  for (const [field, bad] of [['earThreshold', 0.5], ['earThreshold', 0.1], ['ackWindowSec', 2], ['ackWindowSec', 60],
    ['headPoseThresholdDeg', 90], ['alertSensitivity', 0], ['alertSensitivity', 6], ['earSustainSec', 11]]) {
    assert.ok(errors(new SystemConfig({ owner, [field]: bad })).includes(field), `${field}=${bad} accepted`);
  }
  assert.ok(errors(new SystemConfig({ owner, ownerWhatsApp: '03001234567' })).includes('ownerWhatsApp'));
  assert.deepEqual(errors(new SystemConfig({ owner, ownerWhatsApp: '+923001234567' })), []);
  assert.match(defaults.phoneTopic, /^dms-[\w-]{20}$/); // private, unguessable ntfy topic
});

test('emergency contact: phone must be international format; priority 1 to 5', () => {
  const owner = id();
  assert.deepEqual(errors(new EmergencyContact({ owner, name: 'Abbu', phone: '+923001234567' })), []);
  for (const phone of ['03001234567', '+92300', '+0923001234567', '923001234567']) {
    assert.ok(errors(new EmergencyContact({ owner, name: 'Abbu', phone })).includes('phone'), phone);
  }
  assert.ok(errors(new EmergencyContact({ owner, name: 'Abbu', phone: '+923001234567', priority: 6 })).includes('priority'));
  assert.ok(errors(new EmergencyContact({ owner, name: 'Abbu', phone: '+923001234567', email: 'nope' })).includes('email'));
});

test('safety event: type, severity and status must be known; location must be real coordinates', () => {
  const base = { edgeEventId: 'e1', owner: id(), device: id(), eventType: 'drowsiness', severity: 'critical', detectedAt: new Date() };
  assert.deepEqual(errors(new SafetyEvent(base)), []);
  assert.equal(new SafetyEvent(base).status, 'active');
  assert.ok(errors(new SafetyEvent({ ...base, eventType: 'sneezing' })).includes('eventType'));
  assert.ok(errors(new SafetyEvent({ ...base, severity: 'info' })).includes('severity'));
  assert.ok(errors(new SafetyEvent({ ...base, status: 'closed' })).includes('status'));
  assert.ok(errors(new SafetyEvent({ ...base, location: { coordinates: [200, 10] } })).some((e) => e.startsWith('location')));
  assert.ok(errors(new SafetyEvent({ ...base, signals: { perclos: 1.5 } })).some((e) => e.startsWith('signals')));
});

test('safety event: "action taken" says what happened, for the app', () => {
  const base = { edgeEventId: 'e1', owner: id(), device: id(), eventType: 'drowsiness', severity: 'critical', detectedAt: new Date() };
  assert.equal(new SafetyEvent(base).actionTaken, 'Alert raised');
  assert.equal(new SafetyEvent({ ...base, acknowledgedAt: new Date() }).actionTaken, 'Acknowledged by driver');
  assert.equal(new SafetyEvent({ ...base, escalatedAt: new Date() }).actionTaken, 'Emergency contacts notified');
  assert.equal(new SafetyEvent({ ...base, eventType: 'unverified_driver', escalatedAt: new Date() }).actionTaken, 'Owner alerted on WhatsApp');
  const json = new SafetyEvent({ ...base, escalatedAt: new Date() }).toJSON();
  assert.equal(json.escalated, true);
  assert.equal(json.acknowledged, false);
});

test('device and driver: state and identity values are checked; face data stays private', () => {
  assert.deepEqual(errors(new Device({ deviceId: 'pi-1', owner: id() })), []);
  assert.ok(errors(new Device({ deviceId: 'pi-1', owner: id(), currentState: 'asleep' })).includes('currentState'));
  assert.ok(errors(new Device({ deviceId: 'pi-1', owner: id(), identity: 'maybe' })).includes('identity'));
  const driver = new DriverProfile({ owner: id(), displayName: 'Basit', faceEmbeddings: [{ vector: Array(128).fill(0.1), model: 'sface' }] });
  assert.deepEqual(errors(driver), []);
  assert.equal(driver.enrolled, true);
  assert.equal('faceEmbeddings' in driver.toJSON(), false);
  const tooShort = new DriverProfile({ owner: id(), displayName: 'X', faceEmbeddings: [{ vector: [1, 2, 3], model: 'sface' }] });
  assert.ok(errors(tooShort).some((e) => e.startsWith('faceEmbeddings')));
});
