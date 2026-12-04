// The ntfy sender must get past an address that resets every connection.
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const dns = require('dns');
const net = require('net');

test('phone notifications skip a server address that cannot be reached', async () => {
  const got = [];
  const good = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { got.push(JSON.parse(b)); res.end(JSON.stringify({ id: 'abc' })); });
  });
  await new Promise((r) => good.listen(0, '127.0.0.1', r));
  const port = good.address().port;
  // A "server" on another loopback address that resets every connection.
  const bad = net.createServer((s) => s.resetAndDestroy());
  await new Promise((r) => bad.listen(port, '127.0.0.2', r).on('error', () => r()));

  const realLookup = dns.promises.lookup;
  dns.promises.lookup = async () => [{ address: '127.0.0.2', family: 4 }, { address: '127.0.0.1', family: 4 }];
  process.env.NTFY = 'on';
  const config = require('../src/config');
  config.ntfy = { url: `http://ntfy.test:${port}`, enabled: true };
  const notify = require('../src/services/notificationService');
  try {
    const r = await notify.sendPhone('dms-topic', { title: 'T', body: 'B', priority: 5, tags: ['sos'] });
    assert.deepEqual(r, { ok: true, id: 'abc' });
    assert.equal(got[0].topic, 'dms-topic');
    assert.equal(got[0].message, 'B');
    assert.equal(got[0].priority, 5);
    // The bad address is now tried last: the next send goes straight to the good one.
    const r2 = await notify.sendPhone('dms-topic', { title: 'T2', body: 'B2' });
    assert.equal(r2.ok, true);
  } finally {
    dns.promises.lookup = realLookup;
    good.close(); bad.close();
  }
});
