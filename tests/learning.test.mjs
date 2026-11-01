import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completedProgress, remainingAccess, formatPrice } from '../src/domain/learning.mjs';
test('progress ignores duplicates and removed lessons and never exceeds 100%', () => {
  assert.deepEqual(completedProgress([{ id: 'a' }, { id: 'b' }], ['a', 'a', 'removed']), { completed: 1, total: 2, percent: 50 });
  assert.deepEqual(completedProgress([], ['a']), { completed: 0, total: 0, percent: 0 });
});
test('access ends exactly at expiry and revoked access never becomes active', () => {
  const now = Date.parse('2026-11-01T00:00:00Z');
  assert.equal(remainingAccess({ state: 'active', expiresAt: '2026-11-01T00:00:00Z' }, now).state, 'expired');
  assert.equal(remainingAccess({ state: 'revoked', expiresAt: '2027-01-01' }, now).state, 'revoked');
  assert.equal(remainingAccess({ state: 'active', expiresAt: 'broken' }, now).state, 'unavailable');
  assert.equal(remainingAccess({ state: 'active', expiresAt: '2026-11-01T00:30:00Z' }, now).label, 'Less than 1 hour left');
  assert.equal(remainingAccess({ state: 'active', expiresAt: '2026-11-02T01:00:00Z' }, now).days, 2);
});
test('unknown price is never mistaken for a free course', () => {
  assert.equal(formatPrice(null), 'Price coming soon'); assert.equal(formatPrice(0), 'Free'); assert.match(formatPrice(200000), /2,000/);
});
