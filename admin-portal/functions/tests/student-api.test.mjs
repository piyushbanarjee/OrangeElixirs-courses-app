import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { processDueAccountDeletions } from '../account-deletion.mjs';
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
    app = createStudentApi({ db, auth, now: () => clock, signMedia: (url, expiry) => ({ url: `${url}?token=signed`, expiresAt: new Date(Math.min(expiry, clock + 900000)).toISOString() }), logger: { error: () => {} } });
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
    await db.doc('users/alice').set({ email: 'alice@example.com' });
    await enroll();
    await db.doc('forum_posts/alice-post').set({
      authorUid: 'alice', authorEmail: 'alice@example.com', title: 'User content', likedBy: [],
    });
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
    const post = (await db.doc('forum_posts/alice-post').get()).data();
    assert.equal(post.deleted, true);
    assert.equal(post.authorEmail, undefined);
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
    await db.doc('staff/mod').set({ role: 'admin', active: true });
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
  test('free re-enrollment does not override withdrawn access and forum bans do not remove course access', async () => {
    await db.doc('courses/course').update({ pricePaise: 0 });
    await enroll('alice', 'revoked'); await as('post', '/courses/course/enroll').send({}).expect(403);
    await enroll(); await db.doc('users/alice').set({ isBlockedIndefinitely: true });
    await as('get', '/courses/course/modules/lesson/media').expect(200);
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

  test('forum writes run server-side without emails, enforce whole-word moderation, rate limits, and soft delete', async () => {
    await db.doc('users/alice').set({ email: 'alice@example.com', displayName: 'Alice' });
    await db.doc('users/bob').set({ email: 'bob@example.com', displayName: 'Bob' });
    await as('post', '/forum/posts').send({ title: 'What the fuck', body: 'Bad' }).expect(400);
    const created = await as('post', '/forum/posts').send({ title: 'Sensex asset class', body: 'Passive index funds' }).expect(201);
    const postId = created.body.id;
    const saved = (await db.doc('forum_posts/' + postId).get()).data();
    assert.equal(saved.authorUid, 'alice');
    assert.equal(saved.authorEmail, undefined);
    assert.equal(saved.likedBy, undefined);

    const liked = await as('post', `/forum/posts/${postId}/like`, 'bob').send({}).expect(200);
    assert.equal(liked.body.liked, true);
    assert.equal(liked.body.likes, 1);
    assert.equal((await db.doc(`forum_posts/${postId}/likes/bob`).get()).exists, true);

    const commentRes = await as('post', `/forum/posts/${postId}/comments`, 'bob').send({ text: 'Great Sensex question' }).expect(201);
    const commentId = commentRes.body.id;
    await as('post', `/forum/posts/${postId}/comments`, 'alice').send({ text: 'Thanks', parentId: commentId }).expect(201);
    const replies = (await db.collection(`forum_posts/${postId}/comments`).get()).docs.map(d => d.data());
    assert.ok(replies.some(r => r.replyToUsername === 'Bob' && r.authorEmail === undefined));

    const reportRes = await as('post', '/reports', 'bob').send({ type: 'post', postId, targetId: postId, reason: 'Off topic' }).expect(201);
    const reportData = (await db.doc('reports/' + reportRes.body.id).get()).data();
    assert.equal(reportData.content, 'Sensex asset class: Passive index funds');
    assert.equal(reportData.reportedUsername, 'Alice');

    for (let i = 0; i < 4; i++) await as('post', '/forum/posts').send({ title: 'Post ' + i, body: 'Body' }).expect(201);
    await as('post', '/forum/posts').send({ title: 'Post 6', body: 'Rate limited' }).expect(429);

    await as('delete', `/forum/posts/${postId}`).expect(200);
    assert.equal((await db.doc('forum_posts/' + postId).get()).data().deleted, true);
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

    const beforeProfile = await request(profileApp).get('/account/profile')
      .set('Authorization', 'Bearer noemail')
      .expect(200);
    assert.equal(beforeProfile.body.termsAcceptedAt, null);

    const accepted = await request(profileApp).post('/account/profile')
      .set('Authorization', 'Bearer noemail')
      .send({ acceptTerms: true })
      .expect(200);
    assert.ok(accepted.body.termsAcceptedAt);

    const afterProfile = await request(profileApp).get('/account/profile')
      .set('Authorization', 'Bearer noemail')
      .expect(200);
    assert.equal(afterProfile.body.termsAcceptedAt, accepted.body.termsAcceptedAt);
  });

  test('forum bypass usernames are scrubbed and forum search enforces min length, read cap of 100, and rate limit', async () => {
    await db.doc('users/forged').set({ email: 'forged@example.com', displayName: '0range Elixirs', tag: 'f0rg' });
    const postRes = await as('post', '/forum/posts', 'forged')
      .send({ title: 'Sensex basics', body: 'Index investing overview' })
      .expect(201);
    const createdPost = (await db.doc('forum_posts/' + postRes.body.id).get()).data();
    assert.equal(createdPost.username, 'Active Student');
    assert.equal(createdPost.authorTag, 'f0rg');

    const commentRes = await as('post', `/forum/posts/${postRes.body.id}/comments`, 'forged')
      .send({ text: 'First reply' })
      .expect(201);
    const createdComment = (await db.doc(`forum_posts/${postRes.body.id}/comments/${commentRes.body.id}`).get()).data();
    assert.equal(createdComment.username, 'Active Student');
    assert.equal(createdComment.authorTag, 'f0rg');

    const observedLimits = [];
    const trackedDb = new Proxy(db, {
      get(target, prop) {
        if (prop === 'collection') {
          return path => {
            const col = target.collection(path);
            if (path !== 'forum_posts') return col;
            return new Proxy(col, {
              get(cTarget, cProp) {
                if (cProp !== 'orderBy') return cTarget[cProp].bind(cTarget);
                return (...args) => {
                  const ordered = cTarget.orderBy(...args);
                  return new Proxy(ordered, {
                    get(oTarget, oProp) {
                      if (oProp !== 'limit') return oTarget[oProp].bind(oTarget);
                      return count => {
                        observedLimits.push(count);
                        return oTarget.limit(count);
                      };
                    },
                  });
                };
              },
            });
          };
        }
        return typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop];
      },
    });
    const searchApp = createStudentApi({
      db: trackedDb,
      auth: { verifyIdToken: async uid => ({ uid, email_verified: true, firebase: { sign_in_provider: 'google.com' } }) },
      now: () => clock,
    });
    const search = (q, uid = 'alice') => request(searchApp)
      .get('/forum/posts?q=' + encodeURIComponent(q))
      .set('Authorization', 'Bearer ' + uid);

    const shortRes = await search('ab').expect(200);
    assert.deepEqual(shortRes.body.items, []);
    assert.deepEqual(observedLimits, []);

    const hitRes = await search('sensex').expect(200);
    assert.equal(hitRes.body.items.length, 1);
    assert.equal(hitRes.body.items[0].username, 'Active Student');
    assert.equal(hitRes.body.items[0].authorTag, 'f0rg');
    assert.deepEqual(observedLimits, [100]);

    for (let i = 0; i < 29; i += 1) await search('sensex').expect(200);
    await search('sensex').expect(429);
  });

  test('account deletion purges Firestore data, likes, reports, rate limits, Apple tokens, and tester grants even when Auth user is missing', async () => {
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
    await db.doc('rate_limits/ghost').set({ post: { count: 1, windowStart: clock } });
    await db.doc('sandbox_testers/ghost').set({ allowed: true });
    await db.doc('forum_posts/other-post').set({ authorUid: 'bob', title: 'Other', likes: 1 });
    await db.doc('forum_posts/other-post/likes/ghost').set({ uid: 'ghost' });
    await db.doc('forum_posts/other-post/comments/other-comment').set({ authorUid: 'bob', text: 'Reply', likes: 1 });
    await db.doc('forum_posts/other-post/comments/other-comment/likes/ghost').set({ uid: 'ghost' });
    await db.doc('reports/rep-uid').set({ reportedUserUid: 'ghost', reportedUsername: 'Ghost', content: 'Flagged', status: 'open' });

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
    assert.equal((await db.doc('rate_limits/ghost').get()).exists, false);
    assert.equal((await db.doc('sandbox_testers/ghost').get()).exists, false);
    assert.equal((await grant.get()).exists, false);
    assert.equal((await db.doc('forum_posts/other-post').get()).data().likes, 0);
    assert.equal((await db.doc('forum_posts/other-post/likes/ghost').get()).exists, false);
    assert.equal((await db.doc('forum_posts/other-post/comments/other-comment').get()).data().likes, 0);
    assert.equal((await db.doc('forum_posts/other-post/comments/other-comment/likes/ghost').get()).exists, false);
    const scrubbedReport = (await db.doc('reports/rep-uid').get()).data();
    assert.equal(scrubbedReport.reportedUserUid, undefined);
    assert.equal(scrubbedReport.content, '');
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
});
