import test from 'node:test';
import assert from 'node:assert/strict';
import { createPurchaseWebhook } from '../purchase-webhook.mjs';

test('verified pass is idempotent, expires after 30 days and revokes on refund', async () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const records = new Map([['courses/course', { title: 'Sample' }]]);
  const db = {
    doc: path => path,
    runTransaction: work => work({
      getAll: async (...refs) => refs.map(ref => ({ exists: records.has(ref), data: () => records.get(ref) })),
      create: (ref, data) => { assert.ok(!records.has(ref)); records.set(ref, data); },
      set: (ref, data) => records.set(ref, data),
      update: (ref, data) => records.set(ref, { ...records.get(ref), ...data }),
    }),
  };
  const webhook = createPurchaseWebhook({ db, secret: 'example', courseId: 'course', products: { APP_STORE: 'pass' }, now: () => now });
  const event = { type: 'NON_RENEWING_PURCHASE', store: 'APP_STORE', product_id: 'pass',
    transaction_id: 'purchase-1', app_user_id: 'student', environment: 'PRODUCTION', purchased_at_ms: now };
  const send = (updated = {}, authorization = 'Bearer example') => webhook({
    method: 'POST', get: () => authorization, body: { event: { ...event, ...updated } },
  }, { sendStatus: status => status });
  const path = 'users/student/enrollments/course';
  assert.equal(await send({}, 'wrong'), 401);
  assert.equal(await send({ environment: 'SANDBOX' }), 204);
  assert.equal(records.has(path), false);
  assert.equal(await send(), 204);
  assert.equal(records.get(path).expiresAt, '2026-12-31T00:00:00.000Z');
  assert.equal(await send(), 204);
  assert.equal(records.size, 4);
  assert.equal(await send({ type: 'CANCELLATION' }), 204);
  assert.equal(records.get(path).status, 'refunded');
  assert.equal(await send(), 204);
  assert.equal(records.get(path).status, 'refunded');
  records.set('courses/course', { title: 'Sample', accessDays: 45, accessTerms: [
    { effectiveAtMs: 0, accessDays: 30 },
    { effectiveAtMs: now + 1000, accessDays: 45 },
  ] });
  assert.equal(await send({ transaction_id: 'purchase-2' }), 204);
  assert.equal(records.get(path).accessDays, 30);
  assert.equal(await send({ transaction_id: 'purchase-3', purchased_at_ms: now + 2000 }), 204);
  assert.equal(records.get(path).accessDays, 45);
  assert.equal(records.get(path).status, 'active');
});
