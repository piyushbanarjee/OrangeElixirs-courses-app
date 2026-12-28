import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApi } from '../api.mjs';
import { createStudentApi } from '../student-api.mjs';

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
  const makeQuery = (prefix, isGroup = false, filters = [], max = null) => ({
    where: (field, op, value) => makeQuery(prefix, isGroup, [...filters, { field, op, value }], max),
    orderBy: () => makeQuery(prefix, isGroup, filters, max),
    limit: n => makeQuery(prefix, isGroup, filters, n),
    doc: () => docApi(`${prefix}/${randomUUID()}`),
    count: () => ({
      get: async () => {
        const res = await exec();
        return { data: () => ({ count: res.docs.length }) };
      },
    }),
    get: async () => exec(),
  });
  const execFor = (prefix, isGroup, filters, max) => {
    let docs = [];
    for (const [path, data] of records.entries()) {
      if (isGroup) {
        const parts = path.split('/');
        if (parts.length < 2 || parts[parts.length - 2] !== prefix) continue;
      } else {
        if (!path.startsWith(prefix + '/')) continue;
        const rest = path.slice(prefix.length + 1);
        if (rest.includes('/')) continue;
      }
      const ok = filters.every(f => {
        const val = data[f.field];
        if (f.op === '==') return val === f.value;
        if (f.op === '>') return val > f.value;
        if (f.op === '>=') return val >= f.value;
        if (f.op === '<=') return val <= f.value;
        return false;
      });
      if (ok) docs.push(makeSnap(path));
    }
    if (max !== null) docs = docs.slice(0, max);
    return { docs, empty: docs.length === 0, size: docs.length };
  };
  const makeQueryWithExec = (prefix, isGroup = false, filters = [], max = null) => {
    const query = {
      where: (field, op, value) => makeQueryWithExec(prefix, isGroup, [...filters, { field, op, value }], max),
      orderBy: () => makeQueryWithExec(prefix, isGroup, filters, max),
      limit: n => makeQueryWithExec(prefix, isGroup, filters, n),
      doc: () => docApi(`${prefix}/${randomUUID()}`),
      count: () => ({
        get: async () => ({ data: () => ({ count: execFor(prefix, isGroup, filters, max).docs.length }) }),
      }),
      get: async () => execFor(prefix, isGroup, filters, max),
    };
    return query;
  };
  const exec = () => ({ docs: [] });
  const docApi = path => ({
    path,
    id: path.split('/').at(-1),
    get: async () => makeSnap(path),
    set: async (data, opts) => {
      records.set(path, opts?.merge ? { ...(records.get(path) || {}), ...structuredClone(data) } : structuredClone(data));
    },
    update: async data => {
      records.set(path, { ...records.get(path), ...structuredClone(data) });
    },
  });
  return {
    records,
    doc: path => docApi(path),
    collection: prefix => makeQueryWithExec(prefix, false),
    collectionGroup: name => makeQueryWithExec(name, true),
    runTransaction: async work => work({
      get: async ref => makeSnap(typeof ref === 'string' ? ref : ref.path),
      create: (ref, data) => {
        const p = typeof ref === 'string' ? ref : ref.path;
        assert.ok(!records.has(p));
        records.set(p, structuredClone(data));
      },
      set: (ref, data, opts) => {
        const p = typeof ref === 'string' ? ref : ref.path;
        records.set(p, opts?.merge ? { ...(records.get(p) || {}), ...structuredClone(data) } : structuredClone(data));
      },
      update: (ref, data) => {
        const p = typeof ref === 'string' ? ref : ref.path;
        records.set(p, { ...records.get(p), ...structuredClone(data) });
      },
    }),
  };
}

test('revenue excludes SANDBOX, enforces owner-only audited grant/revoke, and /account/profile is removed', async () => {
  const now = Date.now();
  const db = createMockDb([
    ['staff/owner', { role: 'owner', active: true, email: 'owner@example.com' }],
    ['staff/viewer', { role: 'viewer', active: true, email: 'viewer@example.com' }],
    ['users/alice', { uid: 'alice', email: 'alice@example.com' }],
    ['users/alice/enrollments/course', {
      status: 'active', environment: 'PRODUCTION', autoRenewing: true, billingIssue: false,
      pricePaise: 99900, expiresAt: new Date(now + 20 * DAY_MS).toISOString(),
    }],
    ['users/bob/enrollments/course', {
      status: 'active', environment: 'PRODUCTION', autoRenewing: true, billingIssue: true,
      pricePaise: 99900, expiresAt: new Date(now + 3 * DAY_MS).toISOString(),
    }],
    ['users/lapsed/enrollments/course', {
      status: 'expired', environment: 'PRODUCTION', autoRenewing: false,
      pricePaise: 99900, expiresAt: new Date(now - 2 * DAY_MS).toISOString(),
    }],
    ['users/sandbox/enrollments/course', {
      status: 'active', environment: 'SANDBOX', autoRenewing: true, billingIssue: true,
      pricePaise: 99900, expiresAt: new Date(now + 2 * DAY_MS).toISOString(),
    }],
    ['store_transactions/tx-prod-refund', { environment: 'PRODUCTION', status: 'refunded' }],
    ['store_transactions/tx-sbx-refund', { environment: 'SANDBOX', status: 'refunded' }],
  ]);
  const auth = {
    verifyIdToken: async uid => ({ uid, email: `${uid}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } }),
  };
  const adminApp = createApi({ db, auth, chapterCourseId: 'course' });
  const studentApp = createStudentApi({ db, auth, chapterCourseId: 'course' });

  // Viewer can read /revenue counts; SANDBOX is excluded from every count and MRR.
  const rev = await request(adminApp).get('/revenue').set('Authorization', 'Bearer viewer').expect(200);
  assert.deepEqual(rev.body.counts, {
    active: 2,
    expiringSoon: 1,
    lapsed: 1,
    billingIssues: 1,
    refunds: 1,
  });
  assert.equal(rev.body.estimatedMrrPaise, 199800);
  assert.match(rev.body.revenueCatUrl, /revenuecat\.com/);

  // Viewer cannot grant or revoke access.
  await request(adminApp).post('/users/alice/access/grant').set('Authorization', 'Bearer viewer')
    .send({ days: 30, reason: 'Viewer attempt' }).expect(403);
  await request(adminApp).post('/users/alice/access/revoke').set('Authorization', 'Bearer viewer')
    .send({ reason: 'Viewer attempt' }).expect(403);

  // Owner grant requires reason and writes audit entry.
  await request(adminApp).post('/users/alice/access/grant').set('Authorization', 'Bearer owner')
    .send({ days: 15, reason: '' }).expect(400);
  await request(adminApp).post('/users/alice/access/grant').set('Authorization', 'Bearer owner')
    .send({ days: 15, reason: 'Courtesy extension' }).expect(201);
  assert.ok([...db.records.entries()].some(([k, v]) => k.startsWith('admin_audit/') && v.action === 'access.grant'));

  // Owner revoke requires reason and writes audit entry.
  await request(adminApp).post('/users/alice/access/revoke').set('Authorization', 'Bearer owner')
    .send({ reason: '' }).expect(400);
  await request(adminApp).post('/users/alice/access/revoke').set('Authorization', 'Bearer owner')
    .send({ reason: 'Chargeback' }).expect(200);
  assert.equal(db.records.get('users/alice/enrollments/course').status, 'revoked');
  assert.ok([...db.records.entries()].some(([k, v]) => k.startsWith('admin_audit/') && v.action === 'access.revoke'));

  // Removed /account/profile endpoint returns 404.
  await request(studentApp).get('/account/profile').set('Authorization', 'Bearer alice').expect(404);
  await request(studentApp).post('/account/profile').set('Authorization', 'Bearer alice').send({ displayName: 'Test' }).expect(404);
});
