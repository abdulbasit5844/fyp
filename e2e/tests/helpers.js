// Shared helpers: the running system's addresses (set by stack.js), the unit's
// database for picking seed records, and a signed-in dashboard page.
const path = require('path');
const { test: base, expect } = require('@playwright/test');
const { BACKEND } = require('../stack');

const mongoose = require(path.join(BACKEND, 'node_modules', 'mongoose'));

const env = () => ({
  unit: process.env.E2E_UNIT_URL,
  dash: process.env.E2E_DASH_URL,
  unitDb: process.env.E2E_UNIT_DB,
  dashDb: process.env.E2E_DASH_DB,
  adminEmail: process.env.E2E_ADMIN_EMAIL,
  adminPassword: process.env.E2E_ADMIN_PASSWORD,
  adminCookie: process.env.E2E_ADMIN_COOKIE,
  seedUsers: Number(process.env.E2E_SEED_USERS),
});
const SEED_PASSWORD = 'Seed@12345';

let conn;
async function unitDb() {
  if (!conn) conn = await mongoose.createConnection(env().unitDb).asPromise();
  return conn.db;
}

// A seeded account matching `filter`, e.g. an owner with a car and events.
async function seedUser(filter = { role: 'owner' }) {
  const db = await unitDb();
  return db.collection('users').findOne({ email: /@example\.(com|org|net)$/, suspended: false, isActive: true, ...filter });
}
async function seedOwnerWithEvents() {
  const db = await unitDb();
  const [row] = await db.collection('safetyevents').aggregate([
    { $group: { _id: '$owner', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 1 },
  ]).toArray();
  const user = await db.collection('users').findOne({ _id: row._id });
  return { user, events: row.n, cars: await db.collection('devices').countDocuments({ owner: row._id }) };
}

// The mobile app's API on the unit.
async function api(method, url, { token, body } = {}) {
  const res = await fetch(env().unit + url, {
    method,
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: json };
}
async function signIn(email, password = SEED_PASSWORD) {
  const r = await api('POST', '/api/auth/login', { body: { email, password } });
  return r.status === 200 ? r.body.accessToken : null;
}

// The dashboard's API, as the signed-in admin.
async function dashApi(method, url, body) {
  const res = await fetch(env().dash + url, {
    method,
    headers: { Cookie: env().adminCookie, ...(body && { 'Content-Type': 'application/json' }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

// Waits for the next sync(s) to bring a change across (the unit syncs every 2 s).
async function eventually(fn, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Condition not met in ${timeoutMs} ms${last ? `: ${last.message}` : ''}`);
}

// `adminPage`: a page already signed in to the dashboard (one sign-in for the
// whole run: the dashboard allows 20 sign-ins per 15 minutes).
const test = base.extend({
  adminPage: async ({ page, context }, use) => {
    const [name, value] = env().adminCookie.split('=');
    await context.addCookies([{ name, value, url: env().dash }]);
    await use(page);
  },
});

// Every page fades in; content must end up fully visible (regression: pages
// used to stay at opacity 0 after moving between them).
async function expectPageVisible(page) {
  await expect(page.locator('main > .page-in')).toHaveCSS('opacity', '1');
}

module.exports = {
  test, expect, env, SEED_PASSWORD, unitDb, seedUser, seedOwnerWithEvents, api, signIn, dashApi, eventually, expectPageVisible,
};
