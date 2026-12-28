import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { cleanupAbandonedAccounts, processDueAccountDeletions } from '../account-deletion.mjs';
import { testerGrantRef } from '../tester-grants.mjs';
import { createApi } from '../api.mjs';
import { createStudentApi } from '../student-api.mjs';

describe('Student learning service', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, () => {
  let instance, db, app;
  let clock = Date.parse('2026-11-01T00:00:00Z');
  const as = (method, path, uid = 'alice') => request(app)[method](path).set('Authorization', `Bearer ${uid}`);
  const course = (pricePaise = 200000) => ({ title: 'Markets', category: 'FOUNDATION', description: 'Learn investing', pricePaise, accessDays: 22, status: 'published',
    modules: [{ id: 'lesson', title: 'First lesson', videoUrl: 'https://storage.example.com/video.mp4', pdfUrl: 'https://storage.example.com/notes.pdf' }] });
  const enroll = (uid = 'alice', status = 'active', expiry = clock + 86400000) => db.doc(`users/${uid}/enrollments/course`).set({ status, courseId: 'course', expiresAt: new Date(expiry).toISOString(), accessDays: 22, pricePaise: 200000 });
  before(() => {
    instance = initializeApp({ projectId: 'demo-orangeelixers' }, 'student-tests'); db = getFirestore(instance);
    const auth = { verifyIdToken: async token => { if (token === 'expired') throw new Error('Expired'); return { uid: token, email_verified: true, firebase: { sign_in_provider: 'google.com' } }; } };
    app = createStudentApi({ db, auth, hotDocCacheTtlMs: 0, now: () => clock, signMedia: (url, expiry) => ({ url: `${url}?token=signed`, expiresAt: new Date(Math.min(expiry, clock + 900000)).toISOString() }), logger: { error: () => {} } });
  });
  after(async () => { await deleteApp(instance); });
  beforeEach(async () => {
    clock = Date.parse('2026-11-01T00:00:00Z');
    await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-orangeelixers/databases/(default)/documents`, { method: 'DELETE' });
    await db.doc('courses/course').set(course());
  });
  test('catalog and details require Google authentication and never include media URLs', async () => {
    await request(app).get('/catalog').expect(401); await as('get', '/catalog', 'expired').expect(401);
    const response = await as('get', '/catalog').expect(200);
    assert.equal(response.body.items.length, 1); assert.equal(JSON.stringify(response.body).includes('https://'), false);
    const details = await as('get', '/courses/course').expect(200); assert.equal(details.body.course.modules[0].hasPdf, true);
  });
  test('the PDF course accepts Apple identity and requires a verified paid pass', async () => {
    const auth = { verifyIdToken: async uid => ({
      uid, email_verified: true, firebase: { sign_in_provider: 'apple.com' },
    }) };
    const chapterApp = createStudentApi({
      db, auth, chapterCourseId: 'course', now: () => clock,
      signMedia: async (url, expiry) => ({ url: url + '?signed=1', expiresAt: new Date(expiry).toISOString() }),
    });
    const student = (method, path) => request(chapterApp)[method](path).set('Authorization', 'Bearer alice');
    await student('get', '/courses/course').expect(200);
    await student('post', '/courses/course/enroll').send({}).expect(409);
    await student('get', '/courses/course/modules/lesson/media?kind=pdf').expect(403);
    await enroll();
    const pdf = await student('get', '/courses/course/modules/lesson/media?kind=pdf').expect(200);
    assert.match(pdf.body.pdfUrl, /signed=1$/);
    await student('get', '/courses/old-demo').expect(404);
  });
  test('reviewers see only their assigned chapter and lose access when the grant expires', async () => {
    const auth = { verifyIdToken: async uid => ({
      uid, email_verified: true, course_reviewer: uid === 'reviewer',
      firebase: { sign_in_provider: 'password' },
    }) };
    const reviewApp = createStudentApi({
      db, auth, chapterCourseId: 'course', now: () => clock,
      signMedia: async (url, expiry) => ({ url, expiresAt: new Date(expiry).toISOString() }),
    });
    const get = (path, uid = 'reviewer') => request(reviewApp).get(path).set('Authorization', 'Bearer ' + uid);
    const data = course();
    data.modules.push({ id: 'private-chapter', title: 'Private chapter', pdfUrl: 'https://example.com/private.pdf' });
    await db.doc('courses/course').set(data);
    await db.doc('review_access/reviewer').set({ courseId: 'course', chapterId: 'lesson', expiresAtMs: clock + 60000 });
    const result = await get('/courses/course').expect(200);
    assert.deepEqual(result.body.course.modules.map(chapter => chapter.id), ['lesson']);
    await get('/courses/course/modules/lesson/media?kind=pdf').expect(200);
    await get('/courses/course/modules/private-chapter/media?kind=pdf').expect(404);
    await get('/courses/course', 'regular-password-user').expect(403);
    await get('/purchases').expect(200).expect(response => assert.deepEqual(response.body.items, []));
    clock += 60001;
    await get('/courses/course').expect(403);
  });

  test('deletion allows a fresh sign-in to cancel and removes the student only when due', async () => {
    const removed = [];
    const auth = {
      verifyIdToken: async token => ({
        uid: 'alice', email_verified: true, auth_time: clock / 1000 - (token === 'old' ? 600 : 0),
        firebase: { sign_in_provider: 'google.com' },
      }),
      getUser: async () => ({ email: 'alice@example.com', providerData: [{ providerId: 'google.com' }] }),
      deleteUser: async uid => { removed.push(uid); },
    };
    const removalApp = createStudentApi({ db, auth, now: () => clock, logger: console });
    const remove = token => request(removalApp).post('/account/deletion-request')
      .set('Authorization', 'Bearer ' + token).send({ confirm: true });
    // H9: /account/session succeeds with stale auth_time when no deletion is pending (after consent).
    await db.doc('users/alice/consents/account').set({ type: 'account', version: 1, acceptedAt: new Date(clock).toISOString() });
    await request(removalApp).post('/account/session').set('Authorization', 'Bearer old').send({}).expect(200)
      .expect(response => assert.equal(response.body.deletionCancelled, false));

    await db.doc('users/alice').set({ email: 'alice@example.com' });
    await enroll();
    const pausedApp = createStudentApi({ db, auth, deletionWorkerEnabled: false, now: () => clock });
    await request(pausedApp).post('/account/deletion-request').set('Authorization', 'Bearer recent')
      .send({ confirm: true }).expect(503);
    assert.equal((await db.doc('account_deletions/alice').get()).exists, false);
    await remove('old').expect(401);
    assert.equal((await db.doc('users/alice').get()).exists, true);
    const scheduled = await remove('recent').expect(200);
    assert.equal(Date.parse(scheduled.body.deleteAfter) - clock, 30 * 86400000);
    await processDueAccountDeletions({ db, auth, now: () => clock });
    assert.deepEqual(removed, []);
    const signBackIn = () => request(removalApp).post('/account/session').set('Authorization', 'Bearer recent').send({});
    await signBackIn().expect(401);
    clock += 2000;
    await signBackIn().expect(200).expect(response => assert.equal(response.body.deletionCancelled, true));
    assert.equal((await db.doc('users/alice').get()).exists, true);
    await remove('recent').expect(200);
    clock += 30 * 86400000;
    await signBackIn().expect(409);
    await processDueAccountDeletions({ db, auth, now: () => clock });
    assert.deepEqual(removed, ['alice']);
    assert.equal((await db.doc('users/alice').get()).exists, false);
    assert.equal((await db.doc('users/alice/enrollments/course').get()).exists, false);
    await request(removalApp).get('/courses/course').set('Authorization', 'Bearer recent').expect(403);
  });

  test('tester grants match verified email and revocation preserves a paid pass', async () => {
    const auth = { verifyIdToken: async uid => ({
      uid, email: uid + '@example.test', email_verified: uid !== 'unverified',
      firebase: { sign_in_provider: 'google.com' },
    }) };
    const testerApp = createStudentApi({
      db, auth, chapterCourseId: 'course', now: () => clock,
      signMedia: (url, expires) => ({ url, expiresAt: new Date(expires).toISOString() }),
    });
    const pdf = uid => request(testerApp).get('/courses/course/modules/lesson/media?kind=pdf')
      .set('Authorization', 'Bearer ' + uid);
    const grant = testerGrantRef(db, 'alice@example.test');
    const admin = createApi({ db, auth, chapterCourseId: 'course' });
    await db.doc('staff/owner').set({ role: 'owner', active: true });
    await db.doc('staff/mod').set({ role: 'viewer', active: true });
    const invite = uid => request(admin).post('/tester-grants').set('Authorization', 'Bearer ' + uid)
      .send({ email: ' Alice@Example.Test ', accessDays: 30 });
    await invite('mod').expect(403);
    await invite('owner').expect(201);
    await pdf('alice').expect(200);
    await pdf('bob').expect(403);
    await pdf('unverified').expect(403);
    const revoke = uid => request(admin).delete('/tester-grants/' + grant.id).set('Authorization', 'Bearer ' + uid);
    await revoke('mod').expect(403);
    await revoke('owner').expect(200);
    await pdf('alice').expect(403);
    await enroll();
    await pdf('alice').expect(200);
    await db.doc('users/alice/enrollments/course').delete();
    await grant.set({ courseId: 'course', expiresAtMs: clock - 1 });
    await pdf('alice').expect(403);
  });

  test('direct media access is denied without enrollment, after expiry and after revocation', async () => {
    await as('get', '/courses/course/modules/lesson/media').expect(403);
    await enroll('alice', 'active', clock); await as('get', '/courses/course/modules/lesson/media').expect(403);
    await enroll('alice', 'revoked'); await as('get', '/courses/course/modules/lesson/media').expect(403);
    await enroll('bob'); await as('get', '/courses/course/modules/lesson/media').expect(403);
  });
  test('media is available only for the correct user and actual lesson; PDFs are checked separately', async () => {
    await enroll(); const response = await as('get', '/courses/course/modules/lesson/media').expect(200);
    assert.match(response.body.videoUrl, /token=signed/); assert.equal(response.body.pdfUrl, null);
    const pdf = await as('get', '/courses/course/modules/lesson/media?kind=pdf').expect(200); assert.ok(pdf.body.pdfUrl); assert.equal(pdf.body.videoUrl, null);
    await as('get', '/courses/course/modules/missing/media').expect(404);
    clock += 86400001; await as('get', '/courses/course/modules/lesson/media').expect(403);
  });
  test('changing course terms does not extend or shorten an existing enrollment', async () => {
    await enroll(); const original = (await db.doc('users/alice/enrollments/course').get()).data();
    await db.doc('courses/course').update({ pricePaise: 500000, accessDays: 7 });
    const response = await as('get', '/courses/course').expect(200);
    assert.equal(response.body.course.pricePaise, 500000); assert.equal(response.body.course.accessDays, 7);
    assert.equal(response.body.course.access.accessDays, 22); assert.equal(response.body.course.access.expiresAt, original.expiresAt);
  });
  test('paid courses never grant access through the free enrollment endpoint', async () => {
    await as('post', '/courses/course/enroll').send({ pricePaise: 0, status: 'purchased' }).expect(409);
    assert.equal((await db.doc('users/alice/enrollments/course').get()).exists, false);
    assert.equal((await db.collection('users/alice/purchases').get()).empty, true);
  });
  test('concurrent free enrollment requests create only one immutable purchase and expiry', async () => {
    await db.doc('courses/course').update({ pricePaise: 0 });
    await Promise.all([as('post', '/courses/course/enroll').send({}).expect(200), as('post', '/courses/course/enroll').send({}).expect(200)]);
    assert.equal((await db.collection('users/alice/purchases').get()).size, 1);
    const first = (await db.doc('users/alice/enrollments/course').get()).data();
    clock += 3600000; await as('post', '/courses/course/enroll').send({}).expect(200);
    assert.equal((await db.doc('users/alice/enrollments/course').get()).data().expiresAt, first.expiresAt);
    assert.equal(first.pricePaise, 0); assert.equal(first.accessDays, 22);
  });
  test('archiving closes enrollment while retaining access for an existing learner', async () => {
    await enroll(); await db.doc('courses/course').update({ status: 'archived' });
    const catalog = await as('get', '/catalog').expect(200); assert.equal(catalog.body.items.length, 0);
    await as('get', '/courses/course/modules/lesson/media').expect(200);
    await as('get', '/courses/course', 'bob').expect(404);
    const learning = await as('get', '/my-courses').expect(200); assert.equal(learning.body.items.length, 1);
  });
  test('free re-enrollment does not override withdrawn access', async () => {
    await db.doc('courses/course').update({ pricePaise: 0 });
    await enroll('alice', 'revoked'); await as('post', '/courses/course/enroll').send({}).expect(403);
  });
  test('progress merges concurrent completions and rejects missing or unauthorized lessons', async () => {
    await as('post', '/courses/course/progress').send({ moduleId: 'lesson' }).expect(403);
    await enroll(); await db.doc('courses/course').update({ modules: [...course().modules, { id: 'two', title: 'Two' }] });
    await Promise.all([as('post', '/courses/course/progress').send({ moduleId: 'lesson' }).expect(200), as('post', '/courses/course/progress').send({ moduleId: 'two' }).expect(200)]);
    const progress = (await db.doc('users/alice/user_progress/course').get()).data(); assert.deepEqual(progress.completedModuleIds.sort(), ['lesson', 'two']);
    await as('post', '/courses/course/progress').send({ moduleId: 'missing' }).expect(404);
    await enroll('alice', 'refunded'); await as('post', '/courses/course/progress').send({ moduleId: 'lesson' }).expect(403);
  });
  test('purchase history belongs to one account and never exposes receipt tokens', async () => {
    await db.doc('users/alice/purchases/purchase').set({ courseId: 'course', courseTitle: 'Original title', pricePaise: 200000, purchaseToken: 'private-token', accessDays: 22, status: 'completed', purchasedAt: '2026-11-01' });
    const response = await as('get', '/purchases').expect(200); assert.equal(response.body.items.length, 1);
    assert.equal(response.body.items[0].courseTitle, 'Original title'); assert.equal(JSON.stringify(response.body).includes('private-token'), false);
    const other = await as('get', '/purchases', 'bob').expect(200); assert.equal(other.body.items.length, 0);
  });

  test('purchases/sync reconciles RevenueCat subscriptions (expires_date, unsubscribe_detected_at, grace period) and refuses refunded receipts', async () => {
    const futureIso = new Date(clock + 15 * 86400000).toISOString();
    const graceIso = new Date(clock + 20 * 86400000).toISOString();
    const pastPurchaseIso = new Date(clock - 1000).toISOString();
    let unsubscribed = false;
    let inGrace = false;
    const syncApp = createStudentApi({
      db,
      auth: { verifyIdToken: async uid => ({ uid, email_verified: true, firebase: { sign_in_provider: 'google.com' } }) },
      chapterCourseId: 'course',
      storeProducts: { APP_STORE: 'apple_pass', PLAY_STORE: 'play_pass' },
      revenueCatEntitlementId: 'pro',
      now: () => clock,
      fetchRevenueCatSubscriber: async uid => {
        if (uid === 'empty') return { subscriber: { entitlements: {} } };
        if (uid === 'apple-sbx') {
          return {
            subscriber: {
              entitlements: { pro: { product_identifier: 'apple_pass', purchase_date: pastPurchaseIso, expires_date: futureIso } },
              subscriptions: { apple_pass: { store: 'app_store', is_sandbox: true, store_transaction_id: 'sbx-sync-1', expires_date: futureIso } },
            },
          };
        }
        return {
          subscriber: {
            entitlements: { pro: { product_identifier: 'play_pass', purchase_date: pastPurchaseIso, expires_date: futureIso } },
            subscriptions: {
              play_pass: {
                store: 'play_store',
                is_sandbox: false,
                store_transaction_id: 'prod-sync-1',
                purchase_date: pastPurchaseIso,
                expires_date: futureIso,
                unsubscribe_detected_at: unsubscribed ? pastPurchaseIso : null,
                billing_issues_detected_at: inGrace ? pastPurchaseIso : null,
                grace_period_expires_date: inGrace ? graceIso : null,
              },
            },
          },
        };
      },
    });

    const emptyRes = await request(syncApp).post('/purchases/sync').set('Authorization', 'Bearer empty').send({}).expect(200);
    assert.equal(emptyRes.body.active, false);

    const sbxRes = await request(syncApp).post('/purchases/sync').set('Authorization', 'Bearer apple-sbx').send({}).expect(200);
    assert.equal(sbxRes.body.active, true);
    assert.equal((await db.doc('users/apple-sbx/enrollments/course').get()).data().environment, 'SANDBOX');

    const prodRes = await request(syncApp).post('/purchases/sync').set('Authorization', 'Bearer alice').send({}).expect(200);
    assert.equal(prodRes.body.active, true);
    assert.equal(prodRes.body.course.access.state, 'active');
    assert.equal(prodRes.body.course.access.autoRenewing, true);
    assert.equal(prodRes.body.course.access.expiresAt, futureIso);

    // Cancelled subscription (unsubscribe_detected_at set) stays active until expires_date with autoRenewing: false.
    unsubscribed = true;
    const cancelledRes = await request(syncApp).post('/purchases/sync').set('Authorization', 'Bearer alice').send({}).expect(200);
    assert.equal(cancelledRes.body.active, true);
    assert.equal(cancelledRes.body.course.access.autoRenewing, false);
    assert.equal(cancelledRes.body.course.access.expiresAt, futureIso);

    // Billing issue extends expiry through grace_period_expires_date.
    inGrace = true;
    const graceRes = await request(syncApp).post('/purchases/sync').set('Authorization', 'Bearer alice').send({}).expect(200);
    assert.equal(graceRes.body.active, true);
    assert.equal(graceRes.body.course.access.billingIssue, true);
    assert.equal(graceRes.body.course.access.expiresAt, graceIso);

    // H4: A refunded receipt is never resurrected by /purchases/sync.
    const { createHash } = await import('node:crypto');
    const refundedId = createHash('sha256').update('PRODUCTION:PLAY_STORE:prod-sync-1').digest('hex');
    await db.doc(`store_transactions/${refundedId}`).update({ status: 'refunded' });
    await db.doc('users/alice/enrollments/course').set({ status: 'refunded', courseId: 'course' });
    const refundedRes = await request(syncApp).post('/purchases/sync').set('Authorization', 'Bearer alice').send({}).expect(200);
    assert.equal(refundedRes.body.active, false);

    // Removed forum endpoints return 404.
    await request(syncApp).get('/forum/posts').set('Authorization', 'Bearer alice').expect(404);
  });

  test('free chapters are accessible without purchase while paid chapters remain server-gated and ordered', async () => {
    await db.doc('courses/course').set({
      title: 'Markets', category: 'FOUNDATION', description: 'Learn', pricePaise: 200000, accessDays: 22, status: 'published',
      modules: [
        { id: 'paid', title: 'Paid chapter', order: 1, isFree: false, pdfUrl: 'https://storage.example.com/paid.pdf' },
        { id: 'free', title: 'Free intro', order: 0, isFree: true, pdfUrl: 'https://storage.example.com/free.pdf' },
      ],
    });
    const details = await as('get', '/courses/course').expect(200);
    assert.deepEqual(details.body.course.modules.map(m => [m.id, m.isFree, m.order, m.locked]), [
      ['free', true, 0, false],
      ['paid', false, 1, true],
    ]);
    const freeMedia = await as('get', '/courses/course/modules/free/media?kind=pdf').expect(200);
    assert.match(freeMedia.body.pdfUrl, /free\.pdf\?token=signed/);
    await as('post', '/courses/course/progress').send({ moduleId: 'free' }).expect(200);
    await as('get', '/courses/course/modules/paid/media?kind=pdf').expect(403);
    await as('post', '/courses/course/progress').send({ moduleId: 'paid' }).expect(403);
    await enroll();
    const paidMedia = await as('get', '/courses/course/modules/paid/media?kind=pdf').expect(200);
    assert.match(paidMedia.body.pdfUrl, /paid\.pdf\?token=signed/);
  });

  test('profile and session endpoints update displayName and fixed tag with 1-day rename cooldown', async () => {
    const authUpdates = [];
    const auth = {
      verifyIdToken: async uid => {
        if (uid === 'expired') throw new Error('Expired');
        return {
          uid,
          name: uid === 'bypass' ? 'Site Admin' : undefined,
          auth_time: clock / 1000,
          email: uid === 'noemail' ? undefined : `${uid}@example.com`,
          email_verified: true,
          course_reviewer: uid === 'reviewer',
          firebase: { sign_in_provider: uid === 'reviewer' ? 'password' : 'apple.com' },
        };
      },
      updateUser: async (uid, data) => { authUpdates.push({ uid, ...data }); },
    };
    const profileApp = createStudentApi({ db, auth, now: () => clock });
    await request(profileApp).post('/account/profile').send({ displayName: 'Alice' }).expect(401);
    await request(profileApp).post('/account/profile').set('Authorization', 'Bearer alice').send({ displayName: 'A' }).expect(400);
    await request(profileApp).post('/account/profile').set('Authorization', 'Bearer alice').send({ displayName: 'Orange Elixirs Official' }).expect(400);
    await request(profileApp).post('/account/profile').set('Authorization', 'Bearer alice').send({ displayName: '0range Elixirs' }).expect(400);
    await request(profileApp).post('/account/profile').set('Authorization', 'Bearer alice').send({ displayName: 'Adm1n' }).expect(400);
    await request(profileApp).post('/account/profile').set('Authorization', 'Bearer alice').send({ displayName: 'Mod erator' }).expect(400);
    await request(profileApp).post('/account/profile').set('Authorization', 'Bearer alice').send({ displayName: 'Rahul #a1b2' }).expect(400);
    await request(profileApp).post('/account/profile').set('Authorization', 'Bearer alice').send({ displayName: 'Rahul @admin' }).expect(400);
    await request(profileApp).post('/account/profile').set('Authorization', 'Bearer alice').send({ displayName: 'Rahul fuck' }).expect(400);

    await db.doc('users/bypass/consents/account').set({ type: 'account', version: 1, acceptedAt: new Date(clock).toISOString() });
    const sessionRes = await request(profileApp).post('/account/session')
      .set('Authorization', 'Bearer bypass')
      .send({})
      .expect(200);
    assert.equal(sessionRes.body.displayName, 'Active Student');
    assert.match(sessionRes.body.tag, /^[a-z0-9]{4}$/);
    const bypassDoc = (await db.doc('users/bypass').get()).data();
    assert.equal(bypassDoc.displayName, 'Active Student');
    assert.equal(bypassDoc.tag, sessionRes.body.tag);
    assert.equal(bypassDoc.role, 'user');
    assert.equal(sessionRes.body.profileWritten, true);

    clock += 5000;
    const repeatSession = await request(profileApp).post('/account/session')
      .set('Authorization', 'Bearer bypass')
      .send({})
      .expect(200);
    assert.equal(repeatSession.body.profileWritten, false);
    assert.equal((await db.doc('users/bypass').get()).data().updatedAt, bypassDoc.updatedAt);

    // First set from Active Student should not trigger the 1-day cooldown on the immediate next edit.
    const firstFromActive = await request(profileApp).post('/account/profile')
      .set('Authorization', 'Bearer bypass')
      .send({ displayName: 'Meera Patl' })
      .expect(200);
    assert.equal(firstFromActive.body.displayName, 'Meera Patl');
    assert.equal((await db.doc('users/bypass').get()).data().nameChangedAt, undefined);
    await request(profileApp).post('/account/profile')
      .set('Authorization', 'Bearer bypass')
      .send({ displayName: 'Meera Patel' })
      .expect(200);
    assert.ok((await db.doc('users/bypass').get()).data().nameChangedAt);
    await request(profileApp).post('/account/profile')
      .set('Authorization', 'Bearer bypass')
      .send({ displayName: 'Meera Third' })
      .expect(429);

    const ok = await request(profileApp).post('/account/profile')
      .set('Authorization', 'Bearer noemail')
      .send({ displayName: '  Padmini Roa  ' })
      .expect(200);
    assert.equal(ok.body.displayName, 'Padmini Roa');
    assert.match(ok.body.tag, /^[a-z0-9]{4}$/);
    const savedInitial = (await db.doc('users/noemail').get()).data();
    assert.equal(savedInitial.displayName, 'Padmini Roa');
    assert.equal(savedInitial.tag, ok.body.tag);
    assert.equal(savedInitial.role, 'user');
    assert.equal(savedInitial.email, undefined);
    assert.equal(savedInitial.nameChangedAt, undefined);

    const typoFix = await request(profileApp).post('/account/profile')
      .set('Authorization', 'Bearer noemail')
      .send({ displayName: '  Padmini Rao  ' })
      .expect(200);
    assert.equal(typoFix.body.displayName, 'Padmini Rao');
    const authCountBeforeCooldown = authUpdates.length;

    const cooldown = await request(profileApp).post('/account/profile')
      .set('Authorization', 'Bearer noemail')
      .send({ displayName: 'Rahul Sharma' })
      .expect(429);
    assert.match(cooldown.body.error, /once per day/i);
    assert.equal(authUpdates.length, authCountBeforeCooldown);

    clock += 86400000;
    const renamed = await request(profileApp).post('/account/profile')
      .set('Authorization', 'Bearer noemail')
      .send({ displayName: 'Rahul Sharma' })
      .expect(200);
    assert.equal(renamed.body.displayName, 'Rahul Sharma');
    assert.equal(renamed.body.tag, ok.body.tag);
    assert.equal(authUpdates.at(-1).displayName, 'Rahul Sharma');
  });

  test('account deletion purges Firestore data, Apple tokens, and tester grants even when Auth user is missing', async () => {
    const exchanged = [];
    const revoked = [];
    const appleTokens = {
      configured: true,
      exchangeCode: async code => { exchanged.push(code); return 'rc_refresh_' + code; },
      revokeToken: async token => { revoked.push(token); return true; },
    };
    const auth = {
      verifyIdToken: async () => ({ uid: 'ghost', email_verified: true, auth_time: clock / 1000, firebase: { sign_in_provider: 'apple.com' } }),
      getUser: async uid => {
        if (uid === 'ghost-missing') { const err = new Error('not found'); err.code = 'auth/user-not-found'; throw err; }
        return { email: 'ghost@example.com', providerData: [{ providerId: 'apple.com' }] };
      },
      deleteUser: async () => {},
    };
    const deletionApp = createStudentApi({ db, auth, appleTokens, now: () => clock });
    const grant = testerGrantRef(db, 'ghost@example.com');
    await grant.set({ email: 'ghost@example.com', courseId: 'course', expiresAtMs: clock + 100000 });
    await db.doc('users/ghost').set({ email: 'ghost@example.com' });
    await db.doc('users/ghost/consents/terms').set({ type: 'terms', version: 1, acceptedAt: '2026-12-01T00:00:00.000Z' });
    await db.doc('sandbox_testers/ghost').set({ allowed: true });

    await request(deletionApp).post('/account/deletion-request')
      .set('Authorization', 'Bearer recent')
      .send({ confirm: true, appleAuthorizationCode: 'code-123' })
      .expect(200);
    assert.deepEqual(exchanged, ['code-123']);

    clock += 30 * 86400000 + 1;
    auth.getUser = async () => { const err = new Error('not found'); err.code = 'auth/user-not-found'; throw err; };
    await processDueAccountDeletions({ db, auth, appleTokens, now: () => clock });

    assert.deepEqual(revoked, ['rc_refresh_code-123']);
    assert.equal((await db.doc('users/ghost').get()).exists, false);
    assert.equal((await db.doc('users/ghost/consents/terms').get()).exists, false);
    assert.equal((await db.doc('sandbox_testers/ghost').get()).exists, false);
    assert.equal((await grant.get()).exists, false);
  });

  test('studentApi enforces App Check when enabled and rejects missing or invalid tokens', async () => {
    const auth = { verifyIdToken: async uid => ({ uid, email_verified: true, firebase: { sign_in_provider: 'google.com' } }) };
    const appCheck = {
      verifyToken: async token => {
        if (token !== 'valid-appcheck-token') throw new Error('Invalid App Check token');
      },
    };
    const checkedApp = createStudentApi({ db, auth, appCheck, enforceAppCheck: true, now: () => clock });
    await request(checkedApp).get('/catalog').set('Authorization', 'Bearer alice').expect(401);
    await request(checkedApp).get('/catalog').set('Authorization', 'Bearer alice').set('X-Firebase-AppCheck', 'bad-token').expect(401);
    await request(checkedApp).get('/catalog').set('Authorization', 'Bearer alice').set('X-Firebase-AppCheck', 'valid-appcheck-token').expect(200);
  });

  test('content bundle supports ETag/304 and legal status/accept writes server-side consents', async () => {
    await db.doc('app_content/home').set({ status: 'published', title: 'Home', body: 'Hello', revision: 1, publishedAt: '2026-12-01T00:00:00.000Z' });
    await db.doc('app_content/faq').set({ status: 'draft', title: 'Draft FAQ', body: 'Hidden', revision: 1 });
    await db.doc('announcements/a1').set({ status: 'published', title: 'Notice', body: 'Update', publishedAt: '2026-12-01T00:00:00.000Z' });
    await db.doc('legal_docs/terms').set({ type: 'terms', latestVersion: 2, draftTitle: 'Terms', publishedAt: '2026-12-02T00:00:00.000Z' });
    await db.doc('legal_docs/terms/versions/2').set({ type: 'terms', version: 2, title: 'Terms', body: 'Placeholder', material: true, changeSummary: 'Updated terms', publishedAt: '2026-12-02T00:00:00.000Z' });
    await db.doc('legal_docs/privacy').set({ type: 'privacy', latestVersion: 1, draftTitle: 'Privacy', publishedAt: '2026-12-02T00:00:00.000Z' });
    await db.doc('legal_docs/privacy/versions/1').set({ type: 'privacy', version: 1, title: 'Privacy', body: 'Placeholder', material: false, changeSummary: 'Typo fix', publishedAt: '2026-12-02T00:00:00.000Z' });

    const bundleRes = await as('get', '/content/bundle').expect(200);
    assert.ok(bundleRes.headers.etag);
    assert.equal(bundleRes.body.content.home.title, 'Home');
    assert.equal(bundleRes.body.content.faq, undefined);
    assert.equal(bundleRes.body.announcements.length, 1);
    assert.equal(bundleRes.body.legal.terms.version, 2);

    await as('get', '/content/bundle').set('If-None-Match', bundleRes.headers.etag).expect(304);

    const statusBefore = await as('get', '/legal/status').expect(200);
    const termsBefore = statusBefore.body.items.find(i => i.type === 'terms');
    const privacyBefore = statusBefore.body.items.find(i => i.type === 'privacy');
    assert.equal(termsBefore.latestVersion, 2);
    assert.equal(termsBefore.acceptedVersion, 0);
    assert.equal(termsBefore.material, true);
    assert.equal(termsBefore.changeSummary, 'Updated terms');
    assert.equal(termsBefore.needsAcceptance, true);
    assert.equal(privacyBefore.material, false);
    assert.equal(privacyBefore.needsAcceptance, false);

    await as('post', '/legal/accept').send({ type: 'terms', version: 99 }).expect(404);
    await as('post', '/legal/accept').send({ type: 'terms', version: 2, appVersion: '1.2.3' }).expect(200);

    const consentDoc = (await db.doc('users/alice/consents/terms').get()).data();
    assert.equal(consentDoc.version, 2);
    assert.equal(consentDoc.appVersion, '1.2.3');
    assert.ok(consentDoc.acceptedAt);

    await as('post', '/account/consent').send({ version: 1, termsVersion: 2, privacyVersion: 1, appVersion: '1.2.3' }).expect(200);
    const accountConsent = (await db.doc('users/alice/consents/account').get()).data();
    assert.equal(accountConsent.version, 1);
    assert.equal(accountConsent.termsVersion, 2);
    assert.equal(accountConsent.privacyVersion, 1);
    assert.equal(accountConsent.appVersion, '1.2.3');
    assert.ok(accountConsent.acceptedAt);
    assert.equal((await db.doc('users/alice/consents/terms').get()).data().version, 2);
    assert.equal((await db.doc('users/alice/consents/privacy').get()).data().version, 1);

    const statusAfter = await as('get', '/legal/status').expect(200);
    const termsAfter = statusAfter.body.items.find(i => i.type === 'terms');
    assert.equal(termsAfter.needsAcceptance, false);
    assert.equal(termsAfter.acceptedVersion, 2);
  });

  test('session entitlement returns none/active/pending/lapsed, discard deletes unpaid accounts and refuses paid/pending, cleanup skips pending', async () => {
    const deletedAuthUids = [];
    const auth = {
      verifyIdToken: async uid => ({ uid, email: `${uid}@example.com`, email_verified: true, firebase: { sign_in_provider: 'google.com' } }),
      deleteUser: async uid => { deletedAuthUids.push(uid); },
    };
    const subApp = createStudentApi({ db, auth, chapterCourseId: 'course', now: () => clock });
    const call = (method, path, uid) => request(subApp)[method](path).set('Authorization', `Bearer ${uid}`);

    await call('post', '/account/session', 'no-consent-user').expect(403);

    await call('post', '/account/consent', 'cancel-user').send({ version: 1, termsVersion: 2, privacyVersion: 1, appVersion: '1.0.0' }).expect(200);
    const freshSession = await call('post', '/account/session', 'cancel-user').expect(200);
    assert.equal(freshSession.body.entitlement, 'none');

    await call('post', '/account/discard', 'cancel-user').expect(200);
    assert.equal((await db.doc('users/cancel-user').get()).exists, false);
    assert.equal((await db.doc('users/cancel-user/consents/account').get()).exists, false);
    assert.ok(deletedAuthUids.includes('cancel-user'));

    await call('post', '/account/consent', 'pending-user').send({ version: 1, appVersion: '1.0.0' }).expect(200);
    await call('post', '/account/session', 'pending-user').expect(200);
    const pendingRes = await call('post', '/account/pending', 'pending-user').expect(200);
    assert.ok(Date.parse(pendingRes.body.pendingUntil) > clock);
    const pendingSession = await call('post', '/account/session', 'pending-user').expect(200);
    assert.equal(pendingSession.body.entitlement, 'pending');
    await call('post', '/account/discard', 'pending-user').expect(409);

    await call('post', '/account/consent', 'buyer-user').send({ version: 1, appVersion: '1.0.0' }).expect(200);
    await call('post', '/account/session', 'buyer-user').expect(200);
    await db.doc('users/buyer-user/purchases/p1').set({ status: 'completed', purchasedAt: new Date(clock).toISOString() });
    await call('post', '/account/discard', 'buyer-user').expect(409);

    await db.doc('users/buyer-user/enrollments/course').set({ status: 'active', expiresAt: new Date(clock + 86400000).toISOString() });
    const activeSession = await call('post', '/account/session', 'buyer-user').expect(200);
    assert.equal(activeSession.body.entitlement, 'active');

    await db.doc('users/buyer-user/enrollments/course').set({ status: 'active', expiresAt: new Date(clock - 1000).toISOString() });
    const lapsedSession = await call('post', '/account/session', 'buyer-user').expect(200);
    assert.equal(lapsedSession.body.entitlement, 'lapsed');

    const oldIso = new Date(clock - 49 * 60 * 60 * 1000).toISOString();
    const olderIso = new Date(clock - 50 * 60 * 60 * 1000).toISOString();
    const ancientIso = new Date(clock - 15 * 24 * 60 * 60 * 1000).toISOString();
    await db.doc('users/abandoned-old').set({ uid: 'abandoned-old', createdAt: oldIso });
    await db.doc('users/abandoned-page2').set({ uid: 'abandoned-page2', createdAt: olderIso });
    await db.doc('users/too-old-skip').set({ uid: 'too-old-skip', createdAt: ancientIso });
    await db.doc('users/pending-old').set({ uid: 'pending-old', createdAt: oldIso, pendingUntil: new Date(clock + 86400000).toISOString() });
    await db.doc('users/buyer-old').set({ uid: 'buyer-old', createdAt: oldIso });
    await db.doc('users/buyer-old/purchases/p1').set({ status: 'completed' });
    await db.doc('users/reviewer-old').set({ uid: 'reviewer-old', createdAt: oldIso });
    await db.doc('review_access/reviewer-old').set({ courseId: 'course', chapterId: 'ch1', expiresAtMs: clock + 86400000 });

    const cleanupRes = await cleanupAbandonedAccounts({ db, auth, pageSize: 2, now: () => clock });
    assert.ok(cleanupRes.deleted >= 2);
    assert.equal((await db.doc('users/abandoned-old').get()).exists, false);
    assert.equal((await db.doc('users/abandoned-page2').get()).exists, false);
    assert.equal((await db.doc('users/too-old-skip').get()).exists, true);
    assert.equal((await db.doc('users/pending-old').get()).exists, true);
    assert.equal((await db.doc('users/buyer-old').get()).exists, true);
    assert.equal((await db.doc('users/reviewer-old').get()).exists, true);
    assert.ok(deletedAuthUids.includes('abandoned-old'));
    assert.ok(deletedAuthUids.includes('abandoned-page2'));
  });
});
