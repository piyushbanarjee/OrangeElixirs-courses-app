import express from 'express';
import { randomUUID } from 'node:crypto';
import { AppError, requireValue, id } from './domain.mjs';
import { accessState, courseMetadata } from './course-access.mjs';

export function createStudentApi({ db, auth, signMedia, now = Date.now, logger = console }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Content-Type-Options', 'nosniff'); next(); });
  app.use((req, res, next) => {
    (async () => {
      const token = /^Bearer (.+)$/.exec(req.get('authorization') || '')?.[1];
      requireValue(token, 'Please sign in with Google.', 401);
      let user;
      try { user = await auth.verifyIdToken(token, true); } catch { throw new AppError(401, 'Please sign in again.'); }
      requireValue(user.email_verified && user.firebase?.sign_in_provider === 'google.com', 'Use a verified Google account.', 403);
      req.uid = user.uid;
    })().then(() => next(), next);
  });
  app.use(express.json({ limit: '16kb' }));
  const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const enrollmentRef = (uid, courseId) => db.doc(`users/${uid}/enrollments/${courseId}`);
  const loadCourse = async (uid, courseId) => {
    const [course, enrollment] = await Promise.all([db.doc(`courses/${id(courseId)}`).get(), enrollmentRef(uid, courseId).get()]);
    requireValue(course.exists, 'This course is no longer available.', 404);
    const data = course.data();
    requireValue(!data.status || data.status === 'published' || (['archived', 'draft'].includes(data.status) && enrollment.exists), 'This course is not available.', 404);
    return { course: data, enrollment: enrollment.data() };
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
  app.get('/catalog', route(async (req, res) => {
    const { docs, next } = await paged('courses', req.query.cursor);
    const visible = docs.filter(d => !d.data().status || d.data().status === 'published');
    const enrollments = await Promise.all(visible.map(d => enrollmentRef(req.uid, d.id).get()));
    res.json({ items: visible.map((d, i) => courseMetadata(d.id, d.data(), enrollments[i].data(), now())), next, serverNow: new Date(now()).toISOString() });
  }));
  app.get('/my-courses', route(async (req, res) => {
    const { docs, next } = await paged(`users/${req.uid}/enrollments`, req.query.cursor);
    const courses = await Promise.all(docs.map(d => db.doc(`courses/${d.id}`).get()));
    res.json({ items: courses.flatMap((course, i) => course.exists ? [courseMetadata(course.id, course.data(), docs[i].data(), now())] : []), next, serverNow: new Date(now()).toISOString() });
  }));
  app.get('/courses/:id', route(async (req, res) => {
    const { course, enrollment } = await loadCourse(req.uid, req.params.id);
    res.json({ course: courseMetadata(req.params.id, course, enrollment, now()), serverNow: new Date(now()).toISOString() });
  }));
  app.post('/courses/:id/enroll', route(async (req, res) => {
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
    const { course, enrollment } = await loadCourse(req.uid, req.params.id);
    requireValue(accessState(enrollment, now()) === 'active', 'Your course access is unavailable or has expired.', 403);
    const module = course.modules?.find(m => m.id === id(req.params.moduleId));
    requireValue(module, 'This lesson is no longer available.', 404);
    const expiry = Date.parse(enrollment.expiresAt);
    const kind = req.query.kind || 'video';
    requireValue(['video', 'pdf'].includes(kind), 'Choose a video or PDF.');
    const video = kind === 'video' && module.videoUrl ? signMedia(module.videoUrl, expiry) : null;
    const pdf = kind === 'pdf' && module.pdfUrl ? signMedia(module.pdfUrl, expiry) : null;
    const validUntil = Math.min(...[video, pdf].filter(Boolean).map(m => Date.parse(m.expiresAt)));
    requireValue(Number.isFinite(validUntil), 'There are no files for this lesson yet.', 404);
    res.json({ videoUrl: video?.url || null, pdfUrl: pdf?.url || null, validUntil: new Date(validUntil).toISOString(), expiresInSeconds: Math.max(0, Math.floor((validUntil - now()) / 1000)), serverNow: new Date(now()).toISOString() });
  }));
  app.post('/courses/:id/progress', route(async (req, res) => {
    const courseId = id(req.params.id), moduleId = id(req.body.moduleId);
    await db.runTransaction(async tx => {
      const enrollment = await tx.get(enrollmentRef(req.uid, courseId));
      const course = await tx.get(db.doc(`courses/${courseId}`));
      const progressRef = db.doc(`users/${req.uid}/user_progress/${courseId}`);
      const previous = await tx.get(progressRef);
      requireValue(accessState(enrollment.data(), now()) === 'active', 'Your course access has expired.', 403);
      requireValue(course.exists && course.data().modules?.some(m => m.id === moduleId), 'Lesson not found.', 404);
      const allowed = new Set(course.data().modules.map(m => m.id));
      const completedModuleIds = [...new Set([...(previous.data()?.completedModuleIds || []), moduleId])].filter(value => allowed.has(value));
      tx.set(progressRef, { completedModuleIds, updatedAt: new Date(now()).toISOString() });
    });
    res.json({ ok: true });
  }));
  app.get('/purchases', route(async (req, res) => {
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
