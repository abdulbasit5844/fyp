// Pure helpers: the risk score and safe search. The full API is tested end to
// end with a real unit backend in backend/test/dashboard-sync.integration.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { riskScore } = require('../src/services/presenters');
const { contains, paging, isId } = require('../src/utils/query');

test('risk is a rate per car and per week', () => {
  const month = [{ eventType: 'drowsiness', severity: 'critical', n: 8, escalated: 2 }];
  const one = riskScore(month, { vehicles: 1, days: 30 });
  const two = riskScore(month, { vehicles: 2, days: 30 });
  assert.ok(two.score < one.score, 'the same events over two cars is less risk per car');
  assert.ok(riskScore(month, { vehicles: 1, days: 90 }).score < one.score, 'spread over a longer period is less risk');
  assert.deepEqual(riskScore([], {}), { score: 0, level: 'low' });
  // A few yawns a month is low; frequent critical drowsiness with escalations is high.
  assert.equal(riskScore([{ eventType: 'yawning', severity: 'warning', n: 10 }], { days: 30 }).level, 'low');
  assert.equal(riskScore([{ eventType: 'drowsiness', severity: 'critical', n: 30, escalated: 10 }], { days: 30 }).level, 'high');
  assert.ok(riskScore([{ eventType: 'drowsiness', severity: 'critical', n: 1e6, escalated: 1e6 }]).score <= 100);
});

test('search text is matched literally, case-insensitive', () => {
  assert.equal(contains(''), null);
  assert.equal(contains('   '), null);
  const r = contains('a.b+c@x.com');
  assert.ok(r.test('A.B+C@X.COM'));
  assert.ok(!r.test('aXb+c@x.com'));
  assert.ok(!contains('.*').test('anything'));
});

test('paging is clamped', () => {
  assert.deepEqual(paging({ page: '-3', limit: '1000' }), { page: 1, limit: 100, skip: 0 });
  assert.deepEqual(paging({ page: '3', limit: '10' }), { page: 3, limit: 10, skip: 20 });
  assert.equal(isId('6b15f0687e9b92d78b97d15e'), true);
  assert.equal(isId('xyz'), false);
  assert.equal(isId({ $gt: '' }), false);
});
