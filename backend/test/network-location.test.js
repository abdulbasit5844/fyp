const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseNmcli } = require('../src/services/networkLocation');

test('nmcli Wi-Fi list becomes geolocation access points', () => {
  const out = [
    'A8\\:BB\\:CC\\:00\\:11\\:22:80:6:Home Wi-Fi',
    'a8\\:bb\\:cc\\:00\\:11\\:22:70:6:Home Wi-Fi', // same AP twice
    '00\\:1A\\:2B\\:3C\\:4D\\:5E:40:11:Office\\:Guest', // ':' inside the SSID
    '7A\\:8C\\:6C\\:89\\:45\\:97:95:1:iPhone', // phone hotspot (locally administered MAC)
    '10\\:20\\:30\\:40\\:50\\:60:60:36:Cafe_nomap', // opted out of location services
    '',
  ].join('\n');
  assert.deepEqual(parseNmcli(out), [
    { macAddress: 'a8:bb:cc:00:11:22', signalStrength: -60, channel: 6 },
    { macAddress: '00:1a:2b:3c:4d:5e', signalStrength: -80, channel: 11 },
  ]);
  assert.deepEqual(parseNmcli(''), []);
});
