const fs = require('fs');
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
  return { lat, lng, url: `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`, accuracyM: event.location.accuracyM };
}
const locationText = (loc) => (loc ? `Location: ${loc.url}` : 'Location: not available (no GPS fix)');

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
  ].concat(loc ? [] : [['Location', 'Not available (no GPS fix)']]).map(([k, v], i) => `<tr${i % 2 ? '' : ' style="background:#f6f6f6"'}><td style="padding:10px;border:1px solid #ddd;font-weight:bold">${k}</td>`
    + `<td style="padding:10px;border:1px solid #ddd">${escapeHtml(v)}</td></tr>`).join('');
  return {
    subject: `EMERGENCY: ${ownerName} is not responding`,
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto">
  <div style="background:#c00;color:#fff;padding:20px;text-align:center;border-radius:8px 8px 0 0"><h1 style="margin:0">Emergency alert</h1></div>
  <div style="padding:24px;border:1px solid #ddd;border-radius:0 0 8px 8px">
    <p>The Driver Monitoring System raised an alert and the driver did not acknowledge it. Please check on them now.</p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0">${rows}</table>
    ${loc ? `<p style="text-align:center;margin:20px 0"><a href="${escapeHtml(loc.url)}" style="background:#c00;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Open location in Google Maps</a></p>
    <p style="color:#555;font-size:13px;text-align:center">Location: ${loc.lat.toFixed(6)}, ${loc.lng.toFixed(6)}${loc.accuracyM ? ` (±${Math.round(loc.accuracyM)} m)` : ''}<br>${escapeHtml(loc.url)}</p>` : ''}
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
  looking_down: 'Driver looking down (phone?)',
  emotional_distress: 'Driver appears distressed',
  unverified_driver: 'Unrecognized driver',
  unauthorized_occupant: 'Unknown person in vehicle',
  key_left_inside: 'Key left inside vehicle',
};

// Owner + family members get every alert on their phones (FR6.1).
async function notifyOwnerAlert(event) {
  const cfg = await SystemConfig.findOne({ owner: event.owner });
  if (cfg && !cfg.notifications.push) return [];
  const users = await User.find({
    $or: [{ _id: event.owner }, { owner: event.owner, role: 'family' }],
    isActive: true,
  }).select('+fcmTokens');

  return Promise.all(users.map((u) => deliver(
    new AlertLog({ event: event._id, owner: event.owner, alertType: 'alert', channel: 'push', recipientUser: u._id }),
    () => sendPush(u.fcmTokens, {
      title: `${event.severity === 'critical' ? 'CRITICAL' : 'Warning'}: ${LABELS[event.eventType]}`,
      body: 'Tap to acknowledge.',
      data: { kind: 'alert', eventId: event.id, severity: event.severity },
    })
  )));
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

  // The owner's own phones also show the escalation.
  const owner = await User.findById(event.owner).select('+fcmTokens');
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
  let error = null;
  if (cfg?.notifications?.whatsapp === false) error = 'WhatsApp alerts are switched off in Settings';
  else if (!to) error = 'No WhatsApp number: set yours in Settings → WhatsApp alerts';
  if (error) {
    Object.assign(log, { deliveryStatus: 'failed', error });
    return [await log.save()];
  }
  return [await deliver(log, photo
    ? { kind: 'whatsappImage', to, image: photo, caption }
    : { kind: 'whatsappText', to, text: caption })];
}

module.exports = {
  locationOf, notifyOwnerAlert, notifyEscalation, notifyUnknownDriver, sendPush, sendSms, sendEmail, setMailTransport,
  retryPending, startRetryWorker, stopRetryWorker, setQuickRetryMs,
};
