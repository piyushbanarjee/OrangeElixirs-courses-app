import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApi } from '../api.mjs';
import { createStudentApi } from '../student-api.mjs';
import { createPublicSupportApi } from '../support-public.mjs';
import {
  generateAccessCode,
  hashAccessCode,
  purgeExpiredResolvedTickets,
  validateTicketInput,
  verifyAccessCode,
} from '../support.mjs';

const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;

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
  const makeQuery = (prefix, filters = [], orders = [], max = null) => ({
    where: (field, op, value) => makeQuery(prefix, [...filters, { field, op, value }], orders, max),
    orderBy: (field, dir = 'asc') => makeQuery(prefix, filters, [...orders, { field, dir }], max),
    limit: n => makeQuery(prefix, filters, orders, n),
    doc: () => docApi(`${prefix}/${randomUUID()}`),
    async get() {
      let docs = [];
      for (const [path, data] of records.entries()) {
        if (!path.startsWith(prefix + '/')) continue;
        const rest = path.slice(prefix.length + 1);
        if (rest.includes('/')) continue;
        const ok = filters.every(f => {
          const val = data[f.field];
          if (f.op === '==') return val === f.value;
          if (f.op === '<=') return val <= f.value;
          if (f.op === '>=') return val >= f.value;
          return false;
        });
        if (ok) docs.push(makeSnap(path));
      }
      if (orders.length) {
        docs.sort((a, b) => {
          for (const { field, dir } of orders) {
            const av = field === '__name__' ? a.id : (a.data()[field] ?? '');
            const bv = field === '__name__' ? b.id : (b.data()[field] ?? '');
            const cmp = av < bv ? -1 : (av > bv ? 1 : 0);
            if (cmp !== 0) return dir === 'desc' ? -cmp : cmp;
          }
          return 0;
        });
      }
      if (max !== null) docs = docs.slice(0, max);
      return { docs, empty: docs.length === 0, size: docs.length };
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

test('support validation rejects HTML, oversized fields, attachments, and hashes access codes', () => {
  const code = generateAccessCode();
  const hash = hashAccessCode(code);
  assert.notEqual(hash, code);
  assert.equal(verifyAccessCode(code, hash), true);
  assert.equal(verifyAccessCode(code.toLowerCase(), hash), true);
  assert.equal(verifyAccessCode('WRONG', hash), false);

  assert.throws(() => validateTicketInput({ category: 'access', subject: '<b>Hi</b>', body: 'ok' }), /plain text/i);
  assert.throws(() => validateTicketInput({ category: 'access', subject: 'Help', body: 'x'.repeat(4001) }), /characters/i);
  assert.throws(() => validateTicketInput({ category: 'access', subject: 'Help', body: 'ok', attachments: ['a.png'] }), /attachments/i);
  assert.throws(() => validateTicketInput({ category: 'access', subject: 'Help', body: 'ok', contact: '' }, { requireContact: true }), /email/i);
});

test('signed-in support enforces 5/day limit, hides internal notes, and tracks unread staff replies', async () => {
  let clock = Date.now() - 5000;
  const db = createMockDb([
    ['staff/owner', { role: 'owner', active: true, email: 'owner@example.com' }],
    ['staff/mod', { role: 'viewer', active: true, email: 'viewer@example.com' }],
  ]);
  const auth = {
    verifyIdToken: async uid => ({ uid, email: `${uid}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } }),
  };
  const studentApp = createStudentApi({ db, auth, hotDocCacheTtlMs: 0, now: () => clock });
  const adminApp = createApi({ db, auth, chapterCourseId: 'course' });

  let firstId = '';
  for (let i = 0; i < 5; i += 1) {
    const res = await request(studentApp).post('/support/tickets')
      .set('Authorization', 'Bearer alice')
      .send({ category: i === 0 ? 'grievance' : 'access', subject: `Issue ${i}`, body: `Body ${i}` })
      .expect(201);
    if (i === 0) firstId = res.body.ticket.id;
  }
  await request(studentApp).post('/support/tickets')
    .set('Authorization', 'Bearer alice')
    .send({ category: 'access', subject: 'Too many', body: 'Limit check' })
    .expect(429);

  // Another user cannot read Alice's ticket.
  await request(studentApp).get(`/support/tickets/${firstId}`)
    .set('Authorization', 'Bearer bob')
    .expect(404);

  // Staff adds an internal note and sends a reply.
  await request(adminApp).post(`/support/tickets/${firstId}/notes`)
    .set('Authorization', 'Bearer mod')
    .send({ body: 'SECRET STAFF NOTE' })
    .expect(201);

  clock += 1000;
  await request(adminApp).post(`/support/tickets/${firstId}/reply`)
    .set('Authorization', 'Bearer mod')
    .send({ body: 'We have fixed your access.', status: 'awaiting_user' })
    .expect(201);

  // Audit entries created for reply and internal note.
  const audits = [...db.records.entries()].filter(([k]) => k.startsWith('admin_audit/')).map(([, v]) => v.action);
  assert.ok(audits.includes('support.note'));
  assert.ok(audits.includes('support.reply'));

  clock = Date.now() + 2000;
  const unreadBefore = await request(studentApp).get('/support/unread-count')
    .set('Authorization', 'Bearer alice')
    .expect(200);
  assert.equal(unreadBefore.body.unreadCount, 1);

  // Reading thread clears unread and NEVER leaks internal notes.
  const thread = await request(studentApp).get(`/support/tickets/${firstId}`)
    .set('Authorization', 'Bearer alice')
    .expect(200);
  assert.equal(JSON.stringify(thread.body).includes('SECRET STAFF NOTE'), false);
  assert.equal(thread.body.messages.length, 2);

  const unreadAfter = await request(studentApp).get('/support/unread-count')
    .set('Authorization', 'Bearer alice')
    .expect(200);
  assert.equal(unreadAfter.body.unreadCount, 0);

  // Admin thread DOES include internal notes.
  const adminDetail = await request(adminApp).get(`/support/tickets/${firstId}`)
    .set('Authorization', 'Bearer mod')
    .expect(200);
  assert.equal(adminDetail.body.notes.length, 1);
  assert.equal(adminDetail.body.notes[0].body, 'SECRET STAFF NOTE');

  // Alice replying reopens status to open.
  const userReply = await request(studentApp).post(`/support/tickets/${firstId}/reply`)
    .set('Authorization', 'Bearer alice')
    .send({ body: 'Thank you, confirmed!' })
    .expect(201);
  assert.equal(userReply.body.ticket.status, 'open');

  // Retention setting is owner-only.
  await request(adminApp).put('/support/settings')
    .set('Authorization', 'Bearer mod')
    .send({ retentionDays: 30 })
    .expect(403);
  await request(adminApp).put('/support/settings')
    .set('Authorization', 'Bearer owner')
    .send({ retentionDays: 30 })
    .expect(200);
});

test('guest support requires App Check, hashes access codes, rate-limits, supports lookup/reply, and retention deletes resolved tickets', async () => {
  let clock = Date.parse('2026-12-10T00:00:00.000Z');
  const db = createMockDb([
    ['support_settings/config', { retentionDays: 30 }],
  ]);
  const appCheck = {
    verifyToken: async token => {
      if (token !== 'valid-token') throw new Error('Bad token');
    },
  };
  const guestApp = createPublicSupportApi({ db, appCheck, enforceAppCheck: true, now: () => clock });

  // Missing/invalid App Check fails.
  await request(guestApp).post('/tickets')
    .send({ category: 'billing', subject: 'Charge', body: 'Need help', contact: 'guest@example.com' })
    .expect(401);

  // Create succeeds and returns plaintext accessCode once while storing only hash.
  const created = await request(guestApp).post('/tickets')
    .set('X-Firebase-AppCheck', 'valid-token')
    .set('X-Forwarded-For', '203.0.113.10')
    .send({ category: 'billing', subject: 'Double charge', body: 'Please check', contact: 'guest@example.com' })
    .expect(201);
  const { ticketNumber, accessCode } = created.body;
  assert.match(ticketNumber, /^SUP-[A-F0-9]{6}$/);
  assert.ok(accessCode.length >= 8);
  const storedTicket = db.records.get(`support_tickets/${created.body.ticket.id}`);
  assert.equal(storedTicket.accessCode, undefined);
  assert.equal(storedTicket.accessCodeHash, hashAccessCode(accessCode));
  assert.equal(created.body.ticket.accessCodeHash, undefined);

  // Wrong access code fails closed.
  await request(guestApp).post('/tickets/lookup')
    .set('X-Firebase-AppCheck', 'valid-token')
    .set('X-Forwarded-For', '203.0.113.10')
    .send({ ticketNumber, accessCode: 'WRONG1234567' })
    .expect(403);

  // Valid lookup and reply succeed.
  const lookup = await request(guestApp).post('/tickets/lookup')
    .set('X-Firebase-AppCheck', 'valid-token')
    .set('X-Forwarded-For', '203.0.113.10')
    .send({ ticketNumber, accessCode })
    .expect(200);
  assert.equal(lookup.body.messages.length, 1);

  const replied = await request(guestApp).post('/tickets/reply')
    .set('X-Firebase-AppCheck', 'valid-token')
    .set('X-Forwarded-For', '203.0.113.10')
    .send({ ticketNumber, accessCode, body: 'Additional receipt detail' })
    .expect(201);
  assert.equal(replied.body.message.body, 'Additional receipt detail');

  // Contact daily limit (3/day) rejects the 4th ticket for the same email.
  for (let i = 0; i < 2; i += 1) {
    await request(guestApp).post('/tickets')
      .set('X-Firebase-AppCheck', 'valid-token')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ category: 'billing', subject: `S${i}`, body: 'B', contact: 'guest@example.com' })
      .expect(201);
  }
  await request(guestApp).post('/tickets')
    .set('X-Firebase-AppCheck', 'valid-token')
    .set('X-Forwarded-For', '203.0.113.10')
    .send({ category: 'billing', subject: 'S3', body: 'B', contact: 'guest@example.com' })
    .expect(429);

  // Retention cleanup deletes resolved tickets older than 30 days and keeps open/recent tickets.
  db.records.set('support_tickets/old-resolved', {
    ticketNumber: 'SUP-000001',
    status: 'resolved',
    resolvedAt: new Date(clock - 31 * DAY_MS).toISOString(),
  });
  db.records.set('support_tickets/old-resolved/messages/m1', { sender: 'user', body: 'Old' });
  db.records.set('support_tickets/recent-resolved', {
    ticketNumber: 'SUP-000002',
    status: 'resolved',
    resolvedAt: new Date(clock - 5 * DAY_MS).toISOString(),
  });

  const cleanup = await purgeExpiredResolvedTickets({ db, now: () => clock });
  assert.equal(cleanup.deleted, 1);
  assert.equal(db.records.has('support_tickets/old-resolved'), false);
  assert.equal(db.records.has('support_tickets/old-resolved/messages/m1'), false);
  assert.equal(db.records.has('support_tickets/recent-resolved'), true);
});
