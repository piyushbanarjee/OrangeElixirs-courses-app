import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createStudentApi } from '../student-api.mjs';
import { cleanupAbandonedAccounts } from '../account-deletion.mjs';

const DAY_MS = 86400000;

function createMockDb(initial = []) {
  const records = new Map(initial);
  const makeSnap = path => {
    const data = records.get(path);
    return {
      id: path.split('/').at(-1),
      ref: path,
      exists: records.has(path),
      data: () => (data === undefined ? undefined : structuredClone(data)),
    };
  };
  const makeQuery = (prefix, filters = [], orders = [], max = null, cursor = null) => ({
    where: (field, op, value) => makeQuery(prefix, [...filters, { field, op, value }], orders, max, cursor),
    orderBy: field => makeQuery(prefix, filters, [...orders, field], max, cursor),
    limit: n => makeQuery(prefix, filters, orders, n, cursor),
    startAfter: snap => makeQuery(prefix, filters, orders, max, snap),
    async get() {
      let docs = [];
      for (const [path, data] of records.entries()) {
        if (!path.startsWith(prefix + '/')) continue;
        const rest = path.slice(prefix.length + 1);
        if (rest.includes('/')) continue;
        const ok = filters.every(f => {
          const val = data[f.field];
          if (f.op === '==') return val === f.value;
          if (f.op === '>=') return val >= f.value;
          if (f.op === '<=') return val <= f.value;
          return false;
        });
        if (ok) docs.push(makeSnap(path));
      }
      if (orders.length) {
        docs.sort((a, b) => {
          for (const field of orders) {
            const av = field === '__name__' ? a.id : a.data()[field];
            const bv = field === '__name__' ? b.id : b.data()[field];
            if (av < bv) return -1;
            if (av > bv) return 1;
          }
          return 0;
        });
      }
      if (cursor) {
        const idx = docs.findIndex(d => d.id === cursor.id);
        if (idx >= 0) docs = docs.slice(idx + 1);
      }
      if (max !== null) docs = docs.slice(0, max);
      return {
        docs,
        empty: docs.length === 0,
        size: docs.length,
      };
    },
  });
  const docApi = path => ({
    path,
    id: path.split('/').at(-1),
    get: async () => makeSnap(path),
    set: async (data, opts) => {
      records.set(path, opts?.merge ? { ...(records.get(path) || {}), ...structuredClone(data) } : structuredClone(data));
    },
    update: async data => {
      if (!records.has(path)) throw new Error(`Missing doc: ${path}`);
      records.set(path, { ...records.get(path), ...structuredClone(data) });
    },
    delete: async () => { records.delete(path); },
  });
  return {
    records,
    doc: path => docApi(path),
    collection: prefix => makeQuery(prefix),
    recursiveDelete: async ref => {
      const prefix = typeof ref === 'string' ? ref : ref.path;
      for (const key of [...records.keys()]) {
        if (key === prefix || key.startsWith(prefix + '/')) records.delete(key);
      }
    },
    runTransaction: async work => {
      let wrote = false;
      const assertReadAllowed = () => {
        if (wrote) throw new Error('Firestore transactions require all reads before writes.');
      };
      return work({
        getAll: async (...refs) => {
          assertReadAllowed();
          return refs.map(r => makeSnap(typeof r === 'string' ? r : r.path));
        },
        get: async target => {
          assertReadAllowed();
          if (typeof target?.get === 'function' && !target.path) return target.get();
          return makeSnap(typeof target === 'string' ? target : target.path);
        },
        create: (ref, data) => {
          wrote = true;
          const p = typeof ref === 'string' ? ref : ref.path;
          assert.ok(!records.has(p), `Doc already exists: ${p}`);
          records.set(p, structuredClone(data));
        },
        set: (ref, data, opts) => {
          wrote = true;
          const p = typeof ref === 'string' ? ref : ref.path;
          records.set(p, opts?.merge ? { ...(records.get(p) || {}), ...structuredClone(data) } : structuredClone(data));
        },
        update: (ref, data) => {
          wrote = true;
          const p = typeof ref === 'string' ? ref : ref.path;
          records.set(p, { ...records.get(p), ...structuredClone(data) });
        },
        delete: ref => {
          wrote = true;
          const p = typeof ref === 'string' ? ref : ref.path;
          records.delete(p);
        },
      });
    },
  };
}

function makeAuth(deleted = []) {
  return {
    verifyIdToken: async uid => ({
      uid,
      email: `${uid}@example.com`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    }),
    deleteUser: async uid => { deleted.push(uid); },
  };
}

test('purchases/sync never shortens stacked expiresAt when only autoRenewing or billingIssue changes', async () => {
  const clock = Date.parse('2026-12-01T00:00:00.000Z');
  const stackedExpiryIso = new Date(clock + 90 * DAY_MS).toISOString();
  const shorterRcExpiryIso = new Date(clock + 30 * DAY_MS).toISOString();
  const db = createMockDb([
    ['courses/course', { title: 'Course', status: 'published', accessDays: 30, modules: [] }],
    ['users/alice/enrollments/course', {
      courseId: 'course',
      status: 'active',
      expiresAt: stackedExpiryIso,
      autoRenewing: true,
      autoRenew: true,
      billingIssue: false,
      purchaseId: 'stacked-purchase',
    }],
  ]);
  const app = createStudentApi({
    db,
    auth: makeAuth(),
    chapterCourseId: 'course',
    hotDocCacheTtlMs: 0,
    storeProducts: { APP_STORE: 'apple_pass', PLAY_STORE: 'play_pass' },
    revenueCatEntitlementId: 'pro',
    now: () => clock,
    fetchRevenueCatSubscriber: async () => ({
      subscriber: {
        entitlements: { pro: { product_identifier: 'play_pass', purchase_date: new Date(clock - 1000).toISOString(), expires_date: shorterRcExpiryIso } },
        subscriptions: {
          play_pass: {
            store: 'play_store',
            is_sandbox: false,
            store_transaction_id: 'tx-shorter',
            purchase_date: new Date(clock - 1000).toISOString(),
            expires_date: shorterRcExpiryIso,
            unsubscribe_detected_at: new Date(clock - 500).toISOString(),
            billing_issues_detected_at: new Date(clock - 500).toISOString(),
          },
        },
      },
    }),
  });

  const res = await request(app).post('/purchases/sync').set('Authorization', 'Bearer alice').send({}).expect(200);
  assert.equal(res.body.active, true);
  const enrollment = db.records.get('users/alice/enrollments/course');
  assert.equal(enrollment.expiresAt, stackedExpiryIso);
  assert.equal(enrollment.purchaseId, 'stacked-purchase');
  assert.equal(enrollment.autoRenewing, false);
  assert.equal(enrollment.autoRenew, false);
  assert.equal(enrollment.billingIssue, true);
});

test('purchases/sync rejects unknown store values and enforces unified sandbox policy', async () => {
  const clock = Date.parse('2026-12-01T00:00:00.000Z');
  const futureIso = new Date(clock + 15 * DAY_MS).toISOString();
  const db = createMockDb([
    ['courses/course', { title: 'Course', status: 'published', accessDays: 30, modules: [] }],
  ]);
  const app = createStudentApi({
    db,
    auth: makeAuth(),
    chapterCourseId: 'course',
    hotDocCacheTtlMs: 0,
    storeProducts: { APP_STORE: 'apple_pass', PLAY_STORE: 'play_pass' },
    revenueCatEntitlementId: 'pro',
    now: () => clock,
    fetchRevenueCatSubscriber: async uid => {
      if (uid === 'unknown-store') {
        return {
          subscriber: {
            entitlements: { pro: { product_identifier: 'apple_pass', expires_date: futureIso } },
            subscriptions: { apple_pass: { store: 'amazon_appstore', is_sandbox: true, store_transaction_id: 'unk-1', expires_date: futureIso } },
          },
        };
      }
      if (uid === 'unlisted-play') {
        return {
          subscriber: {
            entitlements: { pro: { product_identifier: 'play_pass', expires_date: futureIso } },
            subscriptions: { play_pass: { store: 'play_store', is_sandbox: true, store_transaction_id: 'play-sbx-1', expires_date: futureIso } },
          },
        };
      }
      return {
        subscriber: {
          entitlements: { pro: { product_identifier: 'apple_pass', purchase_date: new Date(clock).toISOString(), expires_date: futureIso } },
          subscriptions: { apple_pass: { store: 'mac_app_store', is_sandbox: true, store_transaction_id: 'mac-sbx-1', purchase_date: new Date(clock).toISOString(), expires_date: futureIso } },
        },
      };
    },
  });

  const unknownRes = await request(app).post('/purchases/sync').set('Authorization', 'Bearer unknown-store').send({}).expect(200);
  assert.equal(unknownRes.body.active, false);

  const playRes = await request(app).post('/purchases/sync').set('Authorization', 'Bearer unlisted-play').send({}).expect(200);
  assert.equal(playRes.body.active, false);

  const reviewRes = await request(app).post('/purchases/sync').set('Authorization', 'Bearer apple-review').send({}).expect(200);
  assert.equal(reviewRes.body.active, true);
  assert.equal(db.records.get('users/apple-review/enrollments/course').expiresAt, new Date(clock + DAY_MS).toISOString());
  assert.equal(db.records.get('users/apple-review/enrollments/course').environment, 'SANDBOX');
  assert.equal(db.records.get('users/apple-review/enrollments/course').pricePaise, null);
});

test('legal/status flags intermediate material versions and never leaks draftTitle in /content/bundle or /legal/status', async () => {
  const clock = Date.parse('2026-12-01T00:00:00.000Z');
  const db = createMockDb([
    ['legal_docs/terms', { type: 'terms', latestVersion: 3, draftTitle: 'SECRET DRAFT TERMS TITLE', publishedAt: '2026-12-01T00:00:00.000Z' }],
    ['legal_docs/terms/versions/1', { type: 'terms', version: 1, title: 'Terms v1', material: false, publishedAt: '2026-11-01T00:00:00.000Z' }],
    ['legal_docs/terms/versions/2', { type: 'terms', version: 2, title: 'Terms v2', material: true, publishedAt: '2026-11-15T00:00:00.000Z' }],
    ['legal_docs/terms/versions/3', { type: 'terms', version: 3, title: 'Published Terms v3', material: false, publishedAt: '2026-12-01T00:00:00.000Z' }],
    ['users/alice/consents/terms', { type: 'terms', version: 1, acceptedAt: '2026-11-02T00:00:00.000Z' }],
    ['users/bob/consents/terms', { type: 'terms', version: 2, acceptedAt: '2026-11-16T00:00:00.000Z' }],
  ]);
  const app = createStudentApi({ db, auth: makeAuth(), hotDocCacheTtlMs: 0, now: () => clock });

  const bundleRes = await request(app).get('/content/bundle').set('Authorization', 'Bearer alice').expect(200);
  assert.equal(bundleRes.body.legal.terms.title, 'Published Terms v3');
  assert.equal(JSON.stringify(bundleRes.body).includes('SECRET DRAFT TERMS TITLE'), false);

  const aliceStatus = await request(app).get('/legal/status').set('Authorization', 'Bearer alice').expect(200);
  const aliceTerms = aliceStatus.body.items.find(i => i.type === 'terms');
  assert.equal(aliceTerms.material, true);
  assert.equal(aliceTerms.needsAcceptance, true);
  assert.equal(aliceTerms.title, 'Published Terms v3');
  assert.equal(JSON.stringify(aliceStatus.body).includes('SECRET DRAFT TERMS TITLE'), false);

  const bobStatus = await request(app).get('/legal/status').set('Authorization', 'Bearer bob').expect(200);
  const bobTerms = bobStatus.body.items.find(i => i.type === 'terms');
  assert.equal(bobTerms.material, false);
  assert.equal(bobTerms.needsAcceptance, false);
});

test('legal/accept and account/consent keep highest version and write immutable consents_history', async () => {
  let clock = Date.parse('2026-12-01T00:00:00.000Z');
  const db = createMockDb([
    ['legal_docs/terms/versions/1', { type: 'terms', version: 1, title: 'Terms v1', material: false }],
    ['legal_docs/terms/versions/2', { type: 'terms', version: 2, title: 'Terms v2', material: true }],
    ['legal_docs/privacy/versions/1', { type: 'privacy', version: 1, title: 'Privacy v1', material: false }],
  ]);
  const app = createStudentApi({ db, auth: makeAuth(), hotDocCacheTtlMs: 0, now: () => clock });

  await request(app).post('/legal/accept').set('Authorization', 'Bearer alice').send({ type: 'terms', version: 2, appVersion: '1.0.0' }).expect(200);
  const v2AcceptedAt = db.records.get('users/alice/consents_history/terms_2').acceptedAt;

  clock += 60000;
  // Posting an older version must NOT lower consents/terms or overwrite history.
  await request(app).post('/legal/accept').set('Authorization', 'Bearer alice').send({ type: 'terms', version: 1, appVersion: '0.9.0' }).expect(200);
  assert.equal(db.records.get('users/alice/consents/terms').version, 2);
  assert.equal(db.records.get('users/alice/consents_history/terms_1').version, 1);
  assert.equal(db.records.get('users/alice/consents_history/terms_2').acceptedAt, v2AcceptedAt);

  // Re-posting version 2 must not overwrite the immutable history entry.
  clock += 60000;
  await request(app).post('/legal/accept').set('Authorization', 'Bearer alice').send({ type: 'terms', version: 2, appVersion: '2.0.0' }).expect(200);
  assert.equal(db.records.get('users/alice/consents_history/terms_2').appVersion, '1.0.0');
  assert.equal(db.records.get('users/alice/consents_history/terms_2').acceptedAt, v2AcceptedAt);

  // /account/consent also never lowers versions and writes immutable history records.
  await request(app).post('/account/consent').set('Authorization', 'Bearer alice').send({ version: 2, termsVersion: 1, privacyVersion: 1, appVersion: '1.1.0' }).expect(200);
  assert.equal(db.records.get('users/alice/consents/account').version, 2);
  assert.equal(db.records.get('users/alice/consents/terms').version, 2);
  assert.equal(db.records.get('users/alice/consents/privacy').version, 1);
  assert.equal(db.records.get('users/alice/consents_history/account_2').version, 2);
  assert.equal(db.records.get('users/alice/consents_history/privacy_1').version, 1);

  await request(app).post('/account/consent').set('Authorization', 'Bearer alice').send({ version: 1, termsVersion: 1, privacyVersion: 1, appVersion: '0.8.0' }).expect(200);
  assert.equal(db.records.get('users/alice/consents/account').version, 2);
  assert.equal(db.records.get('users/alice/consents_history/account_1').version, 1);
});

test('account/pending enforces 24h cooldown and 7-day cap; cleanup ignores expired pending flags', async () => {
  const start = Date.parse('2026-12-01T00:00:00.000Z');
  let clock = start;
  const deleted = [];
  const auth = makeAuth(deleted);
  const db = createMockDb();
  const app = createStudentApi({ db, auth, hotDocCacheTtlMs: 0, now: () => clock });

  const first = await request(app).post('/account/pending').set('Authorization', 'Bearer alice').send({}).expect(200);
  const capIso = new Date(start + 7 * DAY_MS).toISOString();
  assert.equal(first.body.pendingUntil, capIso);

  // Within 24h -> 429
  clock = start + 23 * 3600000;
  await request(app).post('/account/pending').set('Authorization', 'Bearer alice').send({}).expect(429);

  // After 24h -> allowed, but still capped at 7 days from first set.
  clock = start + 25 * 3600000;
  const second = await request(app).post('/account/pending').set('Authorization', 'Bearer alice').send({}).expect(200);
  assert.equal(second.body.pendingUntil, capIso);

  // After 7 days -> 429 (cannot extend forever).
  clock = start + 7 * DAY_MS + 1000;
  await request(app).post('/account/pending').set('Authorization', 'Bearer alice').send({}).expect(429);

  // Cleanup ignores expired pendingUntil and deletes the abandoned account.
  db.records.set('users/expired-pending', {
    uid: 'expired-pending',
    createdAt: new Date(clock - 3 * DAY_MS).toISOString(),
    pendingUntil: new Date(clock - 1000).toISOString(),
  });
  db.records.set('users/over-cap-pending', {
    uid: 'over-cap-pending',
    createdAt: new Date(clock - 8 * DAY_MS).toISOString(),
    pendingFirstSetAt: new Date(clock - 8 * DAY_MS).toISOString(),
    pendingUntil: new Date(clock + 5 * DAY_MS).toISOString(),
  });
  db.records.set('users/valid-pending', {
    uid: 'valid-pending',
    createdAt: new Date(clock - 3 * DAY_MS).toISOString(),
    pendingFirstSetAt: new Date(clock - DAY_MS).toISOString(),
    pendingUntil: new Date(clock + 2 * DAY_MS).toISOString(),
  });

  const result = await cleanupAbandonedAccounts({ db, auth, now: () => clock });
  assert.equal(result.deleted, 2);
  assert.equal(db.records.has('users/expired-pending'), false);
  assert.equal(db.records.has('users/over-cap-pending'), false);
  assert.equal(db.records.has('users/valid-pending'), true);
});
