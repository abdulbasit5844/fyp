// Approximate location without a GPS module (FR6.3 fallback).
//
// The Pi lists the Wi-Fi networks around it and asks a location service where
// those networks are: Google's Geolocation API when GOOGLE_GEOLOCATION_API_KEY
// is set, otherwise the free BeaconDB. With fewer than two usable networks, or
// when neither knows them, it falls back to the public IP address of the
// internet connection, which only gives the area (often the city).
//
// A fix is refreshed in the background, so an alert never waits for it, and the
// last one is kept for a while so an escalation sent after the internet comes
// back still carries where the vehicle was.
const { execFile } = require('child_process');
const config = require('../config');

const REFRESH_MS = 2 * 60 * 1000;
const KEEP_MS = 30 * 60 * 1000; // a fix older than this is not sent
const LOOKUP_TIMEOUT_MS = 8000;
const IP_ACCURACY_M = 10000; // an IP address only places the connection in its area

let last = null; // { lat, lng, accuracyM, source: 'wifi' | 'ip', capturedAt: Date }
let timer = null;
let running = null;

// --- Wi-Fi scan through NetworkManager (no root needed to read the list) ---

// nmcli -t escapes ':' inside fields as '\:'.
const splitTerse = (line) => line.split(/(?<!\\):/).map((f) => f.replace(/\\:/g, ':'));

// Phone hotspots and other moving access points use "locally administered" MAC
// addresses; location services ignore them, and so do we. "_nomap" networks
// have opted out of location services.
const usable = (mac, ssid) =>
  /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/.test(mac) && !(parseInt(mac.slice(0, 2), 16) & 0x02) && !/_nomap$/i.test(ssid || '');

function parseNmcli(out) {
  const seen = new Set();
  const aps = [];
  for (const line of String(out).split('\n')) {
    if (!line.trim()) continue;
    const [bssid, signal, channel, ssid] = splitTerse(line);
    const mac = (bssid || '').toLowerCase();
    if (!usable(mac, ssid) || seen.has(mac)) continue;
    seen.add(mac);
    const pct = Number(signal);
    aps.push({
      macAddress: mac,
      // nmcli reports 0-100 %; location services want dBm (roughly -100 to -50).
      ...(Number.isFinite(pct) && { signalStrength: Math.round(pct / 2 - 100) }),
      ...(Number(channel) > 0 && { channel: Number(channel) }),
    });
  }
  return aps;
}

const nmcli = (rescan) => new Promise((resolve) => {
  execFile('nmcli', ['-t', '-f', 'BSSID,SIGNAL,CHAN,SSID', 'dev', 'wifi', 'list', '--rescan', rescan],
    { timeout: 15000 }, (err, stdout) => resolve(err ? null : stdout));
});
// While connected, NetworkManager rarely scans by itself, so its list holds
// little more than the network in use: ask for a fresh scan (allowed by the
// polkit rule pi-setup.sh installs), else read whatever list it has.
let scanner = async () => (await nmcli('yes')) ?? (await nmcli('no')) ?? '';

// --- Location services ---

async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'dms-vehicle-unit' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (res.status === 404) return null; // the service does not know these networks
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'dms-vehicle-unit' }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

// Google and BeaconDB share one request/response format.
const fromGeolocate = (j) =>
  Number.isFinite(j?.location?.lat) && Number.isFinite(j?.location?.lng)
    ? { lat: j.location.lat, lng: j.location.lng, accuracyM: Number.isFinite(j.accuracy) ? j.accuracy : undefined }
    : null;

async function byWifi(aps) {
  if (aps.length < 2) return null; // the services need two networks to place a position
  const body = { considerIp: false, wifiAccessPoints: aps.slice(0, 20) };
  const services = [
    config.geolocation.googleKey && `https://www.googleapis.com/geolocation/v1/geolocate?key=${encodeURIComponent(config.geolocation.googleKey)}`,
    'https://api.beacondb.net/v1/geolocate',
  ].filter(Boolean);
  for (const url of services) {
    try {
      const fix = fromGeolocate(await postJson(url, body));
      if (fix) return { ...fix, source: 'wifi' };
    } catch (e) {
      console.log(`[location] ${new URL(url).host}: ${e.message}`);
    }
  }
  return null;
}

async function byIp() {
  const lookups = [
    async () => {
      const j = await getJson('https://ipinfo.io/json');
      const [lat, lng] = String(j.loc || '').split(',').map(Number);
      return { lat, lng, area: [j.city, j.region].filter(Boolean).join(', ') };
    },
    async () => {
      const j = await getJson('http://ip-api.com/json/?fields=status,city,regionName,lat,lon');
      return { lat: j.lat, lng: j.lon, area: [j.city, j.regionName].filter(Boolean).join(', ') };
    },
  ];
  for (const lookup of lookups) {
    try {
      const r = await lookup();
      if (Number.isFinite(r.lat) && Number.isFinite(r.lng) && (r.lat || r.lng)) {
        return { lat: r.lat, lng: r.lng, accuracyM: IP_ACCURACY_M, source: 'ip', ...(r.area && { area: r.area }) };
      }
    } catch (e) {
      console.log(`[location] IP lookup: ${e.message}`);
    }
  }
  return null;
}

async function lookup() {
  const aps = parseNmcli(await scanner());
  const fix = (await byWifi(aps)) || (await byIp());
  if (fix) last = { ...fix, capturedAt: new Date() };
  return last;
}

// One lookup at a time; callers share it.
function refresh() {
  if (!running) running = lookup().catch(() => last).finally(() => { running = null; });
  return running;
}

const fresh = (maxAgeMs) => last && Date.now() - last.capturedAt.getTime() <= maxAgeMs;

// The last fix if it is recent enough to send; never waits.
const cached = () => (fresh(KEEP_MS) ? last : null);

// A fix for an escalation: a fresh lookup when the last one is older than the
// refresh interval, but never waiting longer than waitMs for it.
async function current({ waitMs = LOOKUP_TIMEOUT_MS + 2000 } = {}) {
  if (!config.geolocation.enabled) return null;
  if (fresh(REFRESH_MS)) return last;
  const pending = refresh();
  await Promise.race([pending, new Promise((r) => setTimeout(r, waitMs).unref())]);
  return cached();
}

function start() {
  if (!config.geolocation.enabled || timer) return;
  refresh();
  timer = setInterval(refresh, REFRESH_MS);
  timer.unref();
}

function stop() {
  clearInterval(timer);
  timer = null;
}

// Tests: a canned nmcli output and a known last fix.
function setScanner(fn) { scanner = fn; }
function setLast(fix) { last = fix; }

module.exports = { start, stop, current, cached, refresh, parseNmcli, setScanner, setLast };
