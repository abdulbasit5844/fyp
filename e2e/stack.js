// Starts the whole system for the end-to-end tests, on throwaway databases:
//   - an in-memory MongoDB (one database for the unit, one for the dashboard)
//   - the admin dashboard (dashboard/server) with its built React app
//   - the vehicle unit's backend (backend/), syncing to the dashboard every 2 s
//   - the seed data (backend/scripts/seed.js), 120 users
// and waits until the dashboard has received everything. MQTT, WhatsApp, ntfy
// and location lookups are switched off one by one (development mode, so the
// dashboard sync runs): nothing leaves this machine.
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const DASH = path.join(ROOT, 'dashboard', 'server');
const WEB = path.join(ROOT, 'dashboard', 'web');
const { MongoMemoryServer } = require(path.join(BACKEND, 'node_modules', 'mongodb-memory-server'));

const SEED_USERS = 120;
const run = async (cmd, args, opts) => (await promisify(execFile)(cmd, args, { maxBuffer: 1 << 24, ...opts })).stdout;
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(what, fn, timeoutMs = 60000) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try { if (await fn()) return; } catch (e) { last = e; }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${what}${last ? `: ${last.message}` : ''}`);
}

function startNode(name, cwd, env, log) {
  const child = spawn(process.execPath, ['src/server.js'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const out = fs.createWriteStream(log);
  child.stdout.pipe(out);
  child.stderr.pipe(out);
  child.on('exit', (code) => { if (code && code !== 143) console.error(`[e2e] ${name} exited with ${code}; see ${log}`); });
  return child;
}

async function start() {
  // The dashboard serves its React app from dashboard/server/public.
  if (!fs.existsSync(path.join(DASH, 'public', 'index.html'))) {
    console.log('[e2e] building the dashboard web app');
    await run('npm', ['run', 'build', '--silent'], { cwd: WEB });
  }

  const logs = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-e2e-'));
  const mongo = await MongoMemoryServer.create();
  const unitDb = `${mongo.getUri()}dms`;
  const dashDb = `${mongo.getUri()}dms_admin`;
  const [unitPort, dashPort] = [await freePort(), await freePort()];
  const unitUrl = `http://127.0.0.1:${unitPort}`;
  const dashUrl = `http://127.0.0.1:${dashPort}`;

  // Dashboard: first admin and the unit's sync key, made with its own scripts.
  const dashEnv = { ...process.env, NODE_ENV: 'development', MONGODB_URI: dashDb, PORT: String(dashPort), JWT_SECRET: 'e2e-dashboard-secret' };
  const adminOut = await run(process.execPath, ['scripts/create-admin.js', 'admin@e2e.test', 'E2E Admin'], { cwd: DASH, env: dashEnv });
  const adminPassword = adminOut.match(/Password: (\S+)/)[1];
  const keyOut = await run(process.execPath, ['scripts/create-unit.js', 'pi-e2e-01', 'E2E unit'], { cwd: DASH, env: dashEnv });
  const syncKey = keyOut.match(/DASHBOARD_SYNC_KEY=(\S+)/)[1];
  const dashboard = startNode('dashboard', DASH, dashEnv, path.join(logs, 'dashboard.log'));
  await waitFor('the dashboard', async () => (await fetch(`${dashUrl}/api/health`)).ok);

  // Seed the unit's database before its backend starts, as on a real unit.
  const unitEnv = {
    ...process.env, NODE_ENV: 'development', MONGODB_URI: unitDb, PORT: String(unitPort), JWT_SECRET: 'e2e-unit-secret',
    MQTT_URL: 'disabled', WHATSAPP: 'off', NTFY: 'off', GEOLOCATION: 'off', CLIPS_DIR: path.join(logs, 'clips'),
    DASHBOARD_URL: dashUrl, DASHBOARD_SYNC_KEY: syncKey, DASHBOARD_SYNC_INTERVAL_MS: '2000',
  };
  const seedOut = await run(process.execPath, ['scripts/seed.js', '--users', String(SEED_USERS)], { cwd: BACKEND, env: unitEnv });
  const unit = startNode('unit backend', BACKEND, unitEnv, path.join(logs, 'unit.log'));
  await waitFor('the unit backend', async () => (await fetch(`${unitUrl}/api/health`)).ok);

  // Signed-in admin, to watch the sync arrive.
  const login = await fetch(`${dashUrl}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@e2e.test', password: adminPassword }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  await waitFor('the seed data to reach the dashboard', async () => {
    const s = await (await fetch(`${dashUrl}/api/stats/overview`, { headers: { Cookie: cookie } })).json();
    return s.totals?.accounts >= SEED_USERS;
  }, 120000);

  const state = { unitUrl, dashUrl, unitDb, dashDb, adminEmail: 'admin@e2e.test', adminPassword, seedUsers: SEED_USERS, logs };
  Object.assign(process.env, {
    E2E_UNIT_URL: unitUrl, E2E_DASH_URL: dashUrl, E2E_UNIT_DB: unitDb, E2E_DASH_DB: dashDb,
    E2E_ADMIN_EMAIL: state.adminEmail, E2E_ADMIN_PASSWORD: adminPassword, E2E_ADMIN_COOKIE: cookie, E2E_SEED_USERS: String(SEED_USERS),
  });
  console.log(`[e2e] unit ${unitUrl}, dashboard ${dashUrl}, logs ${logs}`);
  console.log(`[e2e] ${seedOut.split('\n').filter(Boolean).slice(1, 4).map((l) => l.trim()).join('; ')}`);

  return async function stop() {
    unit.kill('SIGTERM');
    dashboard.kill('SIGTERM');
    await sleep(300);
    await mongo.stop();
  };
}

module.exports = { start, BACKEND };
