// Fills the unit's database with realistic test data: owners with their cars,
// drivers, emergency contacts and alert settings, family members and guests,
// and about two months of safety events with the notifications each one sent.
// The dashboard receives it all at the unit's next sync.
//
//   npm run seed                 120 users (default), replacing earlier seed data
//   npm run seed -- --users 300  another number of users
//   npm run seed:clear           remove the seed data only
//
// Uses MONGODB_URI (default mongodb://127.0.0.1:27017/dms). Seed accounts use
// the reserved example.com / example.org / example.net domains, which is how
// --clear finds them: real accounts are never touched. Every seed account signs
// in with the password SEED_PASSWORD below.
require('dotenv').config();
const crypto = require('crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const {
  User, Device, DriverProfile, EmergencyContact, SystemConfig, SafetyEvent, AlertLog, VideoClip,
} = require('../src/models');

const SEED_PASSWORD = 'Seed@12345';
const SEED_EMAIL = /@example\.(com|org|net)$/;
const DAY = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------- arguments
const args = process.argv.slice(2);
const argValue = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const CLEAR_ONLY = args.includes('--clear');
const USERS = Math.max(10, Number(argValue('--users', 120)) || 120);
const DAYS = Math.max(7, Number(argValue('--days', 60)) || 60);

// ---------------------------------------------------------------- deterministic randomness
// The same data every run (mulberry32), so screenshots and test notes stay valid.
let seedState = Number(argValue('--seed', 20261210)) >>> 0;
function rand() {
  seedState = (seedState + 0x6d2b79f5) >>> 0;
  let t = seedState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (a) => a[Math.floor(rand() * a.length)];
const between = (lo, hi) => lo + rand() * (hi - lo);
const int = (lo, hi) => Math.floor(between(lo, hi + 1));
const chance = (p) => rand() < p;
const oid = () => new mongoose.Types.ObjectId();
const hex = (n) => crypto.createHash('sha1').update(String(rand())).digest('hex').slice(0, n);
function weighted(pairs) {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) { r -= w; if (r <= 0) return v; }
  return pairs[pairs.length - 1][0];
}

// ---------------------------------------------------------------- realistic content
const MALE = ['Muhammad', 'Ahmed', 'Ali', 'Hassan', 'Hamza', 'Usman', 'Bilal', 'Omar', 'Zain', 'Saad', 'Fahad', 'Imran',
  'Tariq', 'Kashif', 'Faisal', 'Asad', 'Haris', 'Danish', 'Waqas', 'Shahzaib', 'Junaid', 'Adeel', 'Talha', 'Arslan',
  'Noman', 'Rizwan', 'Sohail', 'Kamran', 'Abdullah', 'Ibrahim', 'Yasir', 'Umair', 'Shoaib', 'Nadeem', 'Farhan', 'Salman'];
const FEMALE = ['Ayesha', 'Fatima', 'Zainab', 'Maryam', 'Hira', 'Sana', 'Amna', 'Mahnoor', 'Iqra', 'Rabia', 'Sadia',
  'Nimra', 'Areeba', 'Khadija', 'Saba', 'Mehwish', 'Anum', 'Laiba', 'Bushra', 'Noor', 'Hafsa', 'Eman'];
const SURNAMES = ['Khan', 'Ahmed', 'Malik', 'Butt', 'Chaudhry', 'Qureshi', 'Siddiqui', 'Shah', 'Raza', 'Hussain', 'Iqbal',
  'Akhtar', 'Sheikh', 'Mirza', 'Abbasi', 'Hashmi', 'Javed', 'Rana', 'Bhatti', 'Awan', 'Niazi', 'Gill', 'Cheema',
  'Baig', 'Farooq', 'Aslam', 'Saleem', 'Tariq', 'Zafar', 'Rehman', 'Anwar', 'Kazmi', 'Naqvi', 'Jamil'];
const DOMAINS = [['example.com', 6], ['example.org', 2], ['example.net', 2]];
const CARS = [['Toyota Corolla', 9], ['Honda Civic', 7], ['Honda City', 6], ['Suzuki Cultus', 5], ['Suzuki Alto', 6],
  ['Suzuki Swift', 3], ['Toyota Yaris', 4], ['KIA Sportage', 3], ['Hyundai Tucson', 2], ['Toyota Fortuner', 2],
  ['Changan Alsvin', 2], ['MG HS', 2], ['Toyota Hilux Revo', 2], ['Suzuki Wagon R', 3], ['Honda BR-V', 1]];
const COLOURS = ['White', 'Silver', 'Black', 'Grey', 'Blue', 'Red', 'Maroon'];
// Main roads and areas, with their centre points.
const PLACES = [
  ['Islamabad', 'Islamabad', 33.6844, 73.0479, 6], ['Rawalpindi', 'Punjab', 33.5973, 73.0479, 5],
  ['Lahore', 'Punjab', 31.5204, 74.3587, 6], ['Karachi', 'Sindh', 24.8607, 67.0011, 5],
  ['Faisalabad', 'Punjab', 31.4504, 73.135, 2], ['Multan', 'Punjab', 30.1575, 71.5249, 2],
  ['Peshawar', 'Khyber Pakhtunkhwa', 34.0151, 71.5249, 2], ['Gujranwala', 'Punjab', 32.1877, 74.1945, 1],
  ['Sialkot', 'Punjab', 32.4945, 74.5229, 1], ['Abbottabad', 'Khyber Pakhtunkhwa', 34.1688, 73.2215, 1],
  ['Hyderabad', 'Sindh', 25.396, 68.3578, 1], ['Quetta', 'Balochistan', 30.1798, 66.975, 1],
];
const RELATIONS = ['Father', 'Mother', 'Brother', 'Sister', 'Wife', 'Husband', 'Son', 'Daughter', 'Friend', 'Colleague', 'Uncle', 'Cousin'];

// Event mix and when it tends to happen (hour weights favour late night for drowsiness).
const EVENT_MIX = [['inattention', 26], ['looking_down', 20], ['drowsiness', 14], ['yawning', 14], ['fatigue', 8],
  ['emotional_distress', 5], ['unverified_driver', 3], ['unauthorized_occupant', 1]];
const NIGHT_HOURS = [[22, 3], [23, 4], [0, 5], [1, 5], [2, 5], [3, 4], [4, 3], [5, 2], [14, 2], [15, 2]];
const DAY_HOURS = [[7, 3], [8, 5], [9, 4], [12, 2], [13, 3], [17, 5], [18, 5], [19, 4], [20, 3], [21, 2]];
const DESCRIPTIONS = {
  drowsiness: (s) => `Eyes closed for ${(s.sustainedMs / 1000).toFixed(1)} s`,
  yawning: (s) => `Yawned (${s.yawns} in the last 5 minutes)`,
  fatigue: (s) => `PERCLOS ${(s.perclos * 100).toFixed(0)}% over the last minute`,
  inattention: (s) => `Looking ${s.yaw > 0 ? 'right' : 'left'} ${Math.abs(s.yaw).toFixed(0)}° for ${(s.sustainedMs / 1000).toFixed(1)} s`,
  looking_down: (s) => `Distracted by phone: head down ${(s.sustainedMs / 1000).toFixed(1)} s`,
  emotional_distress: (s) => `Driver looks ${s.emotion} (${(s.emotionConfidence * 100).toFixed(0)}%)`,
  unverified_driver: () => 'Unknown person in the driver\'s seat',
  unauthorized_occupant: () => 'Unregistered person detected in the car',
};

function signalsFor(type) {
  const s = { sustainedMs: Math.round(between(1500, 4500)), ear: +between(0.26, 0.33).toFixed(3) };
  if (type === 'drowsiness') Object.assign(s, { ear: +between(0.08, 0.17).toFixed(3), sustainedMs: Math.round(between(2000, 5200)), blinkMs: Math.round(between(280, 600)) });
  if (type === 'yawning') Object.assign(s, { mouthOpen: +between(0.55, 0.9).toFixed(2), yawns: int(1, 4) });
  if (type === 'fatigue') Object.assign(s, { perclos: +between(0.15, 0.32).toFixed(2), blinkRate: int(22, 38), blinkMs: Math.round(between(250, 450)) });
  if (type === 'inattention') Object.assign(s, { yaw: +(pick([-1, 1]) * between(32, 62)).toFixed(1), pitch: +between(-8, 8).toFixed(1) });
  if (type === 'looking_down') Object.assign(s, { pitch: +between(-38, -21).toFixed(1), yaw: +between(-10, 10).toFixed(1), sustainedMs: Math.round(between(3000, 7000)) });
  if (type === 'emotional_distress') Object.assign(s, { emotion: pick(['angry', 'angry', 'fear', 'sad']), emotionConfidence: +between(0.55, 0.93).toFixed(2) });
  s.roll = +between(-6, 6).toFixed(1);
  return s;
}

function severityFor(type, s) {
  if (type === 'drowsiness' || type === 'unverified_driver' || type === 'unauthorized_occupant') return 'critical';
  if (type === 'looking_down') return s.sustainedMs > 5500 ? 'critical' : 'warning';
  if (type === 'inattention') return s.sustainedMs > 4000 ? 'critical' : 'warning';
  return 'warning';
}

const phone = () => `+92${pick(['300', '301', '303', '305', '312', '315', '321', '322', '331', '333', '336', '345', '346'])}${String(int(1000000, 9999999))}`;
const emailFor = (first, last, used) => {
  for (let i = 0; i < 50; i++) {
    const local = pick([
      `${first}.${last}`, `${first}${last}`, `${first}.${last}${int(1, 99)}`, `${first[0]}${last}`,
      `${first}_${last}`, `${first}${int(80, 99)}`, `${last}.${first}`,
    ]).toLowerCase();
    const email = `${local}@${weighted(DOMAINS)}`;
    if (!used.has(email)) { used.add(email); return email; }
  }
  const email = `${first}.${last}.${hex(4)}@example.com`.toLowerCase();
  used.add(email);
  return email;
};
const place = () => {
  const [city, province, lat, lng] = weighted(PLACES.map((p) => [p, p[4]]));
  return { city, province, lat: lat + between(-0.08, 0.08), lng: lng + between(-0.08, 0.08) };
};

// ---------------------------------------------------------------- clear
async function clearSeed() {
  const users = await User.find({ email: SEED_EMAIL }).select('_id');
  const ids = users.map((u) => u._id);
  if (!ids.length) return 0;
  const devices = await Device.find({ owner: { $in: ids } }).select('_id');
  const events = await SafetyEvent.find({ owner: { $in: ids } }).select('_id');
  await Promise.all([
    AlertLog.deleteMany({ $or: [{ owner: { $in: ids } }, { event: { $in: events.map((e) => e._id) } }] }),
    VideoClip.deleteMany({ $or: [{ owner: { $in: ids } }, { device: { $in: devices.map((d) => d._id) } }] }),
    SafetyEvent.deleteMany({ owner: { $in: ids } }),
    Device.deleteMany({ owner: { $in: ids } }),
    DriverProfile.deleteMany({ owner: { $in: ids } }),
    EmergencyContact.deleteMany({ owner: { $in: ids } }),
    SystemConfig.deleteMany({ owner: { $in: ids } }),
  ]);
  await User.deleteMany({ _id: { $in: ids } });
  return ids.length;
}

// ---------------------------------------------------------------- build
function build(passwordHash) {
  const now = Date.now();
  // updatedAt is when the record was written, not when it happened: the
  // dashboard sync only sends records changed after the last one it sent.
  const stamp = new Date(now);
  const used = new Set();
  const docs = { users: [], devices: [], drivers: [], contacts: [], configs: [], events: [], alerts: [] };
  const owners = [];
  const nOwners = Math.round(USERS * 0.72);

  for (let i = 0; i < USERS; i++) {
    const female = chance(0.3);
    const first = female ? pick(FEMALE) : pick(MALE);
    const last = pick(SURNAMES);
    const joined = new Date(now - between(5, 420) * DAY);
    const isOwner = i < nOwners;
    const user = {
      _id: oid(),
      name: `${first} ${last}`,
      email: emailFor(first, last, used),
      passwordHash,
      role: isOwner ? 'owner' : chance(0.75) ? 'family' : 'guest',
      owner: null,
      isActive: true,
      suspended: false,
      lastLoginAt: chance(0.9) ? new Date(now - between(0, 30) * DAY) : undefined,
      createdAt: joined,
      updatedAt: stamp,
    };
    if (!isOwner) {
      const o = pick(owners);
      user.owner = o._id;
      user.name = `${first} ${o.name.split(' ').slice(-1)[0]}`; // same family name
      user.createdAt = new Date(Math.max(o.createdAt.getTime(), joined.getTime()));
    } else if (chance(0.04)) {
      user.suspended = true;
      user.suspendReason = pick(['Repeated false alarms reported', 'Payment overdue', 'Requested by the owner']);
    } else if (chance(0.03)) {
      user.isActive = false;
      user.deactivatedAt = new Date(now - between(1, 20) * DAY);
    }
    docs.users.push(user);
    if (isOwner) owners.push(user);
  }

  for (const owner of owners) {
    const home = place();
    const risk = weighted([['careful', 4], ['average', 5], ['tired', 2], ['distracted', 2]]);
    // Alert settings, sometimes tuned by the owner.
    docs.configs.push({
      _id: oid(), owner: owner._id,
      earThreshold: pick([0.25, 0.25, 0.25, 0.23, 0.27]), earSustainSec: pick([2, 2, 2, 3]),
      headPoseThresholdDeg: pick([30, 30, 35, 25]), headPitchThresholdDeg: pick([20, 20, 25]),
      headPoseSustainSec: 2, emotionSustainSec: 3, ackWindowSec: pick([15, 15, 10, 20]), alertSensitivity: pick([3, 3, 3, 2, 4]),
      videoRecordingEnabled: chance(0.85),
      ownerWhatsApp: chance(0.6) ? phone() : null,
      notifications: { push: true, sound: true, smsFallback: chance(0.2), whatsapp: chance(0.8), escalationPush: chance(0.9) },
      phoneTopic: `dms-${hex(20)}`, revision: int(1, 6),
    });

    // Drivers: the owner, and sometimes a family member or a hired driver.
    const drivers = [{ _id: oid(), owner: owner._id, user: owner._id, displayName: owner.name.split(' ')[0], isPrimary: true, isAuthorized: true, lastVerifiedAt: new Date(now - between(0, 6) * DAY) }];
    if (chance(0.45)) drivers.push({ _id: oid(), owner: owner._id, displayName: `${pick(MALE)} (driver)`, isPrimary: false, isAuthorized: true, lastVerifiedAt: new Date(now - between(0, 10) * DAY) });
    if (chance(0.25)) drivers.push({ _id: oid(), owner: owner._id, displayName: pick([...MALE, ...FEMALE]), isPrimary: false, isAuthorized: chance(0.8) });
    docs.drivers.push(...drivers);

    // Emergency contacts, 1 to 4.
    const nContacts = weighted([[1, 2], [2, 4], [3, 3], [4, 1]]);
    for (let c = 0; c < nContacts; c++) {
      const first = pick([...MALE, ...FEMALE]);
      docs.contacts.push({
        _id: oid(), owner: owner._id, name: `${first} ${pick(SURNAMES)}`, phone: phone(),
        email: chance(0.4) ? `${first.toLowerCase()}.${hex(3)}@example.com` : undefined,
        relationship: pick(RELATIONS), priority: c + 1, notifyBySms: chance(0.7),
      });
    }

    // Cars: most owners have one, some two or three.
    const nCars = weighted([[1, 14], [2, 4], [3, 1]]);
    for (let c = 0; c < nCars; c++) {
      const model = weighted(CARS);
      const online = chance(0.35);
      const state = online ? weighted([['safe', 8], ['warning', 2], ['critical', 1]]) : 'safe';
      const device = {
        _id: oid(), owner: owner._id,
        deviceId: `pi-${owner.email.split('@')[0].replace(/[^a-z0-9]/g, '').slice(0, 14)}-${c + 1}-${hex(4)}`,
        name: chance(0.3) ? `${pick(COLOURS)} ${model.split(' ').slice(-1)[0]}` : model,
        online, lastSeenAt: online ? new Date(now - between(0, 60) * 1000) : new Date(now - between(0.2, 15) * DAY),
        currentState: state, stateUpdatedAt: new Date(now - between(0, 2) * DAY),
        activeDriver: online ? drivers[0]._id : null, monitoring: online, identity: online ? 'verified' : 'none',
        driverPresent: online, detectionEnabled: online || chance(0.5),
        lastLocation: { type: 'Point', coordinates: [home.lng, home.lat] },
        pipelineVersion: pick(['0.1.0', '0.1.0', '0.1.0', '0.0.9']),
        createdAt: new Date(owner.createdAt.getTime() + between(0, 3) * DAY),
      };
      docs.devices.push(device);

      // Safety events over the last DAYS days.
      const perWeek = { careful: [0, 3], average: [2, 7], tired: [5, 14], distracted: [6, 16] }[risk];
      const since = Math.max(device.createdAt.getTime(), now - DAYS * DAY);
      const weeks = (now - since) / (7 * DAY);
      const nEvents = Math.round(between(...perWeek) * weeks);
      for (let k = 0; k < nEvents; k++) {
        let type = weighted(EVENT_MIX);
        if (risk === 'tired' && chance(0.35)) type = pick(['drowsiness', 'yawning', 'fatigue']);
        if (risk === 'distracted' && chance(0.35)) type = pick(['looking_down', 'inattention']);
        const nightly = ['drowsiness', 'yawning', 'fatigue'].includes(type);
        const d = new Date(since + rand() * (now - since));
        d.setHours(weighted(nightly ? NIGHT_HOURS : DAY_HOURS), int(0, 59), int(0, 59), 0);
        if (d.getTime() > now) d.setTime(d.getTime() - DAY);
        const s = signalsFor(type);
        const severity = severityFor(type, s);
        const where = chance(0.8) ? home : place();
        const source = weighted([['gps', 5], ['wifi', 3], ['ip', 2]]);
        const accuracy = { gps: int(4, 25), wifi: int(30, 250), ip: 10000 }[source];

        let status = 'resolved'; let acknowledgedAt; let acknowledgedVia; let escalatedAt; let resolvedAt;
        if (severity === 'critical') {
          if (type === 'unverified_driver' || type === 'unauthorized_occupant' || chance(0.18)) {
            status = 'escalated'; escalatedAt = new Date(d.getTime() + 15000);
          } else {
            status = 'acknowledged'; acknowledgedAt = new Date(d.getTime() + between(2, 12) * 1000);
            acknowledgedVia = chance(0.7) ? 'edge_button' : 'mobile_app';
          }
        } else {
          resolvedAt = new Date(d.getTime() + between(1, 8) * 1000);
        }
        if (k === nEvents - 1 && online && state === 'critical') { status = 'active'; acknowledgedAt = undefined; acknowledgedVia = undefined; escalatedAt = undefined; }

        const driver = type === 'unverified_driver' || type === 'unauthorized_occupant' ? null : weighted(drivers.filter((x) => x.isAuthorized).map((x, i) => [x, i === 0 ? 4 : 1]));
        const event = {
          _id: oid(), edgeEventId: `seed-${hex(16)}`, owner: owner._id, device: device._id, driver: driver?._id || null,
          eventType: type, severity, status, description: DESCRIPTIONS[type](s), signals: s,
          location: { type: 'Point', coordinates: [where.lng, where.lat], accuracyM: accuracy, source, capturedAt: d, area: `${where.city}, ${where.province}` },
          detectedAt: d, acknowledgedAt, acknowledgedVia, acknowledgedBy: acknowledgedVia === 'mobile_app' ? owner._id : undefined,
          escalatedAt, resolvedAt, createdAt: d, updatedAt: stamp,
        };
        docs.events.push(event);

        // What the unit sent for it.
        const sends = [['phone', 'alert']];
        if (severity === 'critical') sends.push(['push', 'alert']);
        if (escalatedAt) sends.push(['whatsapp', 'escalation'], ['phone', 'escalation'], ...(chance(0.5) ? [['email', 'escalation']] : []));
        for (const [channel, alertType] of sends) {
          const outcome = channel === 'push' ? weighted([['failed', 3], ['sent', 1]])
            : channel === 'email' ? weighted([['sent', 3], ['failed', 1]])
              : weighted([['sent', 18], ['failed', 1], ['pending', d.getTime() > now - DAY ? 1 : 0]]);
          const at = new Date((escalatedAt && alertType === 'escalation' ? escalatedAt : d).getTime() + between(0.3, 3) * 1000);
          docs.alerts.push({
            _id: oid(), event: event._id, owner: owner._id, alertType, channel, deliveryStatus: outcome,
            error: outcome === 'failed' ? {
              push: 'Push not configured', email: 'Invalid login: 535 Username and Password not accepted',
              whatsapp: 'The number is not on WhatsApp', phone: 'ntfy.sh did not answer', sms: 'Twilio not configured',
            }[channel] : undefined,
            attempts: outcome === 'sent' ? 1 : int(1, 4), sentAt: outcome === 'sent' ? at : undefined,
            providerMessageId: outcome === 'sent' ? `msg-${hex(12)}` : undefined,
            nextAttemptAt: outcome === 'pending' ? new Date(now + 30000) : undefined,
            createdAt: at, updatedAt: stamp,
          });
        }
      }
    }
  }
  return docs;
}

// ---------------------------------------------------------------- main
async function main() {
  // Long timeouts and compression: the Pi may be seeded over a slow hotspot (npm run seed:pi).
  await mongoose.connect(config.mongoUri, {
    serverSelectionTimeoutMS: 20000, connectTimeoutMS: 60000, socketTimeoutMS: 0, heartbeatFrequencyMS: 60000, compressors: ['zlib'],
  });
  const where = config.mongoUri.replace(/\/\/[^@/]*@/, '//***@');
  const removed = await clearSeed();
  if (CLEAR_ONLY) {
    console.log(`Removed ${removed} seed accounts and their data from ${where}`);
    return;
  }
  if (removed) console.log(`Replaced ${removed} earlier seed accounts`);

  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
  const d = build(passwordHash);
  const opts = { ordered: true };
  const BATCH = 250;
  // Straight into the collections: these are historical records, so the model
  // hooks that notify, number revisions or limit contacts must not run.
  await User.collection.insertMany(d.users, opts);
  await SystemConfig.collection.insertMany(d.configs.map((c) => ({ ...c, createdAt: new Date(), updatedAt: new Date() })), opts);
  await DriverProfile.collection.insertMany(d.drivers.map((x) => ({ ...x, faceEmbeddings: [], photo: null, createdAt: new Date(), updatedAt: new Date() })), opts);
  await EmergencyContact.collection.insertMany(d.contacts.map((x) => ({ ...x, linkedUser: null, createdAt: new Date(), updatedAt: new Date() })), opts);
  await Device.collection.insertMany(d.devices.map((x) => ({ ...x, updatedAt: new Date() })), opts);
  for (let i = 0; i < d.events.length; i += BATCH) await SafetyEvent.collection.insertMany(d.events.slice(i, i + BATCH), opts);
  for (let i = 0; i < d.alerts.length; i += BATCH) await AlertLog.collection.insertMany(d.alerts.slice(i, i + BATCH), opts);

  const roles = d.users.reduce((m, u) => ({ ...m, [u.role]: (m[u.role] || 0) + 1 }), {});
  console.log(`Seeded ${where}:`);
  console.log(`  ${d.users.length} users (${roles.owner || 0} owners, ${roles.family || 0} family, ${roles.guest || 0} guests; ${d.users.filter((u) => u.suspended).length} suspended)`);
  console.log(`  ${d.devices.length} cars (${d.devices.filter((x) => x.online).length} online), ${d.drivers.length} drivers, ${d.contacts.length} emergency contacts`);
  console.log(`  ${d.events.length} safety events over ${DAYS} days, ${d.alerts.length} notifications`);
  console.log(`  Any seed account signs in with password ${SEED_PASSWORD}, e.g. ${d.users[0].email}`);
}

if (require.main === module) {
  main()
    .catch((e) => { console.error(e.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
}

// For tests: the generator, without touching a database.
module.exports = { build, SEED_PASSWORD, SEED_EMAIL };
