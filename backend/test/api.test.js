// End-to-end API tests against an in-memory MongoDB. MQTT traffic from the
// edge is simulated by calling the bridge's message handler directly.
process.env.MQTT_URL = 'disabled';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

const clipsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-clips-'));
process.env.CLIPS_DIR = clipsDir;

const createApp = require('../src/app');
const bridge = require('../src/realtime/mqttBridge');
const { User } = require('../src/models');
const notify = require('../src/services/notificationService');
const ws = require('../src/realtime/wsHub');
const whatsapp = require('../src/services/whatsappService');
const config = require('../src/config');
const networkLocation = require('../src/services/networkLocation');

let mongo; let server; let base;

const api = async (method, url, { token, body, headers } = {}) => {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
};

const edge = (deviceId, kind, payload) =>
  bridge.handleMessage(`dms/${deviceId}/${kind}`, Buffer.from(JSON.stringify(payload)));

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await mongoose.syncIndexes();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongo.stop();
  fs.rmSync(clipsDir, { recursive: true, force: true });
});

const state = {};

test('registration validates input and rejects duplicates', async () => {
  let r = await api('POST', '/api/auth/register', { body: { name: 'A', email: 'bad', password: 'password123' } });
  assert.equal(r.status, 400);
  r = await api('POST', '/api/auth/register', { body: { name: 'A', email: 'a@x.com', password: 'short' } });
  assert.equal(r.status, 400);

  r = await api('POST', '/api/auth/register', { body: { name: 'Muneeb', email: 'Owner@X.com', password: 'password123' } });
  assert.equal(r.status, 201);
  assert.ok(r.body.accessToken && r.body.refreshToken);
  assert.equal(r.body.user.email, 'owner@x.com');
  assert.equal(r.body.user.passwordHash, undefined);
  Object.assign(state, { token: r.body.accessToken, refresh: r.body.refreshToken });

  r = await api('POST', '/api/auth/register', { body: { name: 'B', email: 'owner@x.com', password: 'password123' } });
  assert.equal(r.status, 409);
});

test('login, refresh rotation and lockout', async () => {
  let r = await api('POST', '/api/auth/login', { body: { email: 'owner@x.com', password: 'password123' } });
  assert.equal(r.status, 200);

  r = await api('POST', '/api/auth/refresh', { body: { refreshToken: state.refresh } });
  assert.equal(r.status, 200);
  const reused = await api('POST', '/api/auth/refresh', { body: { refreshToken: state.refresh } });
  assert.equal(reused.status, 401, 'old refresh token must be revoked');
  state.token = r.body.accessToken;

  await api('POST', '/api/auth/register', { body: { name: 'L', email: 'lock@x.com', password: 'password123' } });
  for (let i = 0; i < 4; i += 1) {
    r = await api('POST', '/api/auth/login', { body: { email: 'lock@x.com', password: 'wrong-pass' } });
    assert.equal(r.status, 401);
  }
  r = await api('POST', '/api/auth/login', { body: { email: 'lock@x.com', password: 'wrong-pass' } });
  assert.equal(r.status, 423);
  r = await api('POST', '/api/auth/login', { body: { email: 'lock@x.com', password: 'password123' } });
  assert.equal(r.status, 423, 'correct password still blocked while locked');
});

test('protected routes need a valid token', async () => {
  assert.equal((await api('GET', '/api/contacts')).status, 401);
  assert.equal((await api('GET', '/api/contacts', { token: 'garbage' })).status, 401);
});

test('emergency contacts: CRUD, max 5, min 1', async () => {
  const { token } = state;
  const ids = [];
  for (let i = 1; i <= 5; i += 1) {
    const r = await api('POST', '/api/contacts', { token, body: { name: `C${i}`, phone: `+92300000000${i}`, priority: i, owner: 'hacker' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    ids.push(r.body.id);
  }
  let r = await api('POST', '/api/contacts', { token, body: { name: 'C6', phone: '+923000000006' } });
  assert.equal(r.status, 400);

  r = await api('POST', '/api/contacts', { token, body: { name: 'Bad', phone: '0300' } });
  assert.equal(r.status, 400);

  r = await api('PATCH', `/api/contacts/${ids[0]}`, { token, body: { name: 'Dad' } });
  assert.equal(r.body.name, 'Dad');

  for (const id of ids.slice(1)) assert.equal((await api('DELETE', `/api/contacts/${id}`, { token })).status, 204);
  r = await api('DELETE', `/api/contacts/${ids[0]}`, { token });
  assert.equal(r.status, 409, 'last contact cannot be removed');
});

test('system config: defaults, bounds, revision', async () => {
  const { token } = state;
  let r = await api('GET', '/api/config', { token });
  assert.equal(r.body.earThreshold, 0.25);
  assert.equal(r.body.headPitchThresholdDeg, 20);
  assert.equal(r.body.revision, 1);

  r = await api('PATCH', '/api/config', { token, body: { earThreshold: 0.5 } });
  assert.equal(r.status, 400);
  r = await api('PATCH', '/api/config', { token, body: { headPoseThresholdDeg: 15 } });
  assert.equal(r.status, 400, 'head turn limit starts at 20° (FR5.4)');

  r = await api('PATCH', '/api/config', { token, body: { earThreshold: 0.22, ackWindowSec: 10, notifications: { smsFallback: true } } });
  assert.equal(r.status, 200);
  assert.equal(r.body.earThreshold, 0.22);
  assert.equal(r.body.notifications.push, true, 'partial update keeps other flags');
  assert.equal(r.body.notifications.smsFallback, true);
  assert.equal(r.body.revision, 2);
});

test('edge flow: pair, status, event, ack, escalation, clip', async () => {
  const { token } = state;
  await edge('pi-test', 'status', { online: true, state: 'safe' });
  let r = await api('GET', '/api/devices/discover', { token });
  assert.deepEqual(r.body.map((d) => d.deviceId), ['pi-test']);

  r = await api('POST', '/api/devices', { token, body: { deviceId: 'pi-test', name: 'Corolla' } });
  assert.equal(r.status, 201);

  await edge('pi-test', 'status', { online: true, state: 'warning', monitoring: true, location: { lat: 33.68, lng: 73.04 } });
  r = await api('GET', '/api/devices', { token });
  assert.equal(r.body[0].currentState, 'warning');
  assert.equal(r.body[0].online, true);

  // Start / Stop detecting from the app.
  const devId = r.body[0].id;
  assert.equal(r.body[0].detectionEnabled, false, 'stopped until the user presses Start');
  r = await api('POST', `/api/devices/${devId}/detection`, { token, body: { enabled: 'yes' } });
  assert.equal(r.status, 400);
  r = await api('POST', `/api/devices/${devId}/detection`, { token, body: { enabled: true } });
  assert.equal(r.body.detectionEnabled, true);
  r = await api('POST', `/api/devices/${devId}/detection`, { token, body: { enabled: false } });
  assert.equal(r.body.detectionEnabled, false);
  assert.equal(r.body.currentState, 'safe');

  // Live view: the app gets the RTSP URL; MediaMTX asks us who may watch.
  r = await api('POST', `/api/devices/${devId}/live`, { token, body: { enabled: true } });
  assert.equal(r.status, 200);
  const m = /^rtsp:\/\/live:([\w-]+)@127\.0\.0\.1:8554\/pi-test$/.exec(r.body.url);
  assert.ok(m, r.body.url);
  const ticket = m[1];
  assert.ok(`live:${ticket}`.length < 128, 'fits FFmpeg\'s RTSP credential limit');
  assert.equal(r.body.fps, 60);
  assert.deepEqual(r.body.qualities.map((q) => `${q.name}@${q.fps}`), ['480p@60', '720p@46', '1080p@30']);
  r = await api('POST', `/api/devices/${devId}/live`, { token, body: { enabled: true, quality: '720p' } });
  assert.equal(r.body.resolution, '1280x720');
  assert.equal(r.body.fps, 46);
  assert.equal((await api('POST', `/api/devices/${devId}/live`, { token, body: { enabled: true, quality: '4k' } })).status, 400);
  r = await api('POST', `/api/devices/${devId}/live`, { token, body: { enabled: true } }); // keep-alive
  assert.ok(r.body.url.includes(ticket), 'keep-alive keeps the same URL');
  const streamAuth = (body) => api('POST', '/api/stream/auth', { body });
  assert.equal((await streamAuth({ action: 'read', path: 'pi-test', password: ticket })).status, 200);
  assert.equal((await streamAuth({ action: 'read', path: 'pi-test', password: token })).status, 401);
  assert.equal((await streamAuth({ action: 'read', path: 'someone-elses-car', password: ticket })).status, 401);
  await api('POST', `/api/devices/${devId}/live`, { token, body: { enabled: false } });
  assert.equal((await streamAuth({ action: 'read', path: 'pi-test', password: ticket })).status, 401, 'closed: ticket revoked');
  assert.equal((await streamAuth({ action: 'publish', path: 'pi-test', ip: '127.0.0.1' })).status, 200);
  assert.equal((await streamAuth({ action: 'publish', path: 'pi-test', ip: '10.0.0.9' })).status, 401);

  // Event 1: acknowledged from the app.
  const detectedAt = new Date().toISOString();
  await edge('pi-test', 'event', { eventId: 'e1', type: 'drowsiness', severity: 'critical', detectedAt, signals: { ear: 0.18, sustainedMs: 2400 } });
  await edge('pi-test', 'event', { eventId: 'e1', type: 'drowsiness', severity: 'critical', detectedAt }); // duplicate
  r = await api('GET', '/api/events/active', { token });
  assert.equal(r.body.length, 1);
  const e1 = r.body[0].id;

  r = await api('POST', `/api/events/${e1}/acknowledge`, { token });
  assert.equal(r.body.status, 'acknowledged');
  assert.equal(r.body.acknowledgedVia, 'mobile_app');

  // A late escalation for an acknowledged event is ignored.
  await edge('pi-test', 'event/escalate', { eventId: 'e1', location: { lat: 1, lng: 2 } });
  r = await api('GET', `/api/events/${e1}`, { token });
  assert.equal(r.body.status, 'acknowledged');

  // Event 2: escalated with GPS, contacts notified (push/SMS fail: not configured; email is captured).
  const sent = [];
  notify.setMailTransport({ sendMail: async (m) => { sent.push(m); return { messageId: 'mail-1' }; } });
  const waSent = [];
  whatsapp.setTestSender(async (phone, text) => { waSent.push({ phone, text }); return { ok: true, id: 'wa-1' }; });
  const [dad] = (await api('GET', '/api/contacts', { token })).body;
  await api('PATCH', `/api/contacts/${dad.id}`, { token, body: { email: 'dad@example.com' } });
  await edge('pi-test', 'event', { eventId: 'e2', type: 'inattention', severity: 'critical', detectedAt: new Date().toISOString() });
  await edge('pi-test', 'event/escalate', { eventId: 'e2', location: { lat: 33.6844, lng: 73.0479, accuracyM: 5 } });
  await new Promise((res) => setTimeout(res, 300)); // let notification logging finish
  r = await api('GET', '/api/events?limit=10', { token });
  assert.equal(r.body.total, 2);
  const e2 = r.body.items.find((e) => e.status === 'escalated');
  assert.ok(e2);
  assert.deepEqual(e2.location.coordinates, [73.0479, 33.6844]);
  assert.equal(e2.actionTaken, 'Emergency contacts notified');
  r = await api('GET', `/api/events/${e2.id}`, { token });
  assert.ok(r.body.notifications.some((n) => n.alertType === 'escalation' && n.recipientContact?.name === 'Dad'));
  const mailed = r.body.notifications.find((n) => n.channel === 'email');
  assert.equal(mailed.deliveryStatus, 'sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'dad@example.com');
  // FR6.3: the escalation carries the GPS location as a Google Maps link.
  assert.match(sent[0].html, /maps\.google\.com\/\?q=33\.684400,73\.047900/, 'Maps link in the email');
  assert.match(sent[0].text, /Location: https:\/\/maps\.google\.com\/\?q=33\.684400,73\.047900/, 'Maps link in the plain-text email');
  notify.setMailTransport(null);
  // WhatsApp: one message per contact, to their phone number.
  assert.equal(r.body.notifications.find((n) => n.channel === 'whatsapp').deliveryStatus, 'sent');
  assert.deepEqual(waSent.map((m) => m.phone), [dad.phone]);
  assert.match(waSent[0].text, /EMERGENCY ALERT/);
  assert.match(waSent[0].text, /Location: https:\/\/maps\.google\.com\/\?q=33\.684400,73\.047900/, 'Maps link in the WhatsApp message');
  whatsapp.setTestSender(null);

  // No GPS fix: the escalation falls back to the Wi-Fi estimate, labelled as approximate.
  config.geolocation.enabled = true;
  networkLocation.setLast({ lat: 33.7, lng: 73.05, accuracyM: 42, source: 'wifi', capturedAt: new Date() });
  const waNoGps = [];
  whatsapp.setTestSender(async (phone, text) => { waNoGps.push(text); return { ok: true, id: 'wa-2' }; });
  await edge('pi-test', 'event', { eventId: 'w1', type: 'drowsiness', severity: 'critical', detectedAt: new Date().toISOString() });
  await edge('pi-test', 'event/escalate', { eventId: 'w1', location: null });
  await new Promise((res) => setTimeout(res, 300));
  r = await api('GET', '/api/events?limit=20', { token });
  const w1 = r.body.items.find((e) => e.status === 'escalated' && e.location?.source === 'wifi');
  assert.ok(w1, 'escalation stored with the Wi-Fi location');
  assert.deepEqual(w1.location.coordinates, [73.05, 33.7]);
  assert.match(waNoGps[0], /Approximate location \(from nearby Wi-Fi, ±42 m\): https:\/\/maps\.google\.com\/\?q=33\.700000,73\.050000/);
  // Only an IP-based area is known: still a link, with a clear warning.
  networkLocation.setLast({ lat: 33.6, lng: 73.0, accuracyM: 10000, source: 'ip', area: 'Islamabad', capturedAt: new Date() });
  await edge('pi-test', 'event', { eventId: 'w2', type: 'drowsiness', severity: 'critical', detectedAt: new Date().toISOString() });
  await edge('pi-test', 'event/escalate', { eventId: 'w2' });
  await new Promise((res) => setTimeout(res, 300));
  assert.match(waNoGps[1], /Approximate area only \(Islamabad\), from the internet connection; may be several km off: https:\/\/maps\.google\.com\/\?q=33\.600000,73\.000000/);
  // Nothing known at all.
  networkLocation.setLast(null);
  await edge('pi-test', 'event', { eventId: 'w3', type: 'drowsiness', severity: 'critical', detectedAt: new Date().toISOString() });
  networkLocation.setScanner(async () => '');
  const realFetch = global.fetch;
  global.fetch = async () => { throw new Error('offline'); };
  await edge('pi-test', 'event/escalate', { eventId: 'w3' });
  await new Promise((res) => setTimeout(res, 300));
  global.fetch = realFetch;
  assert.match(waNoGps[2], /Location: not available/);
  config.geolocation.enabled = false;
  whatsapp.setTestSender(null);

  // The driver recovers: an open critical alert clears to resolved, but a
  // later "resolve" never overwrites an acknowledged alert.
  await edge('pi-test', 'event', { eventId: 'r1', type: 'drowsiness', severity: 'critical', detectedAt: new Date().toISOString() });
  await edge('pi-test', 'event/resolve', { eventId: 'r1' });
  r = await api('GET', '/api/events?type=drowsiness&severity=critical&limit=1', { token });
  assert.equal(r.body.items[0].status, 'resolved');
  await edge('pi-test', 'event/resolve', { eventId: 'e1' });
  r = await api('GET', `/api/events/${e1}`, { token });
  assert.equal(r.body.status, 'acknowledged');

  // Physical button ack on event 3.
  await edge('pi-test', 'event', { eventId: 'e3', type: 'emotional_distress', severity: 'warning', detectedAt: new Date().toISOString() });
  await edge('pi-test', 'event/ack', { eventId: 'e3' });
  r = await api('GET', '/api/events?type=emotional_distress', { token });
  assert.equal(r.body.items[0].acknowledgedVia, 'edge_button');

  // Clip for event 2, then range request.
  const file = path.join(clipsDir, 'e2.mp4');
  fs.writeFileSync(file, Buffer.alloc(1000, 7));
  await edge('pi-test', 'clip', { eventId: 'e2', filePath: file, sizeBytes: 1000, status: 'available' });
  r = await api('GET', `/api/events/${e2.id}`, { token });
  const clipId = r.body.videoClip.id;
  assert.equal(r.body.videoClip.filePath, undefined, 'file path is not exposed');

  r = await api('GET', `/api/clips/${clipId}/stream`, { token, headers: { Range: 'bytes=100-199' } });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 100-199/1000');

  // A clip path outside CLIPS_DIR is refused.
  await edge('pi-test', 'event', { eventId: 'e4', type: 'drowsiness', severity: 'warning', detectedAt: new Date().toISOString() });
  await edge('pi-test', 'clip', { eventId: 'e4', filePath: '/etc/passwd', status: 'available' });
  r = await api('GET', '/api/events?limit=1', { token });
  r = await api('GET', `/api/clips/${r.body.items[0].videoClip.id}/stream`, { token });
  assert.equal(r.status, 403);
});

test('unknown driver: photo to the app, then WhatsApp with the photo to the owner only', async () => {
  const { token } = state;
  const waSent = [];
  whatsapp.setTestSender(async (phone, text, image) => { waSent.push({ phone, text, image }); return { ok: true, id: 'wa-2' }; });
  let r = await api('PATCH', '/api/config', { token, body: { ownerWhatsApp: '12345' } });
  assert.equal(r.status, 400);
  r = await api('PATCH', '/api/config', { token, body: { ownerWhatsApp: '+923001112233' } });
  assert.equal(r.body.ownerWhatsApp, '+923001112233');

  await edge('pi-test', 'status', { online: true, state: 'safe', monitoring: false, identity: 'unknown' });
  r = await api('GET', '/api/devices', { token });
  assert.equal(r.body[0].identity, 'unknown');
  assert.equal(r.body[0].monitoring, false);
  assert.equal(r.body[0].driverPresent, true, 'present unless the unit says otherwise');
  await edge('pi-test', 'status', { online: true, state: 'safe', driverPresent: false });
  assert.equal((await api('GET', '/api/devices', { token })).body[0].driverPresent, false);

  const photo = Buffer.from('fake-jpeg').toString('base64');
  await edge('pi-test', 'event', {
    eventId: 'u1', type: 'unverified_driver', severity: 'critical', detectedAt: new Date().toISOString(),
    description: "Unknown person in the driver's seat (best match 0.05)", photo,
  });
  await new Promise((res) => setTimeout(res, 300)); // let the WhatsApp delivery finish
  r = await api('GET', '/api/events?type=unverified_driver', { token });
  const u1 = r.body.items[0];
  assert.equal(u1.status, 'escalated', 'no acknowledgment window for an unknown driver');
  assert.equal(u1.actionTaken, 'Owner alerted on WhatsApp');
  assert.equal(u1.photo, undefined, 'photos stay out of the event list');
  r = await api('GET', `/api/events/${u1.id}`, { token });
  assert.equal(r.body.photo, photo);
  assert.deepEqual(waSent.map((m) => m.phone), ['+923001112233'], 'the owner only, not the emergency contacts');
  assert.equal(waSent[0].image.toString(), 'fake-jpeg');
  assert.match(waSent[0].text, /UNKNOWN DRIVER/);
  assert.equal(r.body.notifications.find((n) => n.channel === 'whatsapp').deliveryStatus, 'sent');
  whatsapp.setTestSender(null);
});

test('no internet on the unit: escalation messages wait and go out when it is back', async () => {
  const { token } = state;
  const { AlertLog } = require('../src/models');
  notify.setQuickRetryMs(5);
  let online = false;
  const waSent = [];
  whatsapp.setTestSender(async (phone, text) => {
    if (!online) return { ok: false, error: 'WhatsApp is offline (no internet on the vehicle unit?)', offline: true };
    waSent.push({ phone, text });
    return { ok: true, id: 'wa-late' };
  });
  const broadcasts = [];
  const realBroadcast = ws.broadcast;
  ws.broadcast = (owner, type, data) => broadcasts.push({ type, data });
  try {
    await edge('pi-test', 'event', { eventId: 'off1', type: 'drowsiness', severity: 'critical', detectedAt: new Date().toISOString() });
    await edge('pi-test', 'event/escalate', { eventId: 'off1', location: { lat: 33.6844, lng: 73.0479 } });
    await new Promise((res) => setTimeout(res, 300));
    let r = await api('GET', '/api/events?limit=50', { token });
    const ev = r.body.items.find((e) => e.status === 'escalated' && e.eventType === 'drowsiness');
    r = await api('GET', `/api/events/${ev.id}`, { token });
    let wa = r.body.notifications.find((n) => n.channel === 'whatsapp');
    assert.equal(wa.deliveryStatus, 'pending', 'kept, not given up');
    assert.equal(wa.retry, undefined, 'the stored message is not exposed');
    // Not configured is not something the internet fixes: that stays failed.
    assert.equal(r.body.notifications.find((n) => n.channel === 'email').deliveryStatus, 'failed');
    assert.equal(waSent.length, 0);

    // Still offline: nothing sent, still waiting.
    const later = (min) => new Date(Date.now() + min * 60 * 1000);
    await notify.retryPending(later(1));
    assert.equal((await AlertLog.findById(wa.id)).deliveryStatus, 'pending');

    // Internet back: sent once, marked as delayed, the app is told.
    online = true;
    await notify.retryPending(later(2));
    await notify.retryPending(later(3));
    assert.equal(waSent.length, 1, 'sent exactly once');
    assert.match(waSent[0].text, /Delayed: the vehicle unit had no internet/);
    assert.match(waSent[0].text, /EMERGENCY ALERT/);
    r = await api('GET', `/api/events/${ev.id}`, { token });
    wa = r.body.notifications.find((n) => n.channel === 'whatsapp');
    assert.equal(wa.deliveryStatus, 'sent');
    const update = broadcasts.find((b) => b.type === 'escalation_delivery' && b.data.eventId === ev.id && b.data.notifications.some((n) => n.channel === 'whatsapp' && n.deliveryStatus === 'sent'));
    assert.ok(update, 'the app sees the delivery change');
    assert.equal(update.data.notifications.find((n) => n.channel === 'whatsapp').recipientContact.name, 'Dad');

    // A message that waited too long is given up on, with the reason.
    online = false;
    await edge('pi-test', 'event', { eventId: 'off2', type: 'inattention', severity: 'critical', detectedAt: new Date().toISOString() });
    await edge('pi-test', 'event/escalate', { eventId: 'off2' });
    await new Promise((res) => setTimeout(res, 300));
    const pending = await AlertLog.findOne({ deliveryStatus: 'pending', channel: 'whatsapp' });
    assert.ok(pending);
    await notify.retryPending(new Date(Date.now() + 7 * 60 * 60 * 1000));
    const gaveUp = await AlertLog.findById(pending.id);
    assert.equal(gaveUp.deliveryStatus, 'failed');
    assert.match(gaveUp.error, /gave up/);
  } finally {
    ws.broadcast = realBroadcast;
    whatsapp.setTestSender(null);
    notify.setQuickRetryMs(2000);
  }
});

test('phone notifications (ntfy): alerts and escalations ring the phone; escalations can be switched off', async () => {
  const { token } = state;
  const rang = [];
  notify.setPhoneSender(async (topic, msg) => { rang.push({ topic, ...msg }); return { ok: true, id: `n${rang.length}` }; });
  try {
    let r = await api('GET', '/api/config', { token });
    const topic = r.body.phoneTopic;
    assert.match(topic, /^dms-[A-Za-z0-9_-]{20}$/, 'a private random topic');
    assert.equal(r.body.phoneServer, 'https://ntfy.sh');
    assert.equal(r.body.notifications.escalationPush, true, 'on by default');

    // A test notification from Settings.
    r = await api('POST', '/api/config/phone-test', { token });
    assert.equal(r.status, 200);
    assert.equal(rang.pop().topic, topic);

    // A critical alert rings at top priority; its escalation too, with the map link.
    await edge('pi-test', 'event', { eventId: 'ph1', type: 'drowsiness', severity: 'critical', detectedAt: new Date().toISOString() });
    await new Promise((res) => setTimeout(res, 100));
    assert.equal(rang.length, 1);
    assert.equal(rang[0].topic, topic);
    assert.equal(rang[0].priority, 5);
    assert.match(rang[0].title, /CRITICAL: Drowsiness detected/);
    await edge('pi-test', 'event/escalate', { eventId: 'ph1', location: { lat: 33.6844, lng: 73.0479 } });
    await new Promise((res) => setTimeout(res, 300));
    const esc = rang.find((m) => /EMERGENCY/.test(m.title));
    assert.ok(esc, 'the escalation rang the phone');
    assert.equal(esc.priority, 5);
    assert.equal(esc.click, 'https://maps.google.com/?q=33.684400,73.047900');
    r = await api('GET', '/api/events?limit=1', { token });
    r = await api('GET', `/api/events/${r.body.items[0].id}`, { token });
    assert.equal(r.body.notifications.find((n) => n.alertType === 'escalation' && n.channel === 'phone').deliveryStatus, 'sent');

    // Switched off: the next escalation does not ring the phone (the alert itself still does).
    r = await api('PATCH', '/api/config', { token, body: { notifications: { escalationPush: false } } });
    assert.equal(r.body.notifications.escalationPush, false);
    assert.equal(r.body.notifications.push, true, 'other switches unchanged');
    rang.length = 0;
    await edge('pi-test', 'event', { eventId: 'ph2', type: 'inattention', severity: 'critical', detectedAt: new Date().toISOString() });
    await edge('pi-test', 'event/escalate', { eventId: 'ph2' });
    await new Promise((res) => setTimeout(res, 300));
    assert.deepEqual(rang.map((m) => m.title), ['CRITICAL: Driver not watching the road']);
    await api('PATCH', '/api/config', { token, body: { notifications: { escalationPush: true } } });

    // A new topic replaces the old one; family members cannot change it.
    r = await api('POST', '/api/config/phone-topic', { token });
    assert.notEqual(r.body.phoneTopic, topic);
  } finally {
    notify.setPhoneSender(null);
  }
});

test('face enrollment: request, live progress, result', async () => {
  const { token } = state;
  const sent = [];
  const realBroadcast = ws.broadcast;
  ws.broadcast = (owner, type, data) => sent.push({ type, data });
  try {
    let r = await api('POST', '/api/drivers', { token, body: { displayName: 'Ali' } });
    const driverId = r.body.id;
    for (const action of ['preview', 'capture', 'cancel']) {
      r = await api('POST', `/api/drivers/${driverId}/enroll`, { token, body: { action } });
      assert.equal(r.status, 202, action);
    }
    r = await api('POST', `/api/drivers/${driverId}/enroll`, { token, body: { action: 'explode' } });
    assert.equal(r.status, 400);

    // The live view is relayed to the app (with the preview) and nothing is stored yet.
    const view = { mode: 'preview', samples: 0, needed: 5, faceVisible: false, secondsLeft: 100, preview: 'abc' };
    await edge('pi-test', 'enrollment', { driverId, status: 'progress', ...view });
    assert.deepEqual(sent.find((m) => m.type === 'enrollment_progress').data, { driverId, ...view });
    r = await api('GET', '/api/drivers', { token });
    assert.equal(r.body.find((d) => d.id === driverId).enrolled, false);

    // A failure is reported without storing anything.
    await edge('pi-test', 'enrollment', { driverId, status: 'failed', ok: false, error: 'No person detected in the camera' });
    assert.deepEqual(sent.at(-1), { type: 'enrollment', data: { driverId, ok: false, error: 'No person detected in the camera' } });

    // Success stores the embedding and the photo.
    await edge('pi-test', 'enrollment', { driverId, status: 'done', ok: true, model: 'sface', vector: Array(128).fill(0.1), photo: 'jpegdata' });
    assert.equal(sent.at(-1).data.ok, true);
    assert.equal(sent.at(-1).data.photo, 'jpegdata');
    r = await api('GET', '/api/drivers', { token });
    const ali = r.body.find((d) => d.id === driverId);
    assert.equal(ali.enrolled, true);
    assert.equal(ali.photo, 'jpegdata');
  } finally {
    ws.broadcast = realBroadcast;
  }
});

test('face enrollment from phone camera or gallery photos', async () => {
  const { token } = state;
  const bridge = require('../src/realtime/mqttBridge');
  const sentToUnit = [];
  const realRequest = bridge.requestPhotoEnrollment;
  bridge.requestPhotoEnrollment = (device, driver, photos) => sentToUnit.push({ deviceId: device.deviceId, driverId: driver.id, photos });
  const broadcasts = [];
  const realBroadcast = ws.broadcast;
  ws.broadcast = (owner, type, data) => broadcasts.push({ type, data });
  // Small real-looking images: the backend checks the first bytes, the unit reads the face.
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]).toString('base64');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]).toString('base64');
  try {
    const driverId = (await api('POST', '/api/drivers', { token, body: { displayName: 'Sara' } })).body.id;
    const url = `/api/drivers/${driverId}/enroll-photos`;

    // Checked before anything reaches the unit.
    for (const [body, why] of [
      [{}, 'no photos'],
      [{ photos: [] }, 'empty'],
      [{ photos: Array(6).fill(jpeg) }, 'more than 5'],
      [{ photos: ['%%%not-base64'] }, 'not base64'],
      [{ photos: [Buffer.from('GIF89a-not-allowed').toString('base64')] }, 'not JPEG/PNG/WebP'],
    ]) {
      assert.equal((await api('POST', url, { token, body })).status, 400, why);
    }
    assert.equal(sentToUnit.length, 0);

    // Accepted: the photos go to the unit as they are (a data: URL prefix is removed).
    let r = await api('POST', url, { token, body: { photos: [`data:image/jpeg;base64,${jpeg}`, png] } });
    assert.equal(r.status, 202);
    assert.deepEqual(sentToUnit, [{ deviceId: 'pi-test', driverId, photos: [jpeg, png] }]);

    // A large body (several phone photos) is allowed on this route only.
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(1.5 * 1024 * 1024, 1)]).toString('base64');
    r = await api('POST', url, { token, body: { photos: [big, big] } });
    assert.equal(r.status, 202, 'about 4 MB of photos');
    r = await api('POST', '/api/contacts', { token, body: { name: 'x'.repeat(2 * 1024 * 1024), phone: '+15550100000' } });
    assert.equal(r.status, 413, 'other routes keep the 1 MB limit');

    // Only the owner, and only while signed in.
    assert.equal((await api('POST', url, { body: { photos: [jpeg] } })).status, 401);

    // The unit's answer: stored like a camera enrollment, with what was used and why not.
    await edge('pi-test', 'enrollment', {
      driverId, status: 'done', ok: true, source: 'photos', model: 'sface', vector: Array(128).fill(0.2),
      photo: 'facecrop', used: 1, rejected: [{ index: 1, reason: 'no face found' }],
    });
    const result = broadcasts.filter((m) => m.type === 'enrollment').at(-1).data;
    assert.deepEqual(result, {
      driverId, ok: true, error: undefined, photo: 'facecrop', source: 'photos', used: 1,
      rejected: [{ index: 1, reason: 'no face found' }],
    });
    const sara = (await api('GET', '/api/drivers', { token })).body.find((d) => d.id === driverId);
    assert.equal(sara.enrolled, true);
    assert.equal(sara.photo, 'facecrop');

    // Unit offline: refused at once instead of waiting for an answer that never comes.
    await edge('pi-test', 'status', { online: false });
    r = await api('POST', url, { token, body: { photos: [jpeg] } });
    assert.equal(r.status, 409);
    await edge('pi-test', 'status', { online: true, state: 'safe' });
  } finally {
    bridge.requestPhotoEnrollment = realRequest;
    ws.broadcast = realBroadcast;
  }
});

test('another owner cannot see or touch this data', async () => {
  const other = await api('POST', '/api/auth/register', { body: { name: 'Eve', email: 'eve@x.com', password: 'password123' } });
  const token = other.body.accessToken;
  const mine = await api('GET', '/api/events', { token: state.token });
  const id = mine.body.items[0].id;
  assert.equal((await api('GET', `/api/events/${id}`, { token })).status, 404);
  assert.equal((await api('GET', '/api/events', { token })).body.total, 0);
  assert.equal((await api('POST', '/api/devices', { token, body: { deviceId: 'pi-test' } })).status, 409);
});

test('family members see owner data but cannot change settings', async () => {
  let r = await api('POST', '/api/users/members', { token: state.token, body: { name: 'Sis', email: 'sis@x.com', password: 'password123' } });
  assert.equal(r.status, 201);
  r = await api('POST', '/api/auth/login', { body: { email: 'sis@x.com', password: 'password123' } });
  const token = r.body.accessToken;
  assert.equal((await api('GET', '/api/events', { token })).body.total, 13); // incl. the unknown-driver, no-internet, phone and no-GPS events
  assert.equal((await api('PATCH', '/api/config', { token, body: { earThreshold: 0.2 } })).status, 403);
});

test('deactivated users lose access immediately', async () => {
  const admin = new User({ name: 'Admin', email: 'admin@x.com', role: 'admin' });
  await admin.setPassword('password123');
  await admin.save();
  const adminToken = (await api('POST', '/api/auth/login', { body: { email: 'admin@x.com', password: 'password123' } })).body.accessToken;

  const eve = await User.findOne({ email: 'eve@x.com' });
  const eveToken = (await api('POST', '/api/auth/login', { body: { email: 'eve@x.com', password: 'password123' } })).body.accessToken;
  assert.equal((await api('PATCH', `/api/users/${eve.id}`, { token: eveToken, body: { isActive: false } })).status, 403);
  assert.equal((await api('PATCH', `/api/users/${eve.id}`, { token: adminToken, body: { isActive: false } })).status, 200);
  assert.equal((await api('GET', '/api/auth/me', { token: eveToken })).status, 401);
});

test('owner manages members: reset a member password, guests cannot start live view', async () => {
  let r = await api('POST', '/api/users/members', { token: state.token, body: { name: 'Guest', email: 'guest@x.com', password: 'password123', role: 'guest' } });
  assert.equal(r.status, 201);
  const guestId = r.body.id;
  const old = (await api('POST', '/api/auth/login', { body: { email: 'guest@x.com', password: 'password123' } })).body;
  // Guests cannot open the live camera (the app hides it for them too).
  const [device] = (await api('GET', '/api/devices', { token: old.accessToken })).body;
  assert.equal((await api('POST', `/api/devices/${device.id}/live`, { token: old.accessToken, body: { enabled: true } })).status, 403);

  r = await api('PATCH', `/api/users/members/${guestId}`, { token: state.token, body: { password: 'short' } });
  assert.equal(r.status, 400, 'too short');
  r = await api('PATCH', `/api/users/members/${guestId}`, { token: state.token, body: { password: 'brand-new-pass' } });
  assert.equal(r.status, 200);
  assert.equal((await api('POST', '/api/auth/login', { body: { email: 'guest@x.com', password: 'password123' } })).status, 401);
  assert.equal((await api('POST', '/api/auth/login', { body: { email: 'guest@x.com', password: 'brand-new-pass' } })).status, 200);
  // The reset ended the old sessions.
  assert.equal((await api('POST', '/api/auth/refresh', { body: { refreshToken: old.refreshToken } })).status, 401);
  // Only the owner of that member can do this.
  r = await api('PATCH', `/api/users/members/${guestId}`, { token: old.accessToken, body: { password: 'hijacked-pass' } });
  assert.equal(r.status, 403);
});

test('a signed-in user changes their own password', async () => {
  await api('POST', '/api/auth/register', { body: { name: 'Pat', email: 'pat@x.com', password: 'password123' } });
  const s = (await api('POST', '/api/auth/login', { body: { email: 'pat@x.com', password: 'password123' } })).body;
  let r = await api('POST', '/api/auth/me/password', { token: s.accessToken, body: { currentPassword: 'wrong-one', newPassword: 'another-pass' } });
  assert.equal(r.status, 400);
  r = await api('POST', '/api/auth/me/password', { token: s.accessToken, body: { currentPassword: 'password123', newPassword: 'another-pass' } });
  assert.equal(r.status, 200);
  assert.ok(r.body.refreshToken, 'this device gets a fresh session');
  assert.equal((await api('POST', '/api/auth/refresh', { body: { refreshToken: s.refreshToken } })).status, 401, 'old sessions end');
  assert.equal((await api('POST', '/api/auth/login', { body: { email: 'pat@x.com', password: 'another-pass' } })).status, 200);
});

test('active alerts and live events carry the driver name', async () => {
  const [device] = (await api('GET', '/api/devices', { token: state.token })).body;
  const driver = (await api('POST', '/api/drivers', { token: state.token, body: { displayName: 'Basit' } })).body;
  const seen = [];
  const orig = ws.broadcast;
  ws.broadcast = (owner, type, data) => { seen.push({ type, data }); };
  try {
    await edge(device.deviceId, 'event', { eventId: 'named-1', type: 'drowsiness', severity: 'warning', detectedAt: new Date().toISOString(), driverId: driver.id });
  } finally {
    ws.broadcast = orig;
  }
  assert.equal(seen.find((m) => m.type === 'event').data.driver.displayName, 'Basit');
  const active = (await api('GET', '/api/events/active', { token: state.token })).body;
  assert.equal(active.find((e) => e.driver?.displayName === 'Basit')?.status, 'active');
});

test('owner deletes selected events or the whole log, with clip files; alerts in progress stay', async () => {
  // A fresh owner with their own unit, so other tests' data is untouched.
  const owner = (await api('POST', '/api/auth/register', { body: { name: 'Del', email: 'del@x.com', password: 'password123' } })).body;
  const token = owner.accessToken;
  await edge('pi-del', 'status', { online: true, state: 'safe' });
  assert.equal((await api('POST', '/api/devices', { token, body: { deviceId: 'pi-del', name: 'Del car' } })).status, 201);

  const at = (s) => new Date(Date.now() - s * 1000).toISOString();
  for (const [id, type, sev, ago] of [['d1', 'drowsiness', 'critical', 50], ['d2', 'yawning', 'warning', 40],
    ['d3', 'inattention', 'warning', 30], ['d4', 'drowsiness', 'critical', 20]]) {
    await edge('pi-del', 'event', { eventId: id, type, severity: sev, detectedAt: at(ago) });
    if (id !== 'd4') await edge('pi-del', 'event/resolve', { eventId: id });
  }
  await edge('pi-del', 'event/ack', { eventId: 'd1' });
  const files = {};
  for (const id of ['d1', 'd2', 'd3']) {
    files[id] = path.join(clipsDir, `${id}.mp4`);
    fs.writeFileSync(files[id], Buffer.alloc(2000, 1));
    await edge('pi-del', 'clip', { eventId: id, filePath: files[id], sizeBytes: 2000, status: 'available' });
  }

  let r = await api('GET', '/api/events/storage', { token });
  assert.deepEqual(r.body, { events: 4, clips: 3, clipBytes: 6000 });
  const byType = async (t) => (await api('GET', `/api/events?type=${t}`, { token })).body.items;
  const [yawn] = await byType('yawning');

  // Family members and guests cannot delete the owner's log.
  await api('POST', '/api/users/members', { token, body: { name: 'Fam', email: 'fam-del@x.com', password: 'password123', role: 'family' } });
  const fam = (await api('POST', '/api/auth/login', { body: { email: 'fam-del@x.com', password: 'password123' } })).body;
  assert.equal((await api('POST', '/api/events/delete', { token: fam.accessToken, body: { all: true } })).status, 403);

  assert.equal((await api('POST', '/api/events/delete', { token, body: {} })).status, 400);
  assert.equal((await api('POST', '/api/events/delete', { token, body: { ids: [] } })).status, 400);

  // Delete one selected event: its record, clip record and file go.
  r = await api('POST', '/api/events/delete', { token, body: { ids: [yawn.id] } });
  assert.deepEqual(r.body, { deleted: 1, clipsDeleted: 1, bytesFreed: 2000, keptActive: 0 });
  assert.equal(fs.existsSync(files.d2), false, 'clip file removed from disk');
  assert.equal((await api('GET', `/api/events/${yawn.id}`, { token })).status, 404);

  // Someone else's ids are ignored.
  const other = (await api('GET', '/api/events?limit=1', { token: state.token })).body.items[0];
  r = await api('POST', '/api/events/delete', { token, body: { ids: [other.id] } });
  assert.equal(r.body.deleted, 0);
  assert.equal((await api('GET', `/api/events/${other.id}`, { token: state.token })).status, 200);

  // Delete with a filter: only critical events; the active one (d4) is kept.
  r = await api('POST', '/api/events/delete', { token, body: { all: true, severity: 'critical' } });
  assert.deepEqual(r.body, { deleted: 1, clipsDeleted: 1, bytesFreed: 2000, keptActive: 1 });
  assert.equal(fs.existsSync(files.d1), false);
  assert.equal(fs.existsSync(files.d3), true, 'the warning was not selected');

  // Clear everything left.
  r = await api('POST', '/api/events/delete', { token, body: { all: true } });
  assert.equal(r.body.deleted, 1);
  assert.equal(r.body.keptActive, 1);
  r = await api('GET', '/api/events', { token });
  assert.deepEqual(r.body.items.map((e) => e.status), ['active']);

  // A clip that finishes saving after its event was deleted does not stay on disk.
  const late = path.join(clipsDir, 'late.mp4');
  fs.writeFileSync(late, Buffer.alloc(10));
  await edge('pi-del', 'clip', { eventId: 'd2', filePath: late, status: 'available' });
  assert.equal(fs.existsSync(late), false);
  assert.deepEqual((await api('GET', '/api/events/storage', { token })).body, { events: 1, clips: 0, clipBytes: 0 });
});

test('owner turns the vehicle unit off or restarts it safely; nobody else can', async () => {
  const power = require('../src/services/systemPower');
  const done = [];
  let allowed = true;
  power.setRunner({ allowed: async () => allowed, exec: async (a) => { done.push(a); } });
  try {
    let r = await api('POST', '/api/system/power', { token: state.token, body: { action: 'format-disk' } });
    assert.equal(r.status, 400);

    r = await api('POST', '/api/system/power', { token: state.token, body: { action: 'poweroff' } });
    assert.equal(r.status, 202);
    assert.match(r.body.message, /unplug/);
    await new Promise((res) => setTimeout(res, 1700)); // it acts just after replying
    assert.deepEqual(done, ['poweroff']);

    // Not set up on the Pi yet: a clear error, and nothing happens.
    allowed = false;
    r = await api('POST', '/api/system/power', { token: state.token, body: { action: 'reboot' } });
    assert.equal(r.status, 503);
    assert.match(r.body.error, /power-safety\.sh/);
    allowed = true;

    // A family member cannot.
    const fam = await api('POST', '/api/auth/login', { body: { email: 'sis@x.com', password: 'password123' } });
    if (fam.status === 200) {
      r = await api('POST', '/api/system/power', { token: fam.body.accessToken, body: { action: 'poweroff' } });
      assert.equal(r.status, 403);
    }
    r = await api('POST', '/api/system/power', { body: { action: 'poweroff' } });
    assert.equal(r.status, 401);
    await new Promise((res) => setTimeout(res, 1700));
    assert.deepEqual(done, ['poweroff'], 'only the owner\'s request ran');
  } finally {
    power.setRunner(null);
  }
});
