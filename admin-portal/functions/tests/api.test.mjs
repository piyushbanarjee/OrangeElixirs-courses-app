import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createApi } from '../api.mjs';

describe('Admin API authorization and transactions', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, () => {
  let instance, db, app, infoLogs, publishedBundles;
  const as = (method, path, who = 'owner') => request(app)[method](path).set('Authorization', `Bearer ${who}`);
  const draft = () => ({ title: 'New course', description: 'Course description', category: 'FOUNDATION', pricePaise: 200000, accessDays: 22, status: 'draft', playProductId: '', modules: [] });
  before(() => {
    instance = initializeApp({ projectId: 'demo-orangeelixers' }, 'api-tests'); db = getFirestore(instance);
    const auth = { verifyIdToken: async token => {
      if (token === 'expired') throw new Error('expired');
      return { uid: token, email: `${token}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } };
    }, getUserByEmail: async email => ({ uid: email.split('@')[0], email, displayName: 'Admin' }) };
    publishedBundles = [];
    const storage = {
      configured: true,
      ownsPdf: () => true,
      uploadPdf: async () => ({ pdfUrl: 'https://notes.example.com/note.pdf' }),
      uploadPublicBundle: async payload => {
        publishedBundles.push(payload);
        return { bundleUrl: 'https://storage.googleapis.com/demo/public/content-bundle.json', cacheControl: 'public, max-age=300' };
      },
    };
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
    await db.doc('staff/owner').set({ role: 'owner', active: true }); await db.doc('staff/mod').set({ role: 'viewer', active: true });
    await db.doc('users/student').set({ email: 'student@example.com', displayName: 'Student', role: 'owner', isAdmin: true });
  });
  test('reject anonymous, expired and self-promoted accounts', async () => {
    await request(app).get('/session').expect(401); await as('get', '/session', 'expired').expect(401); await as('get', '/session', 'student').expect(403);
    await as('get', '/session', 'owner').expect(200); await as('get', '/session', 'mod').expect(200);
  });
  test('revoked admin loses access immediately', async () => {
    await db.doc('staff/mod').update({ active: false }); await as('get', '/session', 'mod').expect(403);
  });
  test('unapproved browser origins cannot invoke the API', async () => {
    await as('get', '/session').set('Origin', 'https://evil.example.com').expect(403);
    const response = await as('get', '/session').set('Origin', 'https://admin.example.com').expect(200);
    assert.equal(response.headers['access-control-allow-origin'], 'https://admin.example.com');
  });
  test('non-owner admin gets redacted student emails, supports mixed-case UID lookup, and cannot publish or manage staff', async () => {
    await db.doc('users/Xk3JdQ9aBcDe').set({ email: 'mixed@example.com', displayName: 'Mixed Case' });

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
    await as('get', '/reports', 'owner').expect(404);
    await as('get', '/forum', 'owner').expect(404);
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

  test('overview summarizes courses, excludes SANDBOX conversions from owner revenue list, and audits tester grants', async () => {
    await db.doc('courses/c1').set({
      title: 'Options', status: 'published',
      modules: [{ id: 'f1', title: 'Free', isFree: true }, { id: 'p1', title: 'Paid', isFree: false }],
    });
    await db.doc('store_transactions/tx1').set({
      uid: 'student', courseId: 'c1', source: 'PLAY_STORE', type: 'INITIAL_PURCHASE',
      environment: 'PRODUCTION', status: 'completed', pricePaise: 199900, currency: 'INR', updatedAt: '2026-12-01T00:00:00.000Z',
    });
    await db.doc('store_transactions/tx2').set({
      uid: 'student', courseId: 'c1', source: 'APP_STORE', type: 'NON_RENEWING_PURCHASE',
      environment: 'SANDBOX', status: 'completed', pricePaise: null, currency: 'INR', updatedAt: '2026-12-02T00:00:00.000Z',
    });

    const modOverview = await as('get', '/overview', 'mod').expect(200);
    assert.equal(modOverview.body.publishedCourses, 1);
    assert.equal(modOverview.body.freeChapters, 1);
    assert.equal(modOverview.body.paidChapters, 1);
    assert.deepEqual(modOverview.body.recentConversions, []);

    const ownerOverview = await as('get', '/overview', 'owner').expect(200);
    assert.equal(ownerOverview.body.recentConversions.length, 1);
    assert.equal(ownerOverview.body.recentConversions[0].pricePaise, 199900);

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

  test('owner-only content, announcements, and immutable legal versions reject non-owners/HTML and auto-announce publishes', async () => {
    await as('get', '/app-content', 'mod').expect(403);
    await as('put', '/app-content/home', 'mod').send({ title: 'Home', body: 'Hello', mode: 'publish' }).expect(403);
    await as('post', '/announcements', 'mod').send({ title: 'News', body: 'Body', mode: 'publish' }).expect(403);
    await as('post', '/legal-docs/terms/publish', 'mod').send({ title: 'Terms', body: 'Body' }).expect(403);

    await as('put', '/app-content/home').send({ title: '<b>Home</b>', body: 'Plain', mode: 'publish' }).expect(400);
    await as('put', '/app-content/home').send({ title: 'Home', body: 'x'.repeat(10001), mode: 'publish' }).expect(400);
    const savedDraft = await as('put', '/app-content/home').send({ title: 'Draft home', body: 'Draft body', mode: 'draft', expectedRevision: 0 }).expect(200);
    assert.equal(savedDraft.body.item.revision, 1);
    assert.equal(savedDraft.body.item.status, 'draft');
    const published = await as('put', '/app-content/home').send({ title: 'Live home', body: 'Live body', mode: 'publish', expectedRevision: 1 }).expect(200);
    assert.equal(published.body.item.revision, 2);
    assert.equal(published.body.item.status, 'published');
    await as('put', '/app-content/home').send({ title: 'Stale', body: 'Stale', mode: 'draft', expectedRevision: 1 }).expect(409);

    await as('put', '/legal-docs/terms/draft').send({ title: 'Terms draft', body: 'Draft placeholder', expectedRevision: 0 }).expect(200);
    const v1 = await as('post', '/legal-docs/terms/publish').send({
      title: 'Terms',
      body: 'Placeholder v1',
      changeSummary: 'Initial publication',
      material: false,
      effectiveAt: '2026-12-27T00:00:00.000Z',
      expectedRevision: 1,
    }).expect(201);
    assert.equal(v1.body.version.version, 1);
    assert.equal(v1.body.version.changeSummary, 'Initial publication');
    assert.equal(v1.body.version.material, false);
    assert.equal(v1.body.version.effectiveAt, '2026-12-27T00:00:00.000Z');
    const v2 = await as('post', '/legal-docs/terms/publish').send({
      title: 'Terms',
      body: 'Placeholder v2',
      changeSummary: 'Updated section',
      material: true,
      effectiveAt: '2027-01-01T00:00:00.000Z',
      expectedRevision: 2,
    }).expect(201);
    assert.equal(v2.body.version.version, 2);
    assert.equal(v2.body.version.material, true);

    assert.equal((await db.doc('legal_docs/terms/versions/1').get()).data().body, 'Placeholder v1');
    assert.equal((await db.doc('legal_docs/terms/versions/2').get()).data().body, 'Placeholder v2');

    // Bundle regenerated on publish of app_content and legal versions (not on drafts).
    assert.equal(publishedBundles.length, 3);
    const latestBundle = publishedBundles.at(-1);
    assert.equal(latestBundle.content.home.title, 'Live home');
    assert.equal(latestBundle.legal.terms.version, 2);
    assert.equal(latestBundle.legal.terms.material, true);
    assert.equal(latestBundle.legal.terms.changeSummary, 'Updated section');
    assert.equal(latestBundle.announcements.length, 2);

    const announcements = (await db.collection('announcements').get()).docs.map(d => d.data());
    assert.equal(announcements.filter(a => a.legalType === 'terms').length, 2);
    assert.ok(announcements.every(a => a.status === 'published'));

    const auditActions = (await db.collection('admin_audit').get()).docs.map(d => d.data().action);
    assert.ok(auditActions.includes('app_content.publish'));
    assert.ok(auditActions.includes('legal.publish'));
  });

  test('owner-only sandbox_testers add/remove writes audit entries and rejects non-owners', async () => {
    await as('get', '/sandbox-testers', 'mod').expect(403);
    await as('post', '/sandbox-testers', 'mod').send({ uid: 'TesterUid1' }).expect(403);
    await as('delete', '/sandbox-testers/TesterUid1', 'mod').expect(403);

    const added = await as('post', '/sandbox-testers').send({ uid: 'TesterUid1', note: 'Play QA' }).expect(201);
    assert.equal(added.body.item.uid, 'TesterUid1');
    assert.equal((await db.doc('sandbox_testers/TesterUid1').get()).exists, true);

    const list = await as('get', '/sandbox-testers').expect(200);
    assert.equal(list.body.items.length, 1);
    assert.equal(list.body.items[0].id, 'TesterUid1');

    await as('delete', '/sandbox-testers/TesterUid1').expect(200);
    assert.equal((await db.doc('sandbox_testers/TesterUid1').get()).exists, false);
    await as('delete', '/sandbox-testers/TesterUid1').expect(404);

    const auditActions = (await db.collection('admin_audit').get()).docs.map(d => d.data().action);
    assert.ok(auditActions.includes('sandbox_tester.add'));
    assert.ok(auditActions.includes('sandbox_tester.remove'));
  });
});
