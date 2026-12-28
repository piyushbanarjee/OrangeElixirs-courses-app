import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createPurchaseWebhook } from '../purchase-webhook.mjs';

function createMockDb(initial = []) {
  const records = new Map(initial);
  const makeQuery = (prefix, filters = []) => ({
    where: (field, op, value) => makeQuery(prefix, [...filters, { field, op, value }]),
    _exec() {
      const docs = [];
      for (const [path, data] of records.entries()) {
        if (!path.startsWith(prefix + '/')) continue;
        const rest = path.slice(prefix.length + 1);
        if (rest.includes('/')) continue;
        if (filters.every(f => f.op === '==' && data[f.field] === f.value)) {
          docs.push({ id: rest, ref: path, exists: true, data: () => data });
        }
      }
      return { docs };
    },
  });
  return {
    records,
    doc: path => path,
    collection: prefix => makeQuery(prefix),
    runTransaction: work => {
      let wrote = false;
      const assertReadAllowed = () => {
        if (wrote) throw new Error('Firestore transactions require all reads to be executed before all writes.');
      };
      return work({
        getAll: async (...refs) => {
          assertReadAllowed();
          return refs.map(ref => { const d = records.get(ref); return { exists: records.has(ref), data: () => structuredClone(d) }; });
        },
        get: async target => {
          assertReadAllowed();
          if (typeof target !== 'string') return target._exec();
          const d = records.get(target);
          return { id: target.split('/').at(-1), ref: target, exists: records.has(target), data: () => structuredClone(d) };
        },
        create: (ref, data) => { wrote = true; assert.ok(!records.has(ref)); records.set(ref, data); },
        set: (ref, data, opts) => { wrote = true; records.set(ref, opts?.merge ? { ...(records.get(ref) || {}), ...data } : data); },
        update: (ref, data) => { wrote = true; records.set(ref, { ...records.get(ref), ...data }); },
      });
    },
  };
}

test('verified pass is idempotent, stacks, gates sandbox by tester allowlist, and preserves access on partial refund', async () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const db = createMockDb([['courses/course', { title: 'Sample' }]]);
  const { records } = db;
  const webhook = createPurchaseWebhook({ db, secret: 'example', courseId: 'course', products: { APP_STORE: 'pass', PLAY_STORE: 'play_pass' }, now: () => now });
  const event = { type: 'NON_RENEWING_PURCHASE', store: 'APP_STORE', product_id: 'pass',
    transaction_id: 'purchase-1', app_user_id: 'student', environment: 'PRODUCTION', purchased_at_ms: now };
  const send = (updated = {}, authorization = 'Bearer example') => webhook({
    method: 'POST', get: () => authorization, body: { event: { ...event, ...updated } },
  }, { sendStatus: status => status });
  const path = 'users/student/enrollments/course';

  assert.equal(await send({}, 'wrong'), 401);

  // Unlisted Play Store sandbox stays denied without sandbox_testers allowlist.
  assert.equal(await send({ environment: 'SANDBOX', store: 'PLAY_STORE', product_id: 'play_pass', app_user_id: 'unlisted-play', transaction_id: 'play-sbx' }), 204);
  assert.equal(records.has('users/unlisted-play/enrollments/course'), false);

  // B3: Unlisted App Store sandbox gets a 24-hour SANDBOX review window.
  assert.equal(await send({ environment: 'SANDBOX', app_user_id: 'apple-review', transaction_id: 'apple-sbx' }), 204);
  assert.equal(records.get('users/apple-review/enrollments/course').status, 'active');
  assert.equal(records.get('users/apple-review/enrollments/course').environment, 'SANDBOX');
  assert.equal(records.get('users/apple-review/enrollments/course').expiresAt, '2026-12-02T00:00:00.000Z');
  assert.equal(records.get('users/apple-review/enrollments/course').pricePaise, null);

  records.set('sandbox_testers/reviewer', { allowed: true });
  assert.equal(await send({ environment: 'SANDBOX', app_user_id: 'reviewer', transaction_id: 'sbx-1' }), 204);
  assert.equal(records.get('users/reviewer/enrollments/course').status, 'active');

  assert.equal(await send({ id: 'evt-p1' }), 204);
  assert.equal(records.get(path).expiresAt, '2026-12-31T00:00:00.000Z');
  assert.ok(records.has('processed_events/rc_evt-p1'));
  // Duplicate event.id is ignored idempotently even if transaction fields vary.
  assert.equal(await send({ id: 'evt-p1', type: 'CANCELLATION' }), 204);
  assert.equal(records.get(path).status, 'active');

  assert.equal(await send({ id: 'evt-p1-cancel', type: 'CANCELLATION' }), 204);
  assert.equal(records.get(path).status, 'refunded');
  assert.equal(await send({ id: 'evt-p1-redeliver-nonrenew' }), 204);
  assert.equal(records.get(path).status, 'refunded');
  // H4: Redelivered INITIAL_PURCHASE with a new event ID never resurrects a refunded receipt.
  assert.equal(await send({ id: 'evt-p1-redeliver-initial', type: 'INITIAL_PURCHASE', expiration_at_ms: now + 90 * 86400000 }), 204);
  assert.equal(records.get(path).status, 'refunded');

  records.set('courses/course', { title: 'Sample', accessDays: 45, accessTerms: [
    { effectiveAtMs: 0, accessDays: 30 },
    { effectiveAtMs: now + 1000, accessDays: 45 },
  ] });
  assert.equal(await send({ transaction_id: 'purchase-2' }), 204);
  assert.equal(records.get(path).accessDays, 30);
  assert.equal(records.get(path).expiresAt, '2026-12-31T00:00:00.000Z');

  assert.equal(await send({ transaction_id: 'purchase-3', purchased_at_ms: now + 2000 }), 204);
  assert.equal(records.get(path).accessDays, 45);
  assert.equal(records.get(path).status, 'active');
  assert.equal(records.get(path).expiresAt, '2027-02-14T00:00:00.000Z');

  assert.equal(await send({ type: 'CANCELLATION', transaction_id: 'purchase-3' }), 204);
  assert.equal(records.get(path).status, 'active');
  assert.equal(records.get(path).expiresAt, '2026-12-31T00:00:00.000Z');

  // H3: Anonymous RevenueCat IDs in TRANSFER events return 204 instead of 400.
  assert.equal(await send({
    type: 'TRANSFER',
    transferred_from: ['$RCAnonymousID:abc123'],
    transferred_to: ['dest'],
  }), 204);

  const p2Id = createHash('sha256').update('PRODUCTION:APP_STORE:purchase-2').digest('hex');
  assert.equal(records.get('users/student/purchases/' + p2Id).status, 'completed');
  assert.equal(await send({ type: 'TRANSFER', transferred_from: ['student'], transferred_to: ['dest'] }), 204);
  assert.equal(records.get('users/student/enrollments/course').status, 'revoked');
  assert.equal(records.get('users/dest/enrollments/course').status, 'active');

  const rcNow = now + 10000;
  assert.equal(await send({
    type: 'INITIAL_PURCHASE',
    transaction_id: 'sub-1',
    app_user_id: 'sub-user',
    purchased_at_ms: rcNow,
    expiration_at_ms: rcNow + 15 * 86400000,
  }), 204);
  assert.equal(records.get('users/sub-user/enrollments/course').status, 'active');
  assert.equal(records.get('users/sub-user/enrollments/course').autoRenewing, true);
  assert.equal(records.get('users/sub-user/enrollments/course').expiresAt, new Date(rcNow + 15 * 86400000).toISOString());

  assert.equal(await send({
    type: 'BILLING_ISSUE',
    transaction_id: 'sub-1',
    app_user_id: 'sub-user',
    grace_period_expiration_at_ms: rcNow + 20 * 86400000,
  }), 204);
  assert.equal(records.get('users/sub-user/enrollments/course').status, 'active');
  assert.equal(records.get('users/sub-user/enrollments/course').billingIssue, true);
  assert.equal(records.get('users/sub-user/enrollments/course').expiresAt, new Date(rcNow + 20 * 86400000).toISOString());

  assert.equal(await send({
    type: 'RENEWAL',
    transaction_id: 'sub-1',
    app_user_id: 'sub-user',
    purchased_at_ms: rcNow,
    expiration_at_ms: rcNow + 45 * 86400000,
  }), 204);
  assert.equal(records.get('users/sub-user/enrollments/course').billingIssue, false);
  assert.equal(records.get('users/sub-user/enrollments/course').autoRenewing, true);
  assert.equal(records.get('users/sub-user/enrollments/course').expiresAt, new Date(rcNow + 45 * 86400000).toISOString());

  assert.equal(await send({
    type: 'CANCELLATION',
    transaction_id: 'sub-1',
    app_user_id: 'sub-user',
    cancel_reason: 'UNSUBSCRIBE',
    expiration_at_ms: rcNow + 45 * 86400000,
  }), 204);
  assert.equal(records.get('users/sub-user/enrollments/course').status, 'active');
  assert.equal(records.get('users/sub-user/enrollments/course').autoRenewing, false);
  assert.equal(records.get('users/sub-user/enrollments/course').autoRenew, false);
  assert.equal(records.get('users/sub-user/enrollments/course').expiresAt, new Date(rcNow + 45 * 86400000).toISOString());

  assert.equal(await send({
    type: 'UNCANCELLATION',
    transaction_id: 'sub-1',
    app_user_id: 'sub-user',
    purchased_at_ms: rcNow,
    expiration_at_ms: rcNow + 45 * 86400000,
  }), 204);
  assert.equal(records.get('users/sub-user/enrollments/course').status, 'active');
  assert.equal(records.get('users/sub-user/enrollments/course').autoRenewing, true);

  assert.equal(await send({
    type: 'EXPIRATION',
    transaction_id: 'sub-1',
    app_user_id: 'sub-user',
  }), 204);
  assert.equal(records.get('users/sub-user/enrollments/course').status, 'expired');
  assert.equal(records.get('users/sub-user/enrollments/course').autoRenewing, false);

  assert.equal(await send({
    type: 'CANCELLATION',
    transaction_id: 'sub-1',
    app_user_id: 'sub-user',
    cancel_reason: 'CUSTOMER_SUPPORT',
    expiration_at_ms: rcNow + 45 * 86400000,
  }), 204);
  assert.equal(records.get('users/sub-user/enrollments/course').status, 'refunded');
  assert.equal(await send({
    type: 'RENEWAL',
    transaction_id: 'sub-1',
    app_user_id: 'sub-user',
    purchased_at_ms: rcNow,
    expiration_at_ms: rcNow + 75 * 86400000,
  }), 204);
  assert.equal(records.get('users/sub-user/enrollments/course').status, 'refunded');

  assert.equal(await send({
    store: 'TEST_STORE',
    product_id: 'test_pass',
    transaction_id: 'test-1',
    app_user_id: 'reviewer',
    environment: 'SANDBOX',
  }), 204);
  assert.equal(records.has('users/reviewer/purchases/' + createHash('sha256').update('SANDBOX:TEST_STORE:test-1').digest('hex')), false);

  const testWebhook = createPurchaseWebhook({
    db,
    secret: 'example',
    courseId: 'course',
    products: { APP_STORE: 'pass', TEST_STORE: 'test_pass' },
    now: () => now,
  });
  const sendTest = updated => testWebhook({
    method: 'POST',
    get: () => 'Bearer example',
    body: { event: { ...event, ...updated } },
  }, { sendStatus: status => status });
  assert.equal(await sendTest({
    store: 'TEST_STORE',
    product_id: 'test_pass',
    transaction_id: 'test-prod-rejected',
    app_user_id: 'student',
    environment: 'PRODUCTION',
  }), 204);
  assert.equal(records.has('users/student/purchases/' + createHash('sha256').update('PRODUCTION:TEST_STORE:test-prod-rejected').digest('hex')), false);
  assert.equal(records.get('users/student/enrollments/course').status, 'revoked');

  assert.equal(await sendTest({
    store: 'TEST_STORE',
    product_id: 'test_pass',
    transaction_id: 'test-2',
    app_user_id: 'reviewer',
    environment: 'SANDBOX',
  }), 204);
  assert.equal(records.has('users/reviewer/purchases/' + createHash('sha256').update('SANDBOX:TEST_STORE:test-2').digest('hex')), true);
});

test('webhook ignores late-arriving older events and records orphaned purchases for missing Auth users', async () => {
  const now = Date.parse('2026-12-10T00:00:00.000Z');
  const db = createMockDb([['courses/course', { title: 'Sample' }]]);
  const { records } = db;
  const auth = {
    getUser: async uid => {
      if (uid === 'deleted-user') {
        const err = new Error('User not found');
        err.code = 'auth/user-not-found';
        throw err;
      }
      return { uid };
    },
  };
  const webhook = createPurchaseWebhook({
    db,
    auth,
    secret: 'example',
    courseId: 'course',
    products: { APP_STORE: 'pass', PLAY_STORE: 'play_pass' },
    now: () => now,
  });
  const send = body => webhook({
    method: 'POST',
    get: () => 'Bearer example',
    body: { event: body },
  }, { sendStatus: status => status });

  // Newer RENEWAL arrives first at t = now.
  assert.equal(await send({
    id: 'evt-new-renewal',
    type: 'RENEWAL',
    store: 'MAC_APP_STORE',
    product_id: 'pass',
    transaction_id: 'sub-ordered',
    app_user_id: 'alice',
    environment: 'PRODUCTION',
    purchased_at_ms: now,
    event_timestamp_ms: now,
    expiration_at_ms: now + 30 * 86400000,
  }), 204);
  assert.equal(records.get('users/alice/enrollments/course').status, 'active');
  assert.equal(records.get('users/alice/enrollments/course').source, 'APP_STORE');

  // Stale EXPIRATION with older event_timestamp_ms arrives late and MUST be ignored.
  assert.equal(await send({
    id: 'evt-stale-exp',
    type: 'EXPIRATION',
    store: 'APP_STORE',
    product_id: 'pass',
    transaction_id: 'sub-ordered',
    app_user_id: 'alice',
    environment: 'PRODUCTION',
    event_timestamp_ms: now - 5000,
  }), 204);
  assert.equal(records.get('users/alice/enrollments/course').status, 'active');
  assert.ok(records.has('processed_events/rc_evt-stale-exp'));

  // Missing Firebase Auth user writes to orphaned_purchases instead of crediting account.
  assert.equal(await send({
    id: 'evt-orphan',
    type: 'INITIAL_PURCHASE',
    store: 'APP_STORE',
    product_id: 'pass',
    transaction_id: 'tx-orphan',
    app_user_id: 'deleted-user',
    environment: 'PRODUCTION',
    purchased_at_ms: now,
    event_timestamp_ms: now,
    expiration_at_ms: now + 30 * 86400000,
  }), 204);
  const orphanId = createHash('sha256').update('PRODUCTION:APP_STORE:tx-orphan').digest('hex');
  assert.equal(records.has('users/deleted-user/enrollments/course'), false);
  assert.equal(records.has('users/deleted-user/purchases/' + orphanId), false);
  assert.equal(records.get('orphaned_purchases/' + orphanId).uid, 'deleted-user');
  assert.equal(records.get('orphaned_purchases/' + orphanId).reason, 'auth_user_not_found');

  // Unknown store is rejected instead of mapping to APP_STORE.
  assert.equal(await send({
    id: 'evt-unknown-store',
    type: 'INITIAL_PURCHASE',
    store: 'AMAZON',
    product_id: 'pass',
    transaction_id: 'tx-amazon',
    app_user_id: 'alice',
    environment: 'SANDBOX',
    purchased_at_ms: now,
  }), 204);
  assert.equal(records.has('processed_events/rc_evt-unknown-store'), false);
});
