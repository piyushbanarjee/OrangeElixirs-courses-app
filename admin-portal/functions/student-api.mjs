import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { applyTesterGrant, testerEmail, testerGrantRef } from './tester-grants.mjs';
import { AppError, requireValue, id, validateDisplayName, userTagForUid, APP_CONTENT_KEYS, LEGAL_DOC_TYPES } from './domain.mjs';
import { createDeletionRequests } from './account-deletion.mjs';
import { accessState, courseMetadata, hasChapterAccess, mediaVersionForChapter, normalizeChapters } from './course-access.mjs';

const DAY_MS = 86400000;
const NAME_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const safeName = n => {
  try {
    return validateDisplayName(n);
  } catch {
    return 'Active Student';
  }
};

function mapRevenueCatStore(value) {
  const raw = String(value || '').toUpperCase();
  if (raw === 'APP_STORE' || raw === 'MAC_APP_STORE') return 'APP_STORE';
  if (raw === 'PLAY_STORE') return 'PLAY_STORE';
  if (raw === 'TEST_STORE') return 'TEST_STORE';
  return raw || 'APP_STORE';
}

export function createStudentApi({
  db,
  auth,
  signMedia,
  chapterCourseId,
  deletionWorkerEnabled = true,
  appleTokens,
  appCheck = null,
  enforceAppCheck = false,
  revenueCatApiKey = '',
  revenueCatEntitlementId = '',
  storeProducts = {},
  fetchRevenueCatSubscriber = null,
  hotDocCacheTtlMs = 60000,
  now = Date.now,
  logger = console,
}) {
  const resolveApiKey = () => (typeof revenueCatApiKey === 'function' ? revenueCatApiKey() : revenueCatApiKey);
  const resolveEntitlementId = () => (typeof revenueCatEntitlementId === 'function' ? revenueCatEntitlementId() : revenueCatEntitlementId);
  const resolveProducts = () => (typeof storeProducts === 'function' ? storeProducts() : storeProducts) || {};
  const loadRevenueCatSubscriber = fetchRevenueCatSubscriber || (async (targetUid) => {
    const apiKey = resolveApiKey();
    if (!apiKey) return null;
    const response = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(targetUid)}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    });
    if (response.status === 404) return { subscriber: null };
    if (!response.ok) throw new AppError(502, 'Could not verify purchases with the store. Please try again.');
    return response.json();
  });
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

  const hotDocCache = new Map();
  const getHotDoc = async path => {
    if (hotDocCacheTtlMs <= 0) return db.doc(path).get();
    const time = now();
    const cached = hotDocCache.get(path);
    if (cached && time - cached.savedAt < hotDocCacheTtlMs) return cached.snap;
    const snap = await db.doc(path).get();
    hotDocCache.set(path, { snap, savedAt: time });
    return snap;
  };

  const loadCourse = async (uid, courseId, grant, email) => {
    requireValue(!chapterCourseId || courseId === chapterCourseId, 'This course is unavailable.', 404);
    const [course, enrollment] = await Promise.all([getHotDoc(`courses/${id(courseId)}`), enrollmentRef(uid, courseId).get()]);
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
  const parsePendingUntil = value => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  };
  const resolveAccountEntitlement = async (uid, time, userData, grant, email) => {
    if (grant) return 'active';
    const targetCourseId = chapterCourseId || 'orange-elixirs-course';
    const enrollmentSnap = await enrollmentRef(uid, targetCourseId).get();
    let enrollment = enrollmentSnap.exists ? enrollmentSnap.data() : null;
    if (!enrollment) {
      const anyEnrollment = await db.collection(`users/${uid}/enrollments`).limit(1).get();
      if (!anyEnrollment.empty) enrollment = anyEnrollment.docs[0].data();
    }
    const tester = testerEmail(email);
    const invitation = chapterCourseId && tester ? (await testerGrantRef(db, tester).get()).data() : null;
    const resolved = applyTesterGrant(enrollment, invitation, targetCourseId, time);
    const state = accessState(resolved, time);
    if (state === 'active') return 'active';
    if (parsePendingUntil(userData?.pendingUntil) > time) return 'pending';
    if (state === 'expired' || state === 'revoked' || state === 'unavailable') return 'lapsed';
    return 'none';
  };
  app.post('/account/session', route(async (req, res) => {
    if (!req.reviewGrant) {
      const consentSnap = await db.doc(`users/${req.uid}/consents/account`).get();
      requireValue(consentSnap.exists, 'Accept the Terms and Privacy Policy before signing in.', 403);
    }
    const result = await deletion.onSignIn(req.identity);
    const userRef = db.doc(`users/${req.uid}`);
    const time = now();
    const saved = await db.runTransaction(async tx => {
      const snap = await tx.get(userRef);
      const existing = snap.exists ? snap.data() : null;
      const email = req.identity.email ? req.identity.email.toLowerCase() : null;
      const tag = existing?.tag || userTagForUid(req.uid);
      const displayName = existing?.displayName ? safeName(existing.displayName) : safeName(req.identity.name);
      const photoURL = req.identity.picture ?? existing?.photoURL ?? null;
      const unchanged =
        snap.exists &&
        existing.uid === req.uid &&
        (existing.email ?? null) === email &&
        existing.displayName === displayName &&
        existing.tag === tag &&
        (existing.photoURL ?? null) === photoURL &&
        Boolean(existing.createdAt);
      if (!unchanged) {
        tx.set(userRef, {
          uid: req.uid,
          ...(email ? { email } : {}),
          displayName,
          tag,
          photoURL,
          ...(!snap.exists ? { role: 'user' } : {}),
          ...(!existing?.createdAt ? { createdAt: new Date(time).toISOString() } : {}),
          updatedAt: new Date(time).toISOString(),
        }, { merge: true });
      }
      return { tag, displayName, profileWritten: !unchanged, userData: existing };
    });
    const entitlement = await resolveAccountEntitlement(req.uid, time, saved.userData, req.reviewGrant, req.identity.email);
    res.json({ ...result, tag: saved.tag, displayName: saved.displayName, profileWritten: saved.profileWritten, entitlement });
  }));
  app.post('/account/pending', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Reviewer accounts do not use checkout.', 403);
    const time = now();
    const pendingUntil = new Date(time + 7 * DAY_MS).toISOString();
    await db.doc(`users/${req.uid}`).set({
      uid: req.uid,
      pendingUntil,
      updatedAt: new Date(time).toISOString(),
    }, { merge: true });
    res.json({ ok: true, pendingUntil });
  }));
  app.post('/account/discard', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Reviewer accounts cannot be discarded.', 403);
    const time = now();
    const userRef = db.doc(`users/${req.uid}`);
    const [userSnap, purchaseSnap, enrollmentSnap] = await Promise.all([
      userRef.get(),
      db.collection(`users/${req.uid}/purchases`).limit(1).get(),
      db.collection(`users/${req.uid}/enrollments`).limit(1).get(),
    ]);
    const userData = userSnap.exists ? userSnap.data() : null;
    requireValue(parsePendingUntil(userData?.pendingUntil) <= time, 'Cannot discard account while a purchase is pending.', 409);
    requireValue(purchaseSnap.empty, 'Cannot discard account with purchase records.', 409);
    requireValue(enrollmentSnap.empty, 'Cannot discard account with enrollment records.', 409);
    await db.recursiveDelete(userRef);
    await db.doc(`sandbox_testers/${req.uid}`).delete().catch(() => {});
    if (typeof auth?.deleteUser === 'function') {
      try {
        await auth.deleteUser(req.uid);
      } catch (error) {
        if (error.code !== 'auth/user-not-found') throw error;
      }
    }
    res.json({ ok: true, discarded: true });
  }));
  app.get('/account/profile', route(async (req, res) => {
    const snap = await db.doc(`users/${req.uid}`).get();
    const data = snap.exists ? snap.data() : null;
    res.json({
      uid: req.uid,
      displayName: data?.displayName ? safeName(data.displayName) : safeName(req.identity.name),
      tag: data?.tag || userTagForUid(req.uid),
    });
  }));
  const updateProfileName = route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Reviewer accounts cannot change profile name.', 403);
    const displayName = validateDisplayName(req.body.displayName);
    const userRef = db.doc(`users/${req.uid}`);
    const time = now();
    const result = await db.runTransaction(async tx => {
      const snap = await tx.get(userRef);
      const existing = snap.exists ? snap.data() : null;
      const last = existing?.nameChangedAt;
      const lastMs = typeof last === 'number' ? last : (typeof last === 'string' ? Date.parse(last) : NaN);
      if (Number.isFinite(lastMs) && time - lastMs < NAME_COOLDOWN_MS) {
        const retryAt = new Date(lastMs + NAME_COOLDOWN_MS).toISOString().replace('T', ' ').slice(0, 16);
        throw new AppError(429, `You can change your display name once per day. Try again after ${retryAt} UTC.`);
      }
      const isFirstSet = !existing?.displayName || existing.displayName === 'Active Student';
      const email = req.identity.email ? req.identity.email.toLowerCase() : null;
      const userTag = existing?.tag || userTagForUid(req.uid);
      tx.set(userRef, {
        uid: req.uid,
        displayName,
        tag: userTag,
        ...(email ? { email } : {}),
        photoURL: req.identity.picture ?? existing?.photoURL ?? null,
        ...(!snap.exists ? { role: 'user' } : {}),
        ...(!isFirstSet ? { nameChangedAt: new Date(time).toISOString() } : {}),
        updatedAt: new Date(time).toISOString(),
      }, { merge: true });
      return {
        tag: userTag,
        displayName,
      };
    });
    await auth.updateUser(req.uid, { displayName }).catch(e => {
      logger.warn?.('Failed to sync displayName to Firebase Auth', { uid: req.uid, error: e?.message || e });
    });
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
      mediaVersion: kind === 'pdf' ? mediaVersionForChapter(module.pdfUrl) : null,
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
        purchasedAt: p.purchasedAt, expiresAt: p.expiresAt, accessDays: p.accessDays, status: p.status, source: p.source, orderId: p.orderId || null,
        ...(typeof p.autoRenewing === 'boolean' ? { autoRenewing: p.autoRenewing } : {}) };
    }), next, serverNow: new Date(now()).toISOString() });
  }));

  app.post('/purchases/sync', route(async (req, res) => {
    requireValue(!req.reviewGrant, 'Purchases are unavailable for reviewer accounts.', 403);
    const targetCourseId = chapterCourseId || (typeof req.body?.courseId === 'string' ? id(req.body.courseId) : '');
    requireValue(targetCourseId, 'Course is not configured for store purchases.', 400);

    const time = now();
    const payload = await loadRevenueCatSubscriber(req.uid);
    const subscriber = payload?.subscriber || null;
    const configuredProducts = Object.values(resolveProducts()).filter(Boolean);
    const targetEntitlement = resolveEntitlementId();

    if (subscriber) {
      const entitlements = subscriber.entitlements || {};
      const subscriptions = subscriber.subscriptions || {};
      const nonSubscriptions = subscriber.non_subscriptions || {};
      const candidateEntries = Object.entries(entitlements)
        .filter(([key, entry]) => {
          if (!entry || typeof entry !== 'object') return false;
          if (targetEntitlement && key !== targetEntitlement) return false;
          const expMs = entry.expires_date ? Date.parse(entry.expires_date) : Infinity;
          if (!Number.isFinite(expMs) || expMs <= time) return false;
          if (configuredProducts.length > 0 && !configuredProducts.includes(entry.product_identifier)) return false;
          return true;
        })
        .sort(([, a], [, b]) => {
          const aExp = a.expires_date ? Date.parse(a.expires_date) : Number.MAX_SAFE_INTEGER;
          const bExp = b.expires_date ? Date.parse(b.expires_date) : Number.MAX_SAFE_INTEGER;
          return bExp - aExp;
        });

      const activeEntry = candidateEntries[0]?.[1] || null;
      if (activeEntry) {
        const productId = activeEntry.product_identifier;
        const subscriptionRecord = subscriptions[productId] || null;
        const nonSubRecord = Array.isArray(nonSubscriptions[productId]) ? nonSubscriptions[productId].at(-1) : null;
        const sub = subscriptionRecord || nonSubRecord || {};
        const store = mapRevenueCatStore(sub.store);
        const environment = sub.is_sandbox === true ? 'SANDBOX' : 'PRODUCTION';
        const autoRenewing = subscriptionRecord
          ? !(typeof sub.unsubscribe_detected_at === 'string' && sub.unsubscribe_detected_at.length > 0)
          : false;
        const billingIssue = Boolean(sub.billing_issues_detected_at);
        if (!(store === 'TEST_STORE' && environment !== 'SANDBOX')) {
          const purchaseTime = Date.parse(sub.purchase_date || activeEntry.purchase_date) || time;
          const transactionId = String(sub.store_transaction_id || sub.original_transaction_id || `${productId}:${sub.purchase_date || activeEntry.purchase_date || purchaseTime}`);
          const purchaseId = createHash('sha256').update([environment, store, transactionId].join(':')).digest('hex');
          const receiptRef = db.doc(`store_transactions/${purchaseId}`);
          const historyRef = db.doc(`users/${req.uid}/purchases/${purchaseId}`);
          const accessRef = enrollmentRef(req.uid, targetCourseId);
          const courseRef = db.doc(`courses/${targetCourseId}`);
          const testerRef = db.doc(`sandbox_testers/${req.uid}`);

          await db.runTransaction(async tx => {
            const [receiptSnap, enrollmentSnap, courseSnap, testerSnap] = await tx.getAll(receiptRef, accessRef, courseRef, testerRef);
            if (!courseSnap.exists) throw new AppError(404, 'Course not found.');
            const unlistedAppStoreSandbox = environment === 'SANDBOX' && !testerSnap.exists && store === 'APP_STORE';
            if (environment === 'SANDBOX' && !testerSnap.exists && !unlistedAppStoreSandbox) return;
            if (receiptSnap.exists && (receiptSnap.data().uid !== req.uid || receiptSnap.data().status === 'refunded')) return;

            const accessDays = unlistedAppStoreSandbox ? 1 : (courseSnap.data().accessDays || 30);
            const candidateExpiries = [sub.expires_date, sub.grace_period_expires_date, activeEntry.expires_date]
              .map(val => (val ? Date.parse(val) : NaN))
              .filter(ms => Number.isFinite(ms) && ms > purchaseTime);
            const explicitExpiryMs = candidateExpiries.length ? Math.max(...candidateExpiries) : NaN;
            const expiryMs = unlistedAppStoreSandbox
              ? (Number.isFinite(explicitExpiryMs) ? Math.min(explicitExpiryMs, purchaseTime + DAY_MS) : purchaseTime + DAY_MS)
              : (Number.isFinite(explicitExpiryMs) ? explicitExpiryMs : purchaseTime + accessDays * DAY_MS);
            if (expiryMs <= time) return;

            const purchasedAt = new Date(purchaseTime).toISOString();
            const expiresAt = new Date(expiryMs).toISOString();
            const record = {
              courseId: targetCourseId,
              courseTitle: courseSnap.data().title,
              purchasedAt,
              expiresAt,
              accessDays,
              source: store,
              status: 'completed',
              environment,
              explicitExpiry: unlistedAppStoreSandbox || Number.isFinite(explicitExpiryMs),
              autoRenewing,
              pricePaise: null,
              currency: null,
            };
            const txSummary = {
              uid: req.uid,
              courseId: targetCourseId,
              source: store,
              type: 'SYNC',
              environment,
              pricePaise: null,
              currency: null,
              status: 'completed',
              updatedAt: new Date(time).toISOString(),
            };
            if (!receiptSnap.exists) {
              tx.create(receiptRef, { ...txSummary, createdAt: txSummary.updatedAt });
              tx.create(historyRef, record);
            } else {
              tx.set(receiptRef, txSummary, { merge: true });
              tx.set(historyRef, record, { merge: true });
            }
            const existing = enrollmentSnap.data();
            const existingAutoRenew = typeof existing?.autoRenewing === 'boolean' ? existing.autoRenewing : existing?.autoRenew;
            if (
              existing?.status !== 'active' ||
              (Date.parse(existing.expiresAt) || 0) < expiryMs ||
              existingAutoRenew !== autoRenewing ||
              Boolean(existing?.billingIssue) !== billingIssue
            ) {
              tx.set(accessRef, {
                ...record,
                purchaseId,
                status: 'active',
                billingIssue,
                ...(sub.grace_period_expires_date ? { gracePeriodExpiresAt: sub.grace_period_expires_date } : {}),
                autoRenewing,
                autoRenew: autoRenewing,
              });
            }
          });
        }
      }
    }

    const { course, enrollment } = await loadCourse(req.uid, targetCourseId, null, req.identity.email);
    const courseMeta = courseMetadata(targetCourseId, course, enrollment, now());
    res.json({
      synced: payload !== null,
      active: courseMeta.access.state === 'active',
      course: courseMeta,
      serverNow: new Date(now()).toISOString(),
    });
  }));

  app.get('/content/bundle', route(async (req, res) => {
    const [contentSnaps, announcementsSnap, legalSnaps] = await Promise.all([
      Promise.all(APP_CONTENT_KEYS.map(key => getHotDoc(`app_content/${key}`))),
      db.collection('announcements').where('status', '==', 'published').orderBy('publishedAt', 'desc').limit(20).get(),
      Promise.all(LEGAL_DOC_TYPES.map(type => getHotDoc(`legal_docs/${type}`))),
    ]);
    const content = {};
    APP_CONTENT_KEYS.forEach((key, index) => {
      const snap = contentSnaps[index];
      const data = snap.exists ? snap.data() : null;
      if (data?.status === 'published') {
        content[key] = { title: data.title || '', body: data.body || '', revision: data.revision || 0, publishedAt: data.publishedAt || null };
      }
    });
    const announcements = announcementsSnap.docs.map(d => {
      const a = d.data();
      return {
        id: d.id,
        title: a.title || '',
        body: a.body || '',
        publishedAt: a.publishedAt || null,
        ...(a.legalType ? { legalType: a.legalType, legalVersion: a.legalVersion } : {}),
      };
    });
    const legal = {};
    LEGAL_DOC_TYPES.forEach((type, index) => {
      const snap = legalSnaps[index];
      const data = snap.exists ? snap.data() : null;
      if (data?.latestVersion > 0) {
        legal[type] = { version: data.latestVersion, title: data.draftTitle || type, publishedAt: data.publishedAt || data.updatedAt || null };
      }
    });
    const payload = { content, announcements, legal };
    const etag = `"${createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32)}"`;
    res.set('ETag', etag);
    if (req.get('if-none-match') === etag) return res.sendStatus(304);
    res.json(payload);
  }));

  app.get('/legal/status', route(async (req, res) => {
    const [legalSnaps, consentSnaps] = await Promise.all([
      Promise.all(LEGAL_DOC_TYPES.map(type => getHotDoc(`legal_docs/${type}`))),
      Promise.all(LEGAL_DOC_TYPES.map(type => db.doc(`users/${req.uid}/consents/${type}`).get())),
    ]);
    const latestVersions = legalSnaps.map(snap => (snap.exists ? snap.data()?.latestVersion || 0 : 0));
    const versionSnaps = await Promise.all(
      LEGAL_DOC_TYPES.map((type, index) => (
        latestVersions[index] > 0
          ? getHotDoc(`legal_docs/${type}/versions/${latestVersions[index]}`)
          : Promise.resolve(null)
      )),
    );
    const items = LEGAL_DOC_TYPES.map((type, index) => {
      const docData = legalSnaps[index].exists ? legalSnaps[index].data() : {};
      const versionData = versionSnaps[index]?.exists ? versionSnaps[index].data() : {};
      const consentData = consentSnaps[index].exists ? consentSnaps[index].data() : null;
      const latestVersion = latestVersions[index];
      const acceptedVersion = consentData?.version || 0;
      const material = versionData.material === true;
      return {
        type,
        latestVersion,
        acceptedVersion,
        acceptedAt: consentData?.acceptedAt || null,
        material,
        title: versionData.title || docData.draftTitle || type,
        changeSummary: versionData.changeSummary || '',
        effectiveAt: versionData.effectiveAt || versionData.publishedAt || null,
        needsAcceptance: latestVersion > 0 && acceptedVersion < latestVersion && material,
      };
    });
    res.json({ items });
  }));

  app.post('/legal/accept', route(async (req, res) => {
    const type = id(req.body.type);
    requireValue(LEGAL_DOC_TYPES.includes(type), 'Unknown legal document type.');
    const version = req.body.version;
    requireValue(Number.isInteger(version) && version >= 1, 'Specify a valid legal document version.');
    const appVersion = typeof req.body.appVersion === 'string' ? req.body.appVersion.trim() : '';
    requireValue(appVersion.length <= 32, 'Invalid app version.');
    const versionRef = db.doc(`legal_docs/${type}/versions/${version}`);
    const consentRef = db.doc(`users/${req.uid}/consents/${type}`);
    const acceptedAt = new Date(now()).toISOString();
    const record = {
      type,
      version,
      acceptedAt,
      ...(appVersion ? { appVersion } : {}),
    };
    await db.runTransaction(async tx => {
      const versionSnap = await tx.get(versionRef);
      requireValue(versionSnap.exists, 'Legal document version not found.', 404);
      tx.set(consentRef, record);
    });
    res.json({ ok: true, ...record });
  }));

  app.post('/account/consent', route(async (req, res) => {
    const version = req.body.version === undefined ? 1 : req.body.version;
    requireValue(Number.isInteger(version) && version >= 1, 'Specify a valid consent version.');
    const termsVersion = req.body.termsVersion === undefined ? null : req.body.termsVersion;
    const privacyVersion = req.body.privacyVersion === undefined ? null : req.body.privacyVersion;
    requireValue(termsVersion === null || (Number.isInteger(termsVersion) && termsVersion >= 1), 'Specify a valid terms version.');
    requireValue(privacyVersion === null || (Number.isInteger(privacyVersion) && privacyVersion >= 1), 'Specify a valid privacy version.');
    const appVersion = typeof req.body.appVersion === 'string' ? req.body.appVersion.trim() : '';
    requireValue(appVersion.length <= 32, 'Invalid app version.');
    const acceptedAt = new Date(now()).toISOString();
    const record = {
      type: 'account',
      version,
      ...(termsVersion !== null ? { termsVersion } : {}),
      ...(privacyVersion !== null ? { privacyVersion } : {}),
      acceptedAt,
      ...(appVersion ? { appVersion } : {}),
    };
    const writes = [db.doc(`users/${req.uid}/consents/account`).set(record)];
    if (termsVersion !== null) {
      writes.push(db.doc(`users/${req.uid}/consents/terms`).set({
        type: 'terms',
        version: termsVersion,
        acceptedAt,
        ...(appVersion ? { appVersion } : {}),
      }));
    }
    if (privacyVersion !== null) {
      writes.push(db.doc(`users/${req.uid}/consents/privacy`).set({
        type: 'privacy',
        version: privacyVersion,
        acceptedAt,
        ...(appVersion ? { appVersion } : {}),
      }));
    }
    await Promise.all(writes);
    res.json({ ok: true, ...record });
  }));

  app.use((req, res) => res.status(404).json({ error: 'This operation is unavailable.' }));
  app.use((error, req, res, next) => {
    if (!error.status || error.status >= 500) logger.error('Student API error', { requestId: randomUUID(), message: error.message });
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not load your learning account. Please try again.' });
  });
  return app;
}
