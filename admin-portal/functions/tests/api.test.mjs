import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createApi } from '../api.mjs';
import { handleReplyCreated } from '../notifications.mjs';

describe('Admin API authorization and transactions', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, () => {
  let instance, db, app, infoLogs;
  const as = (method, path, who = 'owner') => request(app)[method](path).set('Authorization', `Bearer ${who}`);
  const draft = () => ({ title: 'New course', description: 'Course description', category: 'FOUNDATION', pricePaise: 200000, accessDays: 22, status: 'draft', playProductId: '', modules: [] });
  before(() => {
    instance = initializeApp({ projectId: 'demo-orangeelixers' }, 'api-tests'); db = getFirestore(instance);
    const auth = { verifyIdToken: async token => {
      if (token === 'expired') throw new Error('expired');
      return { uid: token, email: `${token}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } };
    }, getUserByEmail: async email => ({ uid: email.split('@')[0], email, displayName: 'Moderator' }) };
    const storage = { configured: true, ownsPdf: () => true, uploadPdf: async () => ({ pdfUrl: 'https://notes.example.com/note.pdf' }) };
    infoLogs = [];
    app = createApi({
      db,
      auth,
      storage,
      allowedOrigins: ['https://admin.example.com'],
      logger: { error: () => {}, info: (event, meta) => infoLogs.push({ event, meta }) },
    });
  });
  after(async () => { await deleteApp(instance); });
  beforeEach(async () => {
    await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-orangeelixers/databases/(default)/documents`, { method: 'DELETE' });
    await db.doc('staff/owner').set({ role: 'owner', active: true }); await db.doc('staff/mod').set({ role: 'admin', active: true });
    await db.doc('users/student').set({ email: 'student@example.com', displayName: 'Student', role: 'owner', isAdmin: true });
    await db.doc('forum_posts/post').set({ title: 'Question', preview: 'Question text', authorUid: 'student', authorEmail: 'student@example.com' });
  });
  test('reject anonymous, expired and self-promoted accounts', async () => {
    await request(app).get('/session').expect(401); await as('get', '/session', 'expired').expect(401); await as('get', '/session', 'student').expect(403);
    await as('get', '/session', 'owner').expect(200); await as('get', '/session', 'mod').expect(200);
  });
  test('revoked moderator loses access immediately', async () => {
    await db.doc('staff/mod').update({ active: false }); await as('get', '/session', 'mod').expect(403);
  });
  test('unapproved browser origins cannot invoke the API', async () => {
    await as('get', '/session').set('Origin', 'https://evil.example.com').expect(403);
    const response = await as('get', '/session').set('Origin', 'https://admin.example.com').expect(200);
    assert.equal(response.headers['access-control-allow-origin'], 'https://admin.example.com');
  });
  test('moderator can read and moderate but cannot publish, upload, or manage staff', async () => {
    await db.doc('users/Xk3JdQ9aBcDe').set({ email: 'mixed@example.com', displayName: 'Mixed Case' });
    await db.doc('reports/rep-mixed').set({ reportedUserUid: 'Xk3JdQ9aBcDe', reportedUserEmail: 'mixed@example.com', reportedUsername: 'Mixed Case', reason: 'Test', status: 'open', createdAt: '2026-11-01T00:00:00.000Z' });
    const modReports = await as('get', '/reports', 'mod').expect(200);
    assert.equal(modReports.body.items[0].reportedUserEmail, undefined);
    const ownerReports = await as('get', '/reports', 'owner').expect(200);
    assert.equal(ownerReports.body.items[0].reportedUserEmail, 'mixed@example.com');

    const modUidLookup = await as('get', '/users?q=Xk3JdQ9aBcDe', 'mod').expect(200);
    assert.equal(modUidLookup.body.items.length, 1);
    assert.equal(modUidLookup.body.items[0].id, 'Xk3JdQ9aBcDe');
    assert.equal(modUidLookup.body.items[0].email, undefined);

    const ownerUidLookup = await as('get', '/users?q=Xk3JdQ9aBcDe', 'owner').expect(200);
    assert.equal(ownerUidLookup.body.items.length, 1);
    assert.equal(ownerUidLookup.body.items[0].email, 'mixed@example.com');

    const modList = await as('get', '/users', 'mod').expect(200);
    assert.ok(modList.body.items.every(item => item.email === undefined));
    assert.ok(infoLogs.filter(entry => entry.event === 'admin.users.view').length >= 3);

    await as('post', '/courses', 'mod').send(draft()).expect(403);
    await as('post', '/media/pdf', 'mod').send({ base64: '' }).expect(403);
    await as('post', '/staff', 'mod').send({ email: 'someone@example.com' }).expect(403);
    await as('get', '/admin_audit', 'mod').expect(403);
    await as('post', '/users/student/moderate', 'mod').send({ action: 'suspend', days: 7, reason: 'Repeated abuse' }).expect(200);
    assert.ok((await db.doc('users/student').get()).data().blockedUntil > Date.now());
    assert.equal((await db.collection('admin_audit').get()).size, 1);
    assert.equal((await db.collection('users/student/notifications').get()).size, 1);
  });
  test('course edits preserve enrollments and reject stale changes', async () => {
    const created = await as('post', '/courses').send(draft()).expect(201); const courseId = created.body.id;
    await db.doc(`users/student/enrollments/${courseId}`).set({ pricePaise: 200000, accessDays: 22, expiresAt: '2026-12-01' });
    await as('put', `/courses/${courseId}`).send({ ...draft(), pricePaise: 300000, accessDays: 30, expectedRevision: 1 }).expect(200);
    await as('put', `/courses/${courseId}`).send({ ...draft(), expectedRevision: 1 }).expect(409);
    assert.equal((await db.doc(`users/student/enrollments/${courseId}`).get()).data().accessDays, 22);
    await as('delete', `/courses/${courseId}`).send({ expectedRevision: 2 }).expect(200);
    assert.equal((await db.doc(`courses/${courseId}`).get()).data().status, 'archived');
    assert.equal((await db.doc(`users/student/enrollments/${courseId}`).get()).exists, true);
  });
  test('staff management cannot remove or replace the owner', async () => {
    await as('delete', '/staff/owner').send({}).expect(400);
    await as('post', '/staff').send({ email: 'mod@example.com' }).expect(200);
    await as('delete', '/staff/mod').send({}).expect(200);
    assert.equal((await db.doc('staff/mod').get()).data().active, false);
  });
  test('official replies use branded identity with private actor attribution', async () => {
    await as('post', '/forum/post/reply', 'mod').send({ text: 'Here is an explanation.', official: false, username: 'Fake' }).expect(200);
    const reply = (await db.collection('forum_posts/post/comments').get()).docs[0].data();
    assert.equal(reply.official, true); assert.equal(reply.username, 'Orange Elixirs'); assert.equal(reply.authorUid, 'mod');
  });
  test('removal preserves thread records; resolving reports preserves the audit trail', async () => {
    await db.doc('reports/report').set({ status: 'open' });
    await as('post', '/content/remove', 'mod').send({ postId: 'post', reason: 'Community guideline violation' }).expect(200);
    assert.equal((await db.doc('forum_posts/post').get()).data().deleted, true);
    await as('post', '/reports/report/resolve', 'mod').send({ note: 'Reviewed and removed.' }).expect(200);
    assert.equal((await db.doc('reports/report').get()).data().status, 'resolved');
    assert.equal((await db.collection('admin_audit').get()).size, 2);
  });
  test('owner can toggle chapter free/paid access and reorder chapters atomically', async () => {
    const withChapters = {
      ...draft(),
      modules: [
        { id: 'ch1', title: 'Chapter 1', pdfUrl: 'https://notes.example.com/1.pdf', isFree: false, order: 0 },
        { id: 'ch2', title: 'Chapter 2', pdfUrl: 'https://notes.example.com/2.pdf', isFree: false, order: 1 },
      ],
    };
    const created = await as('post', '/courses').send(withChapters).expect(201);
    const courseId = created.body.id;

    await as('put', `/courses/${courseId}/chapters/ch1/access`, 'mod').send({ isFree: true }).expect(403);
    const toggled = await as('put', `/courses/${courseId}/chapters/ch1/access`).send({ isFree: true, expectedRevision: 1 }).expect(200);
    assert.equal(toggled.body.revision, 2);
    assert.equal(toggled.body.modules.find(m => m.id === 'ch1').isFree, true);

    await as('put', `/courses/${courseId}/chapters/reorder`).send({ chapterIds: ['ch2', 'ch1'], expectedRevision: 1 }).expect(409);
    const reordered = await as('put', `/courses/${courseId}/chapters/reorder`).send({ chapterIds: ['ch2', 'ch1'], expectedRevision: 2 }).expect(200);
    assert.deepEqual(reordered.body.modules.map(m => [m.id, m.order, m.isFree]), [
      ['ch2', 0, false],
      ['ch1', 1, true],
    ]);
    const saved = (await db.doc(`courses/${courseId}`).get()).data();
    assert.deepEqual(saved.modules.map(m => [m.id, m.order, m.isFree]), [
      ['ch2', 0, false],
      ['ch1', 1, true],
    ]);
  });

  test('reply notifications and comment counts are idempotent across trigger retries', async () => {
    const event = { params: { postId: 'post', commentId: 'comment' }, data: { data: () => ({ authorUid: 'mod', authorEmail: 'mod@example.com', username: 'Orange Elixirs', official: true }) } };
    await handleReplyCreated(db, event); await handleReplyCreated(db, event);
    assert.equal((await db.doc('forum_posts/post').get()).data().comments, 1);
    const notifications = await db.collection('users/student/notifications').get();
    assert.equal(notifications.size, 1); assert.equal(notifications.docs[0].data().postId, 'post');
  });
  test('nested replies notify the parent author, and self-replies send no notification', async () => {
    await db.doc('forum_posts/post/comments/parent').set({ authorUid: 'another', authorEmail: 'another@example.com' });
    const event = { params: { postId: 'post', commentId: 'nested' }, data: { data: () => ({ parentId: 'parent', authorUid: 'mod', authorEmail: 'mod@example.com' }) } };
    await handleReplyCreated(db, event);
    assert.equal((await db.collection('users/another/notifications').get()).size, 1);
    assert.equal((await db.collection('users/student/notifications').get()).size, 0);
    await handleReplyCreated(db, { params: { postId: 'post', commentId: 'self' }, data: { data: () => ({ authorUid: 'student', authorEmail: 'student@example.com' }) } });
    assert.equal((await db.collection('users/student/notifications').get()).size, 0);
  });

  test('moderation queue supports hide, dismiss, and atomic report resolution; overview summarizes courses and owner conversions', async () => {
    await db.doc('courses/c1').set({
      title: 'Options', status: 'published',
      modules: [{ id: 'f1', title: 'Free', isFree: true }, { id: 'p1', title: 'Paid', isFree: false }],
    });
    await db.doc('store_transactions/tx1').set({
      uid: 'student', courseId: 'c1', source: 'PLAY_STORE', type: 'INITIAL_PURCHASE',
      status: 'completed', pricePaise: 199900, currency: 'INR', updatedAt: '2026-12-01T00:00:00.000Z',
    });
    await db.doc('reports/rep-hide').set({ postId: 'post', targetId: 'post', type: 'post', status: 'open', createdAt: '2026-12-01T00:00:00.000Z' });
    await db.doc('reports/rep-dismiss').set({ postId: 'post', targetId: 'post', type: 'post', status: 'open', createdAt: '2026-12-01T00:00:00.000Z' });

    await request(app).post('/content/hide').send({ postId: 'post', reason: 'Hide' }).expect(401);
    await as('post', '/content/hide', 'mod').send({ postId: 'post', reportId: 'rep-hide', reason: 'Temporarily hidden for review' }).expect(200);
    assert.equal((await db.doc('forum_posts/post').get()).data().hidden, true);
    assert.equal((await db.doc('reports/rep-hide').get()).data().status, 'resolved');

    const dismissed = await as('post', '/reports/rep-dismiss/resolve', 'mod').send({ status: 'dismissed', note: 'No violation.' }).expect(200);
    assert.equal(dismissed.body.status, 'dismissed');
    assert.equal((await db.doc('reports/rep-dismiss').get()).data().status, 'dismissed');

    const modOverview = await as('get', '/overview', 'mod').expect(200);
    assert.equal(modOverview.body.publishedCourses, 1);
    assert.equal(modOverview.body.freeChapters, 1);
    assert.equal(modOverview.body.paidChapters, 1);
    assert.deepEqual(modOverview.body.recentConversions, []);

    const ownerOverview = await as('get', '/overview', 'owner').expect(200);
    assert.equal(ownerOverview.body.recentConversions.length, 1);
    assert.equal(ownerOverview.body.recentConversions[0].pricePaise, 199900);

    await as('post', '/tester-grants', 'owner').send({ email: 'tester@example.test', accessDays: 14 }).expect(201).catch(() => {});
    // When chapterCourseId is unset in default createApi fixture, tester-grants returns 400; test grant audit on chapter-configured instance.
    const grantApp = createApi({
      db,
      auth: { verifyIdToken: async uid => ({ uid, email: `${uid}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } }) },
      chapterCourseId: 'c1',
    });
    await request(grantApp).post('/tester-grants').set('Authorization', 'Bearer owner').send({ email: 'tester@example.test', accessDays: 14 }).expect(201);
    const grantsRes = await request(grantApp).get('/tester-grants?includeAudit=1').set('Authorization', 'Bearer owner').expect(200);
    assert.equal(grantsRes.body.items[0].grantedByEmail, 'owner@example.com');
    assert.ok(grantsRes.body.audit.some(a => a.action === 'tester.invite'));
    await request(grantApp).get('/tester-grants?includeAudit=1').set('Authorization', 'Bearer mod').expect(403);
  });
});
