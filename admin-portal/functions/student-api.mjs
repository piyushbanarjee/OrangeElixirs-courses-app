import express from 'express';
import { randomUUID } from 'node:crypto';
import { applyTesterGrant, testerEmail, testerGrantRef } from './tester-grants.mjs';
import { AppError, requireValue, id, text, isBannedText, validateDisplayName, userTagForUid } from './domain.mjs';
import { createDeletionRequests } from './account-deletion.mjs';
import { accessState, courseMetadata, hasChapterAccess, mediaVersionForChapter, normalizeChapters } from './course-access.mjs';

const RATE_WINDOW_MS = 10 * 60000;
const NAME_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const RATE_LIMITS = { post: 5, comment: 20, report: 10, search: 30, like: 60 };

const safeName = n => {
  try {
    return validateDisplayName(n);
  } catch {
    return 'Active Student';
  }
};

export function createStudentApi({
  db,
  auth,
  signMedia,
  chapterCourseId,
  deletionWorkerEnabled = true,
  appleTokens,
  appCheck = null,
  enforceAppCheck = false,
  now = Date.now,
  logger = console,
}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Content-Type-Options', 'nosniff'); next(); });
  app.use((req, res, next) => {
    (async () => {
      if (enforceAppCheck) {
        const appCheckToken = req.get('x-firebase-appcheck') || '';
        requireValue(appCheckToken && typeof appCheck?.verifyToken === 'function', 'App integrity check failed. Update the app and retry.', 401);
        try { await appCheck.verifyToken(appCheckToken); } catch { throw new AppError(401, 'App integrity check failed. Update the app and retry.'); }
      }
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

  const readForumParticipant = async (tx, uid, time, limitKind) => {
    requireValue(Boolean(uid), 'Forum access is unavailable.', 403);
    const userRef = db.doc(`users/${uid}`);
    const limitRef = limitKind ? db.doc(`rate_limits/${uid}`) : null;
    const [userSnap, limitSnap] = limitRef ? await tx.getAll(userRef, limitRef) : [await tx.get(userRef), null];
    requireValue(userSnap.exists, 'Complete sign-in before using the forum.', 403);
    const profile = userSnap.data();
    requireValue(profile.isBlockedIndefinitely !== true &&
      (!profile.blockedUntil || profile.blockedUntil <= time),
    'Your forum participation is currently restricted.', 403);
    let commitLimit = () => {};
    if (limitKind) {
      const current = limitSnap.data() || {};
      const bucket = current[limitKind] || { windowStart: time, count: 0 };
      const freshWindow = !Number.isFinite(bucket.windowStart) || time - bucket.windowStart >= RATE_WINDOW_MS;
      const nextCount = freshWindow ? 1 : bucket.count + 1;
      requireValue(nextCount <= RATE_LIMITS[limitKind], 'You are posting too quickly. Please wait a few minutes.', 429);
      commitLimit = () => tx.set(limitRef, {
        [limitKind]: { windowStart: freshWindow ? time : bucket.windowStart, count: nextCount },
      }, { merge: true });
    }
    return { profile, tag: profile.tag || userTagForUid(uid), commitLimit };
  };

  const isAuthor = (data, identity) =>
    data.authorUid === identity.uid ||
    (!data.authorUid && data.authorEmail && identity.email &&
      data.authorEmail.toLowerCase() === identity.email.toLowerCase());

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
  const deletion = createDeletionRequests({ db, auth, appleTokens, now });
  app.post('/account/deletion-request', route(async (req, res) => {
    requireValue(deletionWorkerEnabled, 'Account deletion is temporarily unavailable. Please try again later.', 503);
    requireValue(req.body.confirm === true, 'Confirm deletion before continuing.');
    res.json(await deletion.schedule(req.identity, { appleAuthorizationCode: req.body.appleAuthorizationCode }));
  }));
  app.post('/account/delete', route(async () => {
    throw new AppError(409, 'Update the app before requesting account deletion.');
  }));
  app.post('/account/session', route(async (req, res) => {
    const result = await deletion.onSignIn(req.identity);
    const userRef = db.doc(`users/${req.uid}`);
    const time = now();
    const saved = await db.runTransaction(async tx => {
      const snap = await tx.get(userRef);
      const existing = snap.exists ? snap.data() : null;
      const email = req.identity.email ? req.identity.email.toLowerCase() : null;
      const tag = existing?.tag || userTagForUid(req.uid);
      const displayName = existing?.displayName ? safeName(existing.displayName) : safeName(req.identity.name);
      tx.set(userRef, {
        uid: req.uid,
        ...(email ? { email } : {}),
        displayName,
        tag,
        photoURL: req.identity.picture ?? existing?.photoURL ?? null,
        ...(!snap.exists ? { role: 'user' } : {}),
        updatedAt: new Date(time).toISOString(),
      }, { merge: true });
      return { tag, displayName };
    });
    res.json({ ...result, ...saved });
  }));
  app.get('/account/profile', route(async (req, res) => {
    const snap = await db.doc(`users/${req.uid}`).get();
    const data = snap.exists ? snap.data() : null;
    res.json({
      uid: req.uid,
      displayName: data?.displayName ? safeName(data.displayName) : safeName(req.identity.name),
      tag: data?.tag || userTagForUid(req.uid),
      termsAcceptedAt: data?.termsAcceptedAt || null,
    });
  }));
  const updateProfileName = route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Reviewer accounts cannot change profile name.', 403);
    const hasName = req.body.displayName !== undefined;
    const acceptTerms = req.body.acceptTerms === true;
    requireValue(hasName || acceptTerms, 'Specify profile updates.');
    const displayName = hasName ? validateDisplayName(req.body.displayName) : null;
    const userRef = db.doc(`users/${req.uid}`);
    const time = now();
    const result = await db.runTransaction(async tx => {
      const snap = await tx.get(userRef);
      const existing = snap.exists ? snap.data() : null;
      if (hasName) {
        const last = existing?.nameChangedAt;
        const lastMs = typeof last === 'number' ? last : (typeof last === 'string' ? Date.parse(last) : NaN);
        if (Number.isFinite(lastMs) && time - lastMs < NAME_COOLDOWN_MS) {
          const retryAt = new Date(lastMs + NAME_COOLDOWN_MS).toISOString().replace('T', ' ').slice(0, 16);
          throw new AppError(429, `You can change your display name once per day. Try again after ${retryAt} UTC.`);
        }
      }
      const isFirstSet = !existing?.displayName || existing.displayName === 'Active Student';
      const email = req.identity.email ? req.identity.email.toLowerCase() : null;
      const userTag = existing?.tag || userTagForUid(req.uid);
      const termsAcceptedAt = acceptTerms
        ? (existing?.termsAcceptedAt || new Date(time).toISOString())
        : (existing?.termsAcceptedAt || null);
      tx.set(userRef, {
        uid: req.uid,
        ...(hasName ? { displayName } : !snap.exists ? { displayName: safeName(req.identity.name) } : {}),
        tag: userTag,
        ...(email ? { email } : {}),
        photoURL: req.identity.picture ?? existing?.photoURL ?? null,
        ...(!snap.exists ? { role: 'user' } : {}),
        ...(hasName && !isFirstSet ? { nameChangedAt: new Date(time).toISOString() } : {}),
        ...(termsAcceptedAt ? { termsAcceptedAt } : {}),
        updatedAt: new Date(time).toISOString(),
      }, { merge: true });
      return {
        tag: userTag,
        displayName: hasName ? displayName : (existing?.displayName ? safeName(existing.displayName) : safeName(req.identity.name)),
        termsAcceptedAt,
      };
    });
    if (hasName) {
      await auth.updateUser(req.uid, { displayName }).catch(e => {
        logger.warn?.('Failed to sync displayName to Firebase Auth', { uid: req.uid, error: e?.message || e });
      });
    }
    res.json({ ok: true, ...result });
  });
  app.post('/account/profile', updateProfileName);
  app.put('/account/profile', updateProfileName);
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
      requireValue(data.pricePaise === 0, 'Store purchases are required for this course.', 409);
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
    const modules = normalizeChapters(course.modules);
    const module = modules.find(m => m.id === id(req.params.moduleId));
    requireValue(module, 'This lesson is no longer available.', 404);
    requireValue(hasChapterAccess(module, enrollment, now()), 'Purchase a course pass to unlock this chapter.', 403);
    const expiry = module.isFree
      ? Math.max(Date.parse(enrollment?.expiresAt) || 0, now() + 5 * 60000)
      : Date.parse(enrollment.expiresAt);
    const kind = req.query.kind || 'video';
    requireValue(['video', 'pdf'].includes(kind), 'Choose a video or PDF.');
    const video = kind === 'video' && module.videoUrl ? await signMedia(module.videoUrl, expiry) : null;
    const pdf = kind === 'pdf' && module.pdfUrl ? await signMedia(module.pdfUrl, expiry) : null;
    const validUntil = Math.min(...[video, pdf].filter(Boolean).map(m => Date.parse(m.expiresAt)));
    requireValue(Number.isFinite(validUntil), 'There are no files for this lesson yet.', 404);
    res.json({
      videoUrl: video?.url || null,
      pdfUrl: pdf?.url || null,
      mediaVersion: kind === 'pdf' ? mediaVersionForChapter(module.pdfUrl, course.updatedAt) : null,
      isFree: Boolean(module.isFree),
      accessExpiresAt: enrollment?.expiresAt || null,
      validUntil: new Date(validUntil).toISOString(),
      expiresInSeconds: Math.max(0, Math.floor((validUntil - now()) / 1000)),
      serverNow: new Date(now()).toISOString(),
    });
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
      const modules = course.exists ? normalizeChapters(course.data().modules) : [];
      const target = modules.find(m => m.id === moduleId);
      requireValue(target, 'Lesson not found.', 404);
      requireValue(hasChapterAccess(target, access, now()), 'Your course access has expired.', 403);
      const allowed = new Set(modules.map(m => m.id));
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

  app.get('/forum/posts', route(async (req, res) => {
    const hasQuery = typeof req.query.q === 'string';
    const q = hasQuery ? req.query.q.trim().toLowerCase() : '';
    if (hasQuery && q.length < 3) return res.json({ items: [] });
    if (q) {
      const time = now();
      const limitRef = db.doc(`rate_limits/${req.uid}`);
      await db.runTransaction(async tx => {
        const limitSnap = await tx.get(limitRef);
        const current = limitSnap.data() || {};
        const bucket = current.search || { windowStart: time, count: 0 };
        const freshWindow = !Number.isFinite(bucket.windowStart) || time - bucket.windowStart >= RATE_WINDOW_MS;
        const nextCount = freshWindow ? 1 : bucket.count + 1;
        requireValue(nextCount <= RATE_LIMITS.search, 'Too many searches. Please wait a few minutes.', 429);
        tx.set(limitRef, {
          search: { windowStart: freshWindow ? time : bucket.windowStart, count: nextCount },
        }, { merge: true });
      });
    }
    const snapshot = await db.collection('forum_posts').orderBy('createdAt', 'desc').limit(q ? 100 : 20).get();
    const items = snapshot.docs
      .map(d => {
        const data = d.data();
        const official = data.official === true;
        return {
          id: d.id,
          ...data,
          username: official ? 'Orange Elixirs' : safeName(data.username),
          authorTag: official ? null : (data.authorTag || (data.authorUid ? userTagForUid(data.authorUid) : null)),
        };
      })
      .filter(p => p.deleted !== true && p.hidden !== true && (!q || `${p.title || ''} ${p.username || ''}`.toLowerCase().includes(q)))
      .slice(0, 50);
    res.json({ items });
  }));

  app.post('/forum/posts', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Forum posting is unavailable for reviewer accounts.', 403);
    const title = text(req.body.title, 'Title', 160);
    const body = text(req.body.body, 'Message', 6000);
    requireValue(!isBannedText(title + ' ' + body), 'Please revise the language in your post before submitting.');
    const ref = db.collection('forum_posts').doc();
    const time = now();
    await db.runTransaction(async tx => {
      const { profile, tag, commitLimit } = await readForumParticipant(tx, req.uid, time, 'post');
      commitLimit();
      if (req.body.termsAccepted === true && !profile.termsAcceptedAt) {
        tx.set(db.doc(`users/${req.uid}`), { termsAcceptedAt: new Date(time).toISOString() }, { merge: true });
      }
      tx.create(ref, {
        authorUid: req.uid,
        username: safeName(profile.displayName || req.identity.name),
        authorTag: tag,
        photoURL: profile.photoURL ?? req.identity.picture ?? null,
        title,
        preview: body,
        time: 'Just now',
        likes: 0,
        comments: 0,
        deleted: false,
        createdAt: new Date(time).toISOString(),
      });
    });
    res.status(201).json({ id: ref.id });
  }));

  app.put('/forum/posts/:postId', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Forum editing is unavailable for reviewer accounts.', 403);
    const postId = id(req.params.postId);
    const title = text(req.body.title, 'Title', 160);
    const body = text(req.body.body, 'Message', 6000);
    requireValue(!isBannedText(title + ' ' + body), 'Please revise the language in your post before submitting.');
    const time = now();
    await db.runTransaction(async tx => {
      await readForumParticipant(tx, req.uid, time);
      const ref = db.doc(`forum_posts/${postId}`);
      const snap = await tx.get(ref);
      requireValue(snap.exists && snap.data().deleted !== true, 'Discussion not found.', 404);
      requireValue(snap.data().official !== true && isAuthor(snap.data(), req.identity), 'You can edit only your own post.', 403);
      tx.update(ref, { title, preview: body, time: 'Just now (Edited)', updatedAt: new Date(time).toISOString() });
    });
    res.json({ ok: true });
  }));

  app.delete('/forum/posts/:postId', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Forum deletion is unavailable for reviewer accounts.', 403);
    const postId = id(req.params.postId);
    const time = now();
    await db.runTransaction(async tx => {
      const ref = db.doc(`forum_posts/${postId}`);
      const snap = await tx.get(ref);
      requireValue(snap.exists && snap.data().deleted !== true, 'Discussion not found.', 404);
      requireValue(snap.data().official !== true && isAuthor(snap.data(), req.identity), 'You can delete only your own post.', 403);
      tx.update(ref, { deleted: true, title: '[deleted]', preview: '', deletedAt: new Date(time).toISOString() });
    });
    res.json({ ok: true });
  }));

  app.post('/forum/posts/:postId/like', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Forum reactions are unavailable for reviewer accounts.', 403);
    const postId = id(req.params.postId);
    const time = now();
    const result = await db.runTransaction(async tx => {
      const { commitLimit } = await readForumParticipant(tx, req.uid, time, 'like');
      const postRef = db.doc(`forum_posts/${postId}`);
      const likeRef = postRef.collection('likes').doc(req.uid);
      const [postSnap, likeSnap] = await tx.getAll(postRef, likeRef);
      requireValue(postSnap.exists && postSnap.data().deleted !== true, 'Discussion not found.', 404);
      commitLimit();
      const currentLikes = Number.isFinite(postSnap.data().likes) ? postSnap.data().likes : 0;
      if (likeSnap.exists) {
        const likes = Math.max(0, currentLikes - 1);
        tx.delete(likeRef);
        tx.update(postRef, { likes });
        return { liked: false, likes };
      }
      const likes = currentLikes + 1;
      tx.create(likeRef, { uid: req.uid, createdAt: new Date(time).toISOString() });
      tx.update(postRef, { likes });
      return { liked: true, likes };
    });
    res.json(result);
  }));

  app.post('/forum/posts/:postId/comments', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Forum replies are unavailable for reviewer accounts.', 403);
    const postId = id(req.params.postId);
    const body = text(req.body.text, 'Reply', 6000);
    requireValue(!isBannedText(body), 'Please keep your response respectful and appropriate.');
    const parentId = req.body.parentId ? id(req.body.parentId) : null;
    const commentRef = db.collection(`forum_posts/${postId}/comments`).doc();
    const time = now();
    await db.runTransaction(async tx => {
      const { profile, tag, commitLimit } = await readForumParticipant(tx, req.uid, time, 'comment');
      const postRef = db.doc(`forum_posts/${postId}`);
      const parentRef = parentId ? postRef.collection('comments').doc(parentId) : null;
      const [postSnap, parentSnap] = parentRef ? await tx.getAll(postRef, parentRef) : [await tx.get(postRef), null];
      requireValue(postSnap.exists && postSnap.data().deleted !== true, 'Discussion not found.', 404);
      let replyToUsername = null;
      let replyToTag = null;
      if (parentRef) {
        requireValue(parentSnap.exists, 'Parent reply not found.', 404);
        const parentData = parentSnap.data();
        replyToUsername = parentData.official ? 'Orange Elixirs' : safeName(parentData.username);
        replyToTag = parentData.official ? null : (parentData.authorTag || (parentData.authorUid ? userTagForUid(parentData.authorUid) : null));
      }
      commitLimit();
      tx.create(commentRef, {
        authorUid: req.uid,
        username: safeName(profile.displayName || req.identity.name),
        authorTag: tag,
        photoURL: profile.photoURL ?? req.identity.picture ?? null,
        text: body,
        likes: 0,
        deleted: false,
        createdAt: new Date(time).toISOString(),
        ...(parentId ? { parentId, replyToUsername, ...(replyToTag ? { replyToTag } : {}) } : {}),
      });
    });
    res.status(201).json({ id: commentRef.id });
  }));

  app.delete('/forum/posts/:postId/comments/:commentId', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Forum deletion is unavailable for reviewer accounts.', 403);
    const postId = id(req.params.postId);
    const commentId = id(req.params.commentId);
    const time = now();
    await db.runTransaction(async tx => {
      const postRef = db.doc(`forum_posts/${postId}`);
      const commentRef = postRef.collection('comments').doc(commentId);
      const [postSnap, commentSnap] = await tx.getAll(postRef, commentRef);
      requireValue(commentSnap.exists && commentSnap.data().deleted !== true, 'Reply not found.', 404);
      requireValue(commentSnap.data().official !== true && isAuthor(commentSnap.data(), req.identity), 'You can delete only your own reply.', 403);
      tx.update(commentRef, { text: '[deleted]', deleted: true, deletedAt: new Date(time).toISOString() });
      if (postSnap.exists) {
        tx.update(postRef, { comments: Math.max(0, (postSnap.data().comments || 0) - 1) });
      }
    });
    res.json({ ok: true });
  }));

  app.post('/forum/posts/:postId/comments/:commentId/like', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Forum reactions are unavailable for reviewer accounts.', 403);
    const postId = id(req.params.postId);
    const commentId = id(req.params.commentId);
    const time = now();
    const result = await db.runTransaction(async tx => {
      const { commitLimit } = await readForumParticipant(tx, req.uid, time, 'like');
      const commentRef = db.doc(`forum_posts/${postId}/comments/${commentId}`);
      const likeRef = commentRef.collection('likes').doc(req.uid);
      const [commentSnap, likeSnap] = await tx.getAll(commentRef, likeRef);
      requireValue(commentSnap.exists && commentSnap.data().deleted !== true, 'Reply not found.', 404);
      commitLimit();
      const currentLikes = Number.isFinite(commentSnap.data().likes) ? commentSnap.data().likes : 0;
      if (likeSnap.exists) {
        const likes = Math.max(0, currentLikes - 1);
        tx.delete(likeRef);
        tx.update(commentRef, { likes });
        return { liked: false, likes };
      }
      const likes = currentLikes + 1;
      tx.create(likeRef, { uid: req.uid, createdAt: new Date(time).toISOString() });
      tx.update(commentRef, { likes });
      return { liked: true, likes };
    });
    res.json(result);
  }));

  app.post('/reports', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Reporting is unavailable for reviewer accounts.', 403);
    const type = req.body.type;
    requireValue(['post', 'reply'].includes(type), 'Invalid report type.');
    const postId = id(req.body.postId);
    const targetId = type === 'post' ? postId : id(req.body.targetId);
    const reason = text(req.body.reason, 'Reason', 1500);
    const reportRef = db.collection('reports').doc();
    const time = now();
    await db.runTransaction(async tx => {
      const { commitLimit } = await readForumParticipant(tx, req.uid, time, 'report');
      const targetRef = type === 'post'
        ? db.doc(`forum_posts/${postId}`)
        : db.doc(`forum_posts/${postId}/comments/${targetId}`);
      const targetSnap = await tx.get(targetRef);
      requireValue(targetSnap.exists, 'The reported content no longer exists.', 404);
      const target = targetSnap.data();
      const content = type === 'post'
        ? `${target.title || ''}: ${target.preview || ''}`
        : (target.text || target.content || '');
      commitLimit();
      tx.create(reportRef, {
        type,
        targetId,
        postId,
        reportedUserUid: target.authorUid || null,
        reportedUsername: target.official ? 'Orange Elixirs' : safeName(target.username),
        ...(target.official ? {} : { reportedUserTag: target.authorTag || (target.authorUid ? userTagForUid(target.authorUid) : null) }),
        content: content.slice(0, 2000),
        reason,
        reporterUid: req.uid,
        status: 'open',
        createdAt: new Date(time).toISOString(),
      });
    });
    res.status(201).json({ id: reportRef.id });
  }));

  app.use((req, res) => res.status(404).json({ error: 'This operation is unavailable.' }));
  app.use((error, req, res, next) => {
    if (!error.status || error.status >= 500) logger.error('Student API error', { requestId: randomUUID(), message: error.message });
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not load your learning account. Please try again.' });
  });
  return app;
}
