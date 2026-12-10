// The mobile app's side: what an owner or family member gets from the unit's
// API, and that their actions reach the dashboard.
const { test, expect, api, signIn, seedUser, seedOwnerWithEvents, dashApi, eventually, unitDb, SEED_PASSWORD } = require('./helpers');

test.describe('Mobile app API on the vehicle unit', () => {
  test('a seeded owner signs in and sees their cars, events, drivers, contacts and settings', async () => {
    const { user, events, cars } = await seedOwnerWithEvents();
    const token = await signIn(user.email);
    expect(token, `sign-in for ${user.email}`).toBeTruthy();

    const me = await api('GET', '/api/auth/me', { token });
    expect(me.body.user?.email ?? me.body.email).toBe(user.email);

    const devices = await api('GET', '/api/devices', { token });
    expect(devices.status).toBe(200);
    const list = devices.body.devices ?? devices.body.items ?? devices.body;
    expect(list).toHaveLength(cars);

    const ev = await api('GET', '/api/events?limit=20', { token });
    expect(ev.status).toBe(200);
    const total = ev.body.total ?? ev.body.pagination?.total;
    expect(total).toBe(events);
    const items = ev.body.events ?? ev.body.items;
    expect(items.length).toBeGreaterThan(0);
    for (const e of items) expect(['warning', 'critical']).toContain(e.severity);

    for (const url of ['/api/drivers', '/api/contacts', '/api/config']) {
      expect((await api('GET', url, { token })).status, url).toBe(200);
    }
  });

  test('wrong password is refused and does not reveal whether the account exists', async () => {
    const user = await seedUser();
    const bad = await api('POST', '/api/auth/login', { body: { email: user.email, password: 'not-the-password' } });
    const none = await api('POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: 'whatever123' } });
    expect(bad.status).toBe(401);
    expect(none.status).toBe(401);
    expect(bad.body.error ?? bad.body.message).toBe(none.body.error ?? none.body.message);
  });

  test('a family member sees the owner\'s events but cannot change settings', async () => {
    const member = await seedUser({ role: 'family' });
    const token = await signIn(member.email);
    expect(token).toBeTruthy();
    expect((await api('GET', '/api/events', { token })).status).toBe(200);
    const change = await api('PATCH', '/api/config', { token, body: { earThreshold: 0.22 } });
    expect(change.status).toBe(403);
  });

  test('an owner acknowledges an alert in the app and the dashboard shows it acknowledged', async () => {
    const db = await unitDb();
    // An alert still waiting for the driver.
    const owner = await seedUser({ role: 'owner' });
    const device = await db.collection('devices').findOne({ owner: owner._id });
    test.skip(!device, 'this owner has no car');
    const id = `e2e-${Date.now()}`;
    const { insertedId } = await db.collection('safetyevents').insertOne({
      edgeEventId: id, owner: owner._id, device: device._id, eventType: 'drowsiness', severity: 'critical', status: 'active',
      description: 'Eyes closed for 2.6 s', detectedAt: new Date(), createdAt: new Date(), updatedAt: new Date(),
    });
    const token = await signIn(owner.email);
    const ack = await api('POST', `/api/events/${insertedId}/acknowledge`, { token });
    expect(ack.status).toBe(200);

    const seen = await eventually(async () => {
      const r = await dashApi('GET', `/api/events?q=${encodeURIComponent(owner.email)}&page=1`);
      return r.body.items.find((e) => e.remoteId === String(insertedId) && e.status === 'acknowledged');
    });
    expect(seen.acknowledgedVia).toBe('mobile_app');
  });

  test('a new account registered in the app appears on the dashboard', async () => {
    const email = `new.driver.${Date.now()}@example.com`;
    const reg = await api('POST', '/api/auth/register', { body: { name: 'Hamid Raza', email, password: SEED_PASSWORD } });
    expect(reg.status).toBe(201);
    const found = await eventually(async () => (await dashApi('GET', `/api/users?q=${encodeURIComponent(email)}`)).body.items[0]);
    expect(found.name).toBe('Hamid Raza');
    expect(found.role).toBe('owner');
  });
});
