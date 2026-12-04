const { SystemConfig } = require('../models');
const pick = require('../utils/pick');
const bridge = require('../realtime/mqttBridge');
const ws = require('../realtime/wsHub');
const appConfig = require('../config');
const notify = require('../services/notificationService');

const FIELDS = [
  'earThreshold',
  'earSustainSec',
  'headPoseThresholdDeg',
  'headPitchThresholdDeg',
  'headPoseSustainSec',
  'emotionSustainSec',
  'ackWindowSec',
  'alertSensitivity',
  'videoRecordingEnabled',
  'ownerWhatsApp',
  'notifications',
];

async function getOrCreate(owner) {
  const cfg = (await SystemConfig.findOne({ owner })) || (await SystemConfig.create({ owner }));
  if (!cfg.phoneTopic) { // settings saved before phone notifications existed
    cfg.phoneTopic = SystemConfig.newPhoneTopic();
    await cfg.save();
  }
  return cfg;
}

// Settings plus where the phones subscribe for notifications.
const shape = (cfg) => ({ ...cfg.toJSON(), phoneServer: appConfig.ntfy.url });

async function get(req, res) {
  res.json(shape(await getOrCreate(req.ownerId)));
}

// A new private topic: phones on the old one stop getting notifications.
async function newPhoneTopic(req, res) {
  const cfg = await getOrCreate(req.ownerId);
  cfg.phoneTopic = SystemConfig.newPhoneTopic();
  await cfg.save();
  ws.broadcast(req.ownerId, 'config', shape(cfg));
  res.json(shape(cfg));
}

// Lets the user check the ntfy app is set up before a real alert.
async function testPhone(req, res) {
  const cfg = await getOrCreate(req.ownerId);
  const r = await notify.sendPhone(cfg.phoneTopic, {
    title: 'Test notification',
    body: 'Phone notifications from your Driver Monitoring System are working.',
    priority: 5, // like a real escalation, so the test shows what an emergency looks like
    tags: ['white_check_mark'],
  }).catch((e) => ({ ok: false, error: e.message }));
  if (!r.ok) console.warn('[notify] test notification failed:', r.error);
  res.status(r.ok ? 200 : 502).json(r.ok ? { message: 'Sent' } : { error: r.error });
}

// FR7.3 – saved settings are pushed to the owner's edge devices immediately.
async function update(req, res) {
  const cfg = await getOrCreate(req.ownerId);
  const updates = pick(req.body, FIELDS);
  if (updates.notifications) {
    updates.notifications = { ...cfg.notifications.toObject(), ...updates.notifications };
  }
  cfg.set(updates);
  await cfg.save();
  await bridge.publishConfigForOwner(req.ownerId);
  ws.broadcast(req.ownerId, 'config', shape(cfg));
  res.json(shape(cfg));
}

module.exports = { get, update, newPhoneTopic, testPhone };
