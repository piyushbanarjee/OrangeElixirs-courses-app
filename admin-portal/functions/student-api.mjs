import express from 'express';
import { randomUUID } from 'node:crypto';
import { applyTesterGrant, testerEmail, testerGrantRef } from './tester-grants.mjs';
import { AppError, requireValue, id } from './domain.mjs';
import { createDeletionRequests } from './account-deletion.mjs';
import { accessState, courseMetadata } from './course-access.mjs';

export function createStudentApi({ db, auth, signMedia, chapterCourseId, deletionWorkerEnabled = true, now = Date.now, logger = console }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Content-Type-Options', 'nosniff'); next(); });
  app.use((req, res, next) => {
    (async () => {
      const token = /^Bearer (.+)$/.exec(req.get('authorization') || '')?.[1];
      requireValue(token, 'Please sign in with Google.', 401);
      let user;
      try { user = await auth.verifyIdToken(token, true); } catch { throw new AppError(401, 'Please sign in again.'); }
      const provider = user.firebase?.sign_in_provider;
      const reviewLogin = provider === 'password' && user.course_reviewer === true;
      requireValue(user.email_verified && (reviewLogin || ['google.com', 'apple.com'].includes(provider)), 'Use a verified account.', 403);
      req.identity = user;
      if (!['/account/deletion-request', '/account/session'].includes(req.path)) {
        requireValue(!(await db.doc('account_deletions/' + user.uid).get()).exists, 'This account is being deleted.', 403);
      }
      if (reviewLogin) {
        const grant = (await db.doc('review_access/' + user.uid).get()).data();
        requireValue(grant?.courseId === chapterCourseId && typeof grant.chapterId === 'string' &&
          Number.isSafeInteger(grant.expiresAtMs) && grant.expiresAtMs > now(), 'Reviewer access has expired.', 403);
        req.reviewGrant = grant;
      }
      req.uid = user.uid;
    })().then(() => next(), next);
  });
  app.use(express.json({ limit: '16kb' }));
  const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const enrollmentRef = (uid, courseId) => db.doc(`users/${uid}/enrollments/${courseId}`);
  const loadCourse = async (uid, courseId, grant, email) => {
    requireValue(!chapterCourseId || courseId === chapterCourseId, 'This course is unavailable.', 404);
    const [course, enrollment] = await Promise.all([db.doc(`courses/${id(courseId)}`).get(), enrollmentRef(uid, courseId).get()]);
    requireValue(course.exists, 'This course is no longer available.', 404);
    const data = course.data();
    if (grant) {
      const approvedDraft = data.status === 'draft' && grant.allowDraft === true;
      requireValue(grant.courseId === courseId && (data.status === 'published' || approvedDraft), 'The review chapter is unavailable.', 404);
      const modules = (data.modules || []).filter(chapter => chapter.id === grant.chapterId && chapter.pdfUrl);
      requireValue(modules.length === 1, 'The review chapter is unavailable.', 404);
      return { course: { ...data, modules }, enrollment: { status: 'active', expiresAt: new Date(grant.expiresAtMs).toISOString() } };
    }
    const tester = testerEmail(email);
    const invitation = chapterCourseId && tester ? (await testerGrantRef(db, tester).get()).data() : null;
    const resolved = applyTesterGrant(enrollment.data(), invitation, courseId, now());
    requireValue(!data.status || data.status === 'published' ||
      (data.status === 'draft' && (enrollment.exists || resolved?.source === 'tester')) ||
      (data.status === 'archived' && enrollment.exists), 'This course is not available.', 404);
    return { course: data, enrollment: data.status === 'archived' ? enrollment.data() : resolved };
  };
  const paged = async (path, cursor) => {
    let query = db.collection(path);
    const purchases = path.endsWith('/purchases');
    if (purchases) query = query.orderBy('purchasedAt', 'desc');
    query = query.orderBy('__name__').limit(31);
    if (cursor) {
      if (purchases) {
        const previous = await db.doc(`${path}/${id(cursor)}`).get();
        requireValue(previous.exists, 'The purchase list changed. Please refresh.', 409);
        query = query.startAfter(previous);
      } else query = query.startAfter(id(cursor));
    }
    const snapshot = await query.get();
    const docs = snapshot.docs.slice(0, 30);
    return { docs, next: snapshot.size > 30 ? docs.at(-1).id : null };
  };
  const deletion = createDeletionRequests({ db, auth, now });
  app.post('/account/deletion-request', route(async (req, res) => {
    requireValue(deletionWorkerEnabled, 'Account deletion is temporarily unavailable. Please try again later.', 503);
    requireValue(req.body.confirm === true, 'Confirm deletion before continuing.');
    res.json(await deletion.schedule(req.identity));
  }));
  app.post('/account/delete', route(async () => {
    throw new AppError(409, 'Update the app before requesting account deletion.');
  }));
  app.post('/account/session', route(async (req, res) => {
    res.json(await deletion.onSignIn(req.identity));
  }));
  app.get('/catalog', route(async (req, res) => {
    if (req.reviewGrant) return res.json({ items: [], next: null, serverNow: new Date(now()).toISOString() });
    const { docs, next } = await paged('courses', req.query.cursor);
    const visible = docs.filter(d => !d.data().status || d.data().status === 'published');
    const enrollments = await Promise.all(visible.map(d => enrollmentRef(req.uid, d.id).get()));
    res.json({ items: visible.map((d, i) => courseMetadata(d.id, d.data(), enrollments[i].data(), now())), next, serverNow: new Date(now()).toISOString() });
  }));
  app.get('/my-courses', route(async (req, res) => {
    if (req.reviewGrant) return res.json({ items: [], next: null, serverNow: new Date(now()).toISOString() });
    const { docs, next } = await paged(`users/${req.uid}/enrollments`, req.query.cursor);
    const courses = await Promise.all(docs.map(d => db.doc(`courses/${d.id}`).get()));
    res.json({ items: courses.flatMap((course, i) => course.exists ? [courseMetadata(course.id, course.data(), docs[i].data(), now())] : []), next, serverNow: new Date(now()).toISOString() });
  }));
  app.get('/courses/:id', route(async (req, res) => {
    const { course, enrollment } = await loadCourse(req.uid, req.params.id, req.reviewGrant, req.identity.email);
    res.json({ course: courseMetadata(req.params.id, course, enrollment, now()), serverNow: new Date(now()).toISOString() });
  }));
  app.post('/courses/:id/enroll', route(async (req, res) => {
    requireValue(!chapterCourseId, 'Purchase a pass in the app to access the course.', 409);
    const courseId = id(req.params.id);
    const result = await db.runTransaction(async tx => {
      const course = await tx.get(db.doc(`courses/${courseId}`));
      const enrollment = await tx.get(enrollmentRef(req.uid, courseId));
      requireValue(course.exists, 'Course not found.', 404);
      const data = course.data();
      requireValue(!data.status || data.status === 'published', 'Enrollment is closed for this course.', 409);
      const meta = courseMetadata(courseId, data, enrollment.data(), now());
      if (meta.access.state === 'active') return { alreadyEnrolled: true };
      requireValue(!['revoked', 'refunded'].includes(enrollment.data()?.status), 'Your enrollment needs support review before it can be renewed.', 403);
      requireValue(meta.enrollmentOpen, 'Enrollment will open soon.', 409);
      // Paid enrollment is intentionally impossible without a verified Play purchase.
      requireValue(data.pricePaise === 0, 'Google Play purchases are not available yet. You have not been charged.', 409);
      const purchasedAt = new Date(now()).toISOString();
      const expiresAt = new Date(now() + data.accessDays * 86400000).toISOString();
      const purchase = db.collection(`users/${req.uid}/purchases`).doc();
      tx.create(purchase, { courseId, courseTitle: data.title, pricePaise: 0, currency: 'INR', accessDays: data.accessDays, purchasedAt, expiresAt, status: 'completed', source: 'free' });
      tx.set(enrollmentRef(req.uid, courseId), { courseId, purchaseId: purchase.id, status: 'active', source: 'free', pricePaise: 0, currency: 'INR', accessDays: data.accessDays, purchasedAt, expiresAt });
      return { alreadyEnrolled: false };
    });
    res.json({ ...result, serverNow: new Date(now()).toISOString() });
  }));
  app.get('/courses/:id/modules/:moduleId/media', route(async (req, res) => {
    const { course, enrollment } = await loadCourse(req.uid, req.params.id, req.reviewGrant, req.identity.email);
    requireValue(accessState(enrollment, now()) === 'active', 'Your course access is unavailable or has expired.', 403);
    const module = course.modules?.find(m => m.id === id(req.params.moduleId));
    requireValue(module, 'This lesson is no longer available.', 404);
    const expiry = Date.parse(enrollment.expiresAt);
    const kind = req.query.kind || 'video';
    requireValue(['video', 'pdf'].includes(kind), 'Choose a video or PDF.');
    const video = kind === 'video' && module.videoUrl ? await signMedia(module.videoUrl, expiry) : null;
    const pdf = kind === 'pdf' && module.pdfUrl ? await signMedia(module.pdfUrl, expiry) : null;
    const validUntil = Math.min(...[video, pdf].filter(Boolean).map(m => Date.parse(m.expiresAt)));
    requireValue(Number.isFinite(validUntil), 'There are no files for this lesson yet.', 404);
    res.json({ videoUrl: video?.url || null, pdfUrl: pdf?.url || null, validUntil: new Date(validUntil).toISOString(), expiresInSeconds: Math.max(0, Math.floor((validUntil - now()) / 1000)), serverNow: new Date(now()).toISOString() });
  }));
  app.post('/courses/:id/progress', route(async (req, res) => {
    if (req.reviewGrant) return res.json({ ok: true });
    const courseId = id(req.params.id), moduleId = id(req.body.moduleId);
    await db.runTransaction(async tx => {
      const enrollment = await tx.get(enrollmentRef(req.uid, courseId));
      const course = await tx.get(db.doc(`courses/${courseId}`));
      const progressRef = db.doc(`users/${req.uid}/user_progress/${courseId}`);
      const previous = await tx.get(progressRef);
      const email = testerEmail(req.identity.email);
      const invitation = chapterCourseId === courseId && email ? (await tx.get(testerGrantRef(db, email))).data() : null;
      const access = course.data()?.status === 'archived'
        ? enrollment.data() : applyTesterGrant(enrollment.data(), invitation, courseId, now());
      requireValue(accessState(access, now()) === 'active', 'Your course access has expired.', 403);
      requireValue(course.exists && course.data().modules?.some(m => m.id === moduleId), 'Lesson not found.', 404);
      const allowed = new Set(course.data().modules.map(m => m.id));
      const completedModuleIds = [...new Set([...(previous.data()?.completedModuleIds || []), moduleId])].filter(value => allowed.has(value));
      tx.set(progressRef, { completedModuleIds, updatedAt: new Date(now()).toISOString() });
    });
    res.json({ ok: true });
  }));
  app.get('/purchases', route(async (req, res) => {
    if (req.reviewGrant) return res.json({ items: [], next: null, serverNow: new Date(now()).toISOString() });
    const { docs, next } = await paged(`users/${req.uid}/purchases`, req.query.cursor);
    res.json({ items: docs.map(d => {
      const p = d.data();
      return { id: d.id, courseId: p.courseId, courseTitle: p.courseTitle || 'Course', pricePaise: p.pricePaise ?? null, currency: p.currency || 'INR',
        purchasedAt: p.purchasedAt, expiresAt: p.expiresAt, accessDays: p.accessDays, status: p.status, source: p.source, orderId: p.orderId || null };
    }), next, serverNow: new Date(now()).toISOString() });
  }));
  app.use((req, res) => res.status(404).json({ error: 'This operation is unavailable.' }));
  app.use((error, req, res, next) => {
    if (!error.status || error.status >= 500) logger.error('Student API error', { requestId: randomUUID(), message: error.message });
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not load your learning account. Please try again.' });
  });
  return app;
}
