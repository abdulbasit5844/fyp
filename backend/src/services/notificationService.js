const fs = require('fs');
const dns = require('dns');
const http = require('http');
const https = require('https');
const config = require('../config');
const { User, EmergencyContact, AlertLog, SystemConfig } = require('../models');
const whatsapp = require('./whatsappService');
const ws = require('../realtime/wsHub');

// --- Providers (both optional; missing credentials are logged, not fatal) ---

let messaging = null;
function fcm() {
  if (messaging !== null) return messaging;
  messaging = false;
  if (!config.firebaseServiceAccount) {
    console.warn('[notify] FIREBASE_SERVICE_ACCOUNT not set; push notifications disabled');
    return messaging;
  }
  try {
    // Modular API (firebase-admin 14 removed the old admin.credential / admin.messaging()).
    const { initializeApp, cert } = require('firebase-admin/app');
    const { getMessaging } = require('firebase-admin/messaging');
    const creds = JSON.parse(fs.readFileSync(config.firebaseServiceAccount, 'utf8'));
    messaging = getMessaging(initializeApp({ credential: cert(creds) }));
  } catch (e) {
    console.error('[notify] Firebase init failed:', e.message);
  }
  return messaging;
}

async function sendPush(tokens, { title, body, data }) {
  const m = fcm();
  if (!m) return { ok: false, error: 'Push not configured' };
  if (!tokens.length) return { ok: false, error: 'Recipient has no registered device' };
  const res = await m.sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: Object.fromEntries(Object.entries(data || {}).map(([k, v]) => [k, String(v)])),
    android: { priority: 'high', notification: { channelId: 'dms_alerts', sound: 'default' } },
  });
  // Forget tokens Firebase says are dead.
  const dead = res.responses
    .map((r, i) => (!r.success && /registration-token-not-registered|invalid-argument/.test(r.error?.code) ? tokens[i] : null))
    .filter(Boolean);
  if (dead.length) await User.updateMany({}, { $pull: { fcmTokens: { $in: dead } } });
  return res.successCount > 0
    ? { ok: true, id: res.responses.find((r) => r.success)?.messageId }
    : { ok: false, error: res.responses[0]?.error?.message || 'All sends failed' };
}

// Phone notification through ntfy: a POST to the household's private topic; the
// ntfy app on the phone rings, even with the screen off.
let phoneSender = null;
async function sendPhone(topic, { title, body, priority = 4, tags, click, actions }) {
  if (phoneSender) return phoneSender(topic, { title, body, priority, tags, click, actions });
  if (!config.ntfy.enabled) return { ok: false, error: 'Phone notifications not configured' };
  if (!topic) return { ok: false, error: 'Phone notifications not configured: no topic' };
  const res = await postToAnyAddress(config.ntfy.url, { topic, title, message: body, priority, tags, click, actions });
  if (res.error) return { ok: false, error: `Could not reach ${config.ntfy.url}: ${res.error}` };
  return res.status < 300 ? { ok: true, id: res.json.id } : { ok: false, error: res.json.error || `ntfy HTTP ${res.status}` };
}

// ntfy.sh answers on several addresses and some networks cannot reach one of
// them (connection reset). Try each address in turn and put one that failed
// last for an hour, instead of failing whenever DNS hands out the bad one.
const badAddresses = new Map(); // address -> time it failed
const BAD_FOR_MS = 60 * 60 * 1000;

async function postToAnyAddress(url, payload) {
  const u = new URL(url);
  let addrs;
  try {
    addrs = await dns.promises.lookup(u.hostname, { all: true });
  } catch (e) {
    return { error: e.code || e.message };
  }
  const now = Date.now();
  const isBad = (a) => now - (badAddresses.get(a.address) || -Infinity) < BAD_FOR_MS;
  addrs.sort((a, b) => (isBad(a) - isBad(b)) || (a.family - b.family)); // good, then IPv4, first
  let lastError;
  for (const a of addrs.slice(0, 4)) {
    const r = await postOnce(u, payload, a);
    if (!r.error) return r;
    lastError = r.error;
    badAddresses.set(a.address, Date.now());
  }
  return { error: lastError };
}

function postOnce(u, payload, addr) {
  const data = Buffer.from(JSON.stringify(payload));
  const lib = u.protocol === 'http:' ? http : https;
  return new Promise((resolve) => {
    const req = lib.request(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': data.length },
      // Connect to this address; TLS still checks the certificate for the real host name.
      lookup: (host, opts, cb) => (opts?.all ? cb(null, [addr]) : cb(null, addr.address, addr.family)),
      timeout: 10000,
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { text += c; });
      res.on('end', () => {
        let json = {};
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, json });
      });
      res.on('error', (e) => resolve({ error: e.code || e.message }));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })));
    req.on('error', (e) => resolve({ error: `${e.code || e.message} (${addr.address})` }));
    req.end(data);
  });
}
// Tests replace the sender so nothing leaves the machine.
function setPhoneSender(fn) { phoneSender = fn; }

const fcmConfigured = () => Boolean(config.firebaseServiceAccount);

async function sendSms(to, body) {
  const { accountSid, authToken, from } = config.twilio;
  if (!accountSid || !authToken || !from) return { ok: false, error: 'SMS not configured' };
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: from, Body: body }),
  });
  const json = await res.json().catch(() => ({}));
  return res.ok ? { ok: true, id: json.sid } : { ok: false, error: json.message || `HTTP ${res.status}` };
}

let mailer = null;
function mail() {
  if (mailer !== null) return mailer;
  const { user, pass, host, port } = config.email;
  mailer = user && pass
    ? require('nodemailer').createTransport({ host, port, secure: port === 465, auth: { user, pass } })
    : false;
  return mailer;
}

// Tests swap in nodemailer's jsonTransport so nothing leaves the machine.
function setMailTransport(transport) { mailer = transport; }

// FR6.3: escalations carry the driver's live location as a Google Maps link.
// Coordinates are stored [lng, lat] (GeoJSON).
function locationOf(event) {
  const c = event.location?.coordinates;
  if (!Array.isArray(c) || c.length !== 2 || !c.every(Number.isFinite)) return null;
  const [lng, lat] = c;
  const { accuracyM, source = 'gps', area, capturedAt } = event.location;
  return { lat, lng, url: `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`, accuracyM, source, area, capturedAt };
}

// How sure the position is, in words, so a contact knows how far to trust it.
function locationLabel(loc) {
  const m = Number.isFinite(loc.accuracyM) ? `±${loc.accuracyM >= 1000 ? `${Math.round(loc.accuracyM / 1000)} km` : `${Math.round(loc.accuracyM)} m`}` : '';
  if (loc.source === 'wifi') return `Approximate location (from nearby Wi-Fi${m ? `, ${m}` : ''})`;
  if (loc.source === 'ip') return `Approximate area only${loc.area ? ` (${loc.area})` : ''}, from the internet connection; may be several km off`;
  return 'Location';
}
const locationText = (loc) => (loc ? `${locationLabel(loc)}: ${loc.url}` : 'Location: not available');

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

async function sendEmail(to, { subject, text, html }) {
  const m = mail();
  if (!m) return { ok: false, error: 'Email not configured' };
  const info = await m.sendMail({ from: `"Driver Monitor" <${config.email.user}>`, to, subject, text, html });
  return { ok: true, id: info.messageId };
}

function escalationEmail(event, ownerName) {
  const label = LABELS[event.eventType];
  const loc = locationOf(event);
  const time = (event.escalatedAt || event.detectedAt || new Date()).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' });
  const rows = [
    ['Driver', ownerName],
    ['Alert', `${event.severity.toUpperCase()}: ${label}`],
    ['Time', time],
  ].concat(loc ? (loc.source === 'gps' ? [] : [['Location', locationLabel(loc)]]) : [['Location', 'Not available']]).map(([k, v], i) => `<tr${i % 2 ? '' : ' style="background:#f6f6f6"'}><td style="padding:10px;border:1px solid #ddd;font-weight:bold">${k}</td>`
    + `<td style="padding:10px;border:1px solid #ddd">${escapeHtml(v)}</td></tr>`).join('');
  return {
    subject: `EMERGENCY: ${ownerName} is not responding`,
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto">
  <div style="background:#c00;color:#fff;padding:20px;text-align:center;border-radius:8px 8px 0 0"><h1 style="margin:0">Emergency alert</h1></div>
  <div style="padding:24px;border:1px solid #ddd;border-radius:0 0 8px 8px">
    <p>The Driver Monitoring System raised an alert and the driver did not acknowledge it. Please check on them now.</p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0">${rows}</table>
    ${loc ? `<p style="text-align:center;margin:20px 0"><a href="${escapeHtml(loc.url)}" style="background:#c00;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Open location in Google Maps</a></p>
    <p style="color:#555;font-size:13px;text-align:center">${escapeHtml(locationLabel(loc))}: ${loc.lat.toFixed(6)}, ${loc.lng.toFixed(6)}${loc.source === 'gps' && loc.accuracyM ? ` (±${Math.round(loc.accuracyM)} m)` : ''}<br>${escapeHtml(loc.url)}</p>` : ''}
    <p style="color:#888;font-size:12px">Sent automatically by the Driver Monitoring System. Do not reply.</p>
  </div>
</div>`,
  };
}

function escalationWhatsApp(event, ownerName) {
  const time = (event.escalatedAt || event.detectedAt || new Date())
    .toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit' });
  return [
    `🚨 *EMERGENCY ALERT*`,
    `${ownerName} is not responding to a ${LABELS[event.eventType].toLowerCase()} alert (${event.severity}) at ${time}.`,
    locationText(locationOf(event)),
    'Please check on them now. (Driver Monitoring System)',
  ].join('\n');
}

// --- Delivery with retry and an AlertLog row per attempt (REL-3) ---

// Errors that sending again later will not fix.
const PERMANENT = /not configured|no registered device|is not on whatsapp|switched off|no whatsapp number|no app, no email|invalid|not a valid|unsubscribed/i;
const RETRY_EVERY_MS = 30 * 1000;
const GIVE_UP_AFTER_MS = 6 * 60 * 60 * 1000; // an emergency message older than this is no longer useful

// What an escalation sends, kept as plain data so it can be sent again after an
// internet outage (push tokens are looked up again at that time).
async function sendPayload(p, delayedSince) {
  const note = delayedSince ? delayNote(delayedSince) : null;
  switch (p.kind) {
    case 'push': {
      const u = await User.findById(p.userId).select('+fcmTokens');
      if (!u) return { ok: false, error: 'Recipient no longer exists' };
      return sendPush(u.fcmTokens || [], { title: p.title, body: note ? `${note} ${p.body}` : p.body, data: p.data });
    }
    case 'phone': { // the topic is looked up again: it may have been changed since
      const cfg = await SystemConfig.findOne({ owner: p.owner });
      return sendPhone(cfg?.phoneTopic, { ...p, body: note ? `${note} ${p.body}` : p.body });
    }
    case 'sms': return sendSms(p.to, note ? `${note} ${p.body}` : p.body);
    case 'email': return sendEmail(p.to, note ? {
      subject: `[Delayed] ${p.subject}`,
      text: `${note}\n\n${p.text}`,
      html: `<p style="font-family:Arial,sans-serif;background:#fff3cd;padding:12px;border-radius:6px">${escapeHtml(note)}</p>${p.html}`,
    } : p);
    case 'whatsappText': return whatsapp.sendText(p.to, note ? `⏱ _${note}_\n${p.text}` : p.text);
    case 'whatsappImage': return whatsapp.sendImage(p.to, Buffer.from(p.image, 'base64'), note ? `⏱ _${note}_\n${p.caption}` : p.caption);
    default: return { ok: false, error: `Unknown message kind ${p.kind}` };
  }
}

function delayNote(since) {
  const t = new Date(since).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
  return `Delayed: the vehicle unit had no internet. This alert was raised at ${t}.`;
}

const isRetryable = (error) => !PERMANENT.test(error || '');

// Two quick tries. An escalation that still fails for a reason that may pass
// (no internet) is kept as 'pending' and sent again by the retry worker.
async function deliver(log, what) {
  const payload = typeof what === 'function' ? null : what;
  const sendFn = payload ? () => sendPayload(payload) : what;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    log.attempts = attempt;
    try {
      const r = await sendFn();
      if (r.ok) {
        Object.assign(log, { deliveryStatus: 'sent', sentAt: new Date(), providerMessageId: r.id, error: undefined });
        break;
      }
      Object.assign(log, { deliveryStatus: 'failed', error: r.error });
      if (!isRetryable(r.error)) break; // retrying won't help
    } catch (e) {
      Object.assign(log, { deliveryStatus: 'failed', error: e.message });
    }
    if (attempt === 1) await new Promise((r) => setTimeout(r, quickRetryMs));
  }
  if (log.deliveryStatus === 'failed' && payload && log.alertType === 'escalation' && isRetryable(log.error)) {
    Object.assign(log, { deliveryStatus: 'pending', nextAttemptAt: new Date(Date.now() + RETRY_EVERY_MS), retry: payload });
  }
  await log.save();
  return log;
}

let quickRetryMs = 2000;
// Tests shorten the pause between the two quick tries.
function setQuickRetryMs(ms) { quickRetryMs = ms; }

async function populated(eventId) {
  return AlertLog.find({ event: eventId }).populate({ path: 'recipientContact', select: 'name phone' }).sort({ createdAt: 1 });
}

// Sends again every escalation message that is waiting for the internet.
// Each row is claimed atomically, so two sweeps never send the same message.
let sweeping = false;
async function retryPending(now = new Date()) {
  if (sweeping) return 0;
  sweeping = true;
  const changed = new Map(); // eventId -> owner
  let done = 0;
  try {
    for (let i = 0; i < 100; i += 1) {
      const log = await AlertLog.findOneAndUpdate(
        { deliveryStatus: 'pending', nextAttemptAt: { $lte: now } },
        { $set: { nextAttemptAt: new Date(now.getTime() + RETRY_EVERY_MS) }, $inc: { attempts: 1 } },
        { new: true, sort: { nextAttemptAt: 1 } },
      ).select('+retry');
      if (!log) break;
      done += 1;
      if (!log.retry) {
        Object.assign(log, { deliveryStatus: 'failed', error: log.error || 'Nothing to resend', nextAttemptAt: undefined });
      } else {
        let r;
        try { r = await sendPayload(log.retry, log.createdAt); } catch (e) { r = { ok: false, error: e.message }; }
        if (r.ok) {
          Object.assign(log, { deliveryStatus: 'sent', sentAt: new Date(), providerMessageId: r.id, error: undefined, nextAttemptAt: undefined, retry: undefined });
          changed.set(String(log.event), log.owner);
        } else if (!isRetryable(r.error) || now - log.createdAt > GIVE_UP_AFTER_MS) {
          const gaveUp = isRetryable(r.error) ? ' (gave up: no internet for 6 hours)' : '';
          Object.assign(log, { deliveryStatus: 'failed', error: `${r.error}${gaveUp}`, nextAttemptAt: undefined, retry: undefined });
          changed.set(String(log.event), log.owner);
        } else {
          log.error = r.error;
          // Still offline: leave the rest for the next sweep instead of waiting on every timeout now.
          if (r.offline || /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|fetch failed|offline/i.test(r.error || '')) {
            await log.save();
            break;
          }
        }
      }
      await log.save();
    }
  } finally {
    sweeping = false;
  }
  for (const [eventId, owner] of changed) {
    const logs = await populated(eventId);
    ws.broadcast(owner, 'escalation_delivery', { eventId, notifications: logs.map((l) => l.toJSON()) });
  }
  return done;
}

let timer = null;
function startRetryWorker() {
  if (timer) return;
  timer = setInterval(() => retryPending().catch((e) => console.error('[notify] retry sweep failed:', e.message)), RETRY_EVERY_MS);
  timer.unref();
}
function stopRetryWorker() { clearInterval(timer); timer = null; }

const LABELS = {
  drowsiness: 'Drowsiness detected',
  yawning: 'Driver is yawning',
  fatigue: 'Driver showing signs of fatigue',
  inattention: 'Driver not watching the road',
  looking_down: 'Driver distracted by phone (looking down)',
  emotional_distress: 'Driver appears distressed',
  unverified_driver: 'Unrecognized driver',
  unauthorized_occupant: 'Unknown person in vehicle',
  key_left_inside: 'Key left inside vehicle',
};

// Owner + family members get every alert on their phones (FR6.1).
async function notifyOwnerAlert(event) {
  const cfg = await SystemConfig.findOne({ owner: event.owner });
  if (cfg && !cfg.notifications.push) return [];
  const critical = event.severity === 'critical';
  const phone = deliver(
    new AlertLog({ event: event._id, owner: event.owner, alertType: 'alert', channel: 'phone', recipientUser: event.owner }),
    {
      kind: 'phone',
      owner: event.owner,
      title: `${critical ? 'CRITICAL' : 'Warning'}: ${LABELS[event.eventType]}`,
      body: 'Open the Driver Monitor app to acknowledge.',
      priority: critical ? 5 : 4,
      tags: [critical ? 'rotating_light' : 'warning'],
    },
  );
  if (!fcmConfigured()) return Promise.all([phone]);
  const users = await User.find({
    $or: [{ _id: event.owner }, { owner: event.owner, role: 'family' }],
    isActive: true,
  }).select('+fcmTokens');

  return Promise.all([phone, ...users.map((u) => deliver(
    new AlertLog({ event: event._id, owner: event.owner, alertType: 'alert', channel: 'push', recipientUser: u._id }),
    () => sendPush(u.fcmTokens, {
      title: `${event.severity === 'critical' ? 'CRITICAL' : 'Warning'}: ${LABELS[event.eventType]}`,
      body: 'Tap to acknowledge.',
      data: { kind: 'alert', eventId: event.id, severity: event.severity },
    })
  ))]);
}

// FR6.3 – every emergency contact gets the live location, by push if they use
// the app, otherwise by SMS when the owner has SMS fallback switched on, and
// by email whenever the contact has an address.
async function notifyEscalation(event, ownerName) {
  const [contacts, cfg] = await Promise.all([
    EmergencyContact.find({ owner: event.owner }).sort({ priority: 1 }).populate({ path: 'linkedUser', select: '+fcmTokens' }),
    SystemConfig.findOne({ owner: event.owner }),
  ]);
  const text = `EMERGENCY: ${ownerName} is not responding to a ${LABELS[event.eventType].toLowerCase()} alert.`
    + ` ${locationText(locationOf(event))} Please check on them now.`;

  const email = escalationEmail(event, ownerName);
  const whatsappOn = cfg?.notifications?.whatsapp !== false;
  const waText = escalationWhatsApp(event, ownerName);

  const pushOrSms = (c, base) => {
    if (c.linkedUser?.fcmTokens?.length) {
      return deliver(new AlertLog({ ...base, channel: 'push', recipientUser: c.linkedUser._id }), {
        kind: 'push',
        userId: c.linkedUser._id,
        title: 'Emergency alert',
        body: text,
        data: { kind: 'escalation', eventId: event.id },
      });
    }
    if (c.notifyBySms && cfg?.notifications.smsFallback) {
      return deliver(new AlertLog({ ...base, channel: 'sms' }), { kind: 'sms', to: c.phone, body: text });
    }
    if (c.email || whatsappOn) return null; // email / WhatsApp reach this contact instead
    return deliver(new AlertLog({ ...base, channel: 'sms' }), async () => ({
      ok: false,
      error: 'Contact has no app, no email and SMS fallback is off',
    }));
  };

  const jobs = contacts.flatMap((c) => {
    const base = { event: event._id, owner: event.owner, alertType: 'escalation', recipientContact: c._id };
    // Email and WhatsApp go out alongside push/SMS: they need no app or SMS credit on the contact's side.
    const byEmail = c.email
      ? deliver(new AlertLog({ ...base, channel: 'email' }), { kind: 'email', to: c.email, ...email, text })
      : null;
    const byWhatsApp = whatsappOn
      ? deliver(new AlertLog({ ...base, channel: 'whatsapp' }), { kind: 'whatsappText', to: c.phone, text: waText })
      : null;
    return [byEmail, byWhatsApp, pushOrSms(c, base)].filter(Boolean);
  });

  // The owner's and family's phones also show the escalation, unless switched off in Settings.
  if (cfg?.notifications?.escalationPush !== false) {
    const loc = locationOf(event);
    jobs.push(deliver(
      new AlertLog({ event: event._id, owner: event.owner, alertType: 'escalation', channel: 'phone', recipientUser: event.owner }),
      {
        kind: 'phone',
        owner: event.owner,
        title: `EMERGENCY: ${ownerName} is not responding`,
        body: `${LABELS[event.eventType]} (${event.severity}). Emergency contacts are being alerted. ${locationText(loc)}`,
        priority: 5,
        tags: ['rotating_light', 'sos'],
        ...(loc && { click: loc.url, actions: [{ action: 'view', label: 'Open map', url: loc.url }] }),
      },
    ));
  }
  const owner = fcmConfigured() && await User.findById(event.owner).select('+fcmTokens');
  if (owner) {
    jobs.push(deliver(
      new AlertLog({ event: event._id, owner: event.owner, alertType: 'escalation', channel: 'push', recipientUser: owner._id }),
      { kind: 'push', userId: owner._id, title: 'Emergency contacts notified', body: text, data: { kind: 'escalation', eventId: event.id } }
    ));
  }
  return Promise.all(jobs);
}

// Unknown person in the driver's seat: the owner gets the photo on WhatsApp right away,
// at the number set under WhatsApp alerts, or else at the linked account itself.
async function notifyUnknownDriver(event, photo, device) {
  const cfg = await SystemConfig.findOne({ owner: event.owner });
  const linked = whatsapp.getStatus().phone;
  const to = cfg?.ownerWhatsApp || (linked && `+${linked}`);
  const time = (event.detectedAt || new Date())
    .toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit' });
  const caption = [
    '🚨 *UNKNOWN DRIVER*',
    `Someone the system does not recognise is in the driver's seat of ${device?.name || 'your vehicle'} (${time}).`,
    event.description ? `(${event.description})` : null,
    'Monitoring is paused until a registered driver is recognised. Open the app to see the live camera.',
  ].filter(Boolean).join('\n');

  const log = new AlertLog({
    event: event._id, owner: event.owner, alertType: 'escalation', channel: 'whatsapp', recipientUser: event.owner,
  });
  // The phones get it too, unless escalation notifications are switched off.
  const phoneUnknownDriver = async () => (cfg?.notifications?.escalationPush === false ? null : deliver(
    new AlertLog({ event: event._id, owner: event.owner, alertType: 'escalation', channel: 'phone', recipientUser: event.owner }),
    {
      kind: 'phone',
      owner: event.owner,
      title: 'Unknown driver',
      body: `Someone the system does not recognise is in the driver's seat of ${device?.name || 'your vehicle'} (${time}). Open the app to see the live camera.`,
      priority: 5,
      tags: ['bust_in_silhouette', 'warning'],
    },
  ));
  let error = null;
  if (cfg?.notifications?.whatsapp === false) error = 'WhatsApp alerts are switched off in Settings';
  else if (!to) error = 'No WhatsApp number: set yours in Settings → WhatsApp alerts';
  if (error) {
    Object.assign(log, { deliveryStatus: 'failed', error });
    return (await Promise.all([log.save(), phoneUnknownDriver()])).filter(Boolean);
  }
  return Promise.all([
    deliver(log, photo
      ? { kind: 'whatsappImage', to, image: photo, caption }
      : { kind: 'whatsappText', to, text: caption }),
    phoneUnknownDriver(),
  ]).then((logs) => logs.filter(Boolean));
}

module.exports = {
  locationOf, notifyOwnerAlert, notifyEscalation, notifyUnknownDriver, sendPush, sendSms, sendEmail, setMailTransport,
  retryPending, startRetryWorker, stopRetryWorker, setQuickRetryMs, sendPhone, setPhoneSender,
};
